package br.com.coleta.requests.internal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.coleta.billing.ActiveClients;
import br.com.coleta.clients.ClientDirectory;
import br.com.coleta.identity.AuthenticatedUser;
import br.com.coleta.shared.config.PublicUrls;
import br.com.coleta.shared.tenant.EscritorioId;
import br.com.coleta.shared.tenant.TenantContext;
import br.com.coleta.shared.web.ApiException;
import br.com.coleta.templates.TemplateCatalog;

import tools.jackson.databind.json.JsonMapper;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Solicitacoes do ponto de vista do escritorio: criar a partir de um modelo, consultar, listar e gerenciar o link.
 * O token do link (32 bytes aleatorios) so aparece na resposta de criacao/renovacao; no banco fica apenas o SHA-256.
 */
@Service
class RequestService {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int MAX_PAGE_SIZE = 100;

    private final RequestStore store;
    private final RequestSupport support;
    private final ClientDirectory clients;
    private final TemplateCatalog templates;
    private final ActiveClients activeClients;
    private final PublicUrls urls;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final JsonMapper json;

    RequestService(RequestStore store, RequestSupport support, ClientDirectory clients, TemplateCatalog templates,
                   ActiveClients activeClients, PublicUrls urls, PlatformTransactionManager txManager, Clock clock,
                   JsonMapper json) {
        this.store = store;
        this.support = support;
        this.clients = clients;
        this.templates = templates;
        this.activeClients = activeClients;
        this.urls = urls;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.json = json;
    }

    RequestWithLink create(AuthenticatedUser user, CreateRequestInput input) {
        UUID office = user.escritorioId();
        EscritorioId officeId = EscritorioId.of(office);
        return inOffice(office, () -> tx.execute(status -> {
            ClientDirectory.Client client = clients.find(officeId, input.clienteId()).orElseThrow(
                    () -> ApiException.notFound("CLIENTE_NAO_ENCONTRADO", "Cliente não encontrado."));
            if (client.arquivado()) {
                throw ApiException.conflict("CLIENTE_ARQUIVADO", "Este cliente está arquivado. Restaure-o para pedir documentos.");
            }
            ClientDirectory.Contact contact = (input.contatoId() != null
                    ? client.contact(input.contatoId()).orElseThrow(
                            () -> ApiException.notFound("CONTATO_NAO_ENCONTRADO", "Contato não encontrado."))
                    : client.mainContact().orElseThrow(() -> ApiException.conflict("CLIENTE_SEM_CONTATO",
                            "Este cliente não tem contato. Adicione um contato antes de pedir documentos.")));
            TemplateCatalog.Template template = templates.find(officeId, input.modeloId()).orElseThrow(
                    () -> ApiException.notFound("MODELO_NAO_ENCONTRADO", "Modelo não encontrado."));

            ZoneId zone = store.officeZone(office);
            LocalDate today = LocalDate.now(clock.withZone(zone));
            LocalDate deadline = input.prazo() != null ? input.prazo() : today.plusDays(template.prazoPadraoDias());
            if (deadline.isBefore(today)) {
                throw ApiException.badRequest("PRAZO_PASSADO", "O prazo não pode ser uma data que já passou.");
            }
            String title = input.titulo() == null || input.titulo().isBlank()
                    ? truncate(template.nome() + " — " + client.nome(), 200) : input.titulo().trim();

            UUID id = UUID.randomUUID();
            store.insertRequest(office, id, client.id(), contact.id(), template.id(), title, client.nome(),
                    contact.nome(), deadline, json.writeValueAsString(template.sequenciaLembretes()), user.userId());
            for (TemplateCatalog.Item item : template.itens()) {
                store.insertItem(office, id, item.ordem(), item.titulo(), item.instrucao(), item.tipo().name(),
                        item.obrigatorio(), item.sensivel(), item.pedeArquivoSeSim());
            }
            String token = newToken();
            Instant expiresAt = linkExpiry(deadline, zone, clock.instant());
            store.insertLink(office, UUID.randomUUID(), id, hash(token), expiresAt);
            support.event(office, id, "CRIADA", actorOf(user), null,
                    Map.of("clienteId", client.id().toString(), "modeloId", template.id().toString()));
            // Decisao 5: criar uma solicitacao torna o cliente ativo no mes (no fuso do escritorio).
            activeClients.register(officeId, client.id(), YearMonth.from(today));
            return new RequestWithLink(support.officeView(office, id), urls.requestLink(token), expiresAt);
        }));
    }

    RequestView get(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            return support.officeView(office, id);
        }));
    }

    RequestPage list(AuthenticatedUser user, String status, UUID clientId, int page, int size) {
        UUID office = user.escritorioId();
        int safeSize = Math.max(1, Math.min(size, MAX_PAGE_SIZE));
        int safePage = Math.max(0, page);
        String filter = status == null || status.isBlank() ? null : status.trim().toUpperCase();
        return inOffice(office, () -> tx.execute(s -> new RequestPage(
                store.list(office, filter, clientId, safeSize, safePage * safeSize).stream()
                        .map(r -> new RequestSummaryView(r.id(), r.titulo(), r.clienteNome(), r.prazo(), r.status(),
                                r.obrigatoriosConcluidos(), r.obrigatoriosTotal(), r.criadoEm()))
                        .toList(),
                store.count(office, filter, clientId), safePage, safeSize)));
    }

    /** Gera um link novo e invalida os anteriores (por exemplo, se o link foi enviado a quem nao devia). */
    RequestWithLink renewLink(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = require(office, id);
            ZoneId zone = store.officeZone(office);
            Instant now = clock.instant();
            store.revokeLinks(office, id, now);
            String token = newToken();
            Instant expiresAt = linkExpiry(request.prazo(), zone, now);
            store.insertLink(office, UUID.randomUUID(), id, hash(token), expiresAt);
            support.event(office, id, "LINK_RENOVADO", actorOf(user), null, Map.of());
            return new RequestWithLink(support.officeView(office, id), urls.requestLink(token), expiresAt);
        }));
    }

    RequestView revokeLink(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            store.revokeLinks(office, id, clock.instant());
            support.event(office, id, "LINK_REVOGADO", actorOf(user), null, Map.of());
            return support.officeView(office, id);
        }));
    }

    // ------------------------------------------------------------------- apoio

    private RequestStore.RequestRow require(UUID office, UUID id) {
        return store.findRequest(office, id).orElseThrow(
                () -> ApiException.notFound("SOLICITACAO_NAO_ENCONTRADA", "Solicitação não encontrada."));
    }

    /** O link vale ate 30 dias depois do prazo (e nunca menos de 30 dias a partir de agora). */
    private static Instant linkExpiry(LocalDate deadline, ZoneId zone, Instant now) {
        Instant fromDeadline = deadline.plusDays(31).atStartOfDay(zone).toInstant();
        Instant minimum = now.plusSeconds(30L * 24 * 3600);
        return fromDeadline.isAfter(minimum) ? fromDeadline : minimum;
    }

    private static String actorOf(AuthenticatedUser user) {
        return "USUARIO:" + user.userId();
    }

    private static String truncate(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max);
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }

    static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
