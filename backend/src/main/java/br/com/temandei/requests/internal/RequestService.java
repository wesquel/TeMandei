package br.com.temandei.requests.internal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.Base64;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.billing.ActiveClients;
import br.com.temandei.clients.ClientDirectory;
import br.com.temandei.files.FileStorage;
import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.notifications.EmailSender;
import br.com.temandei.requests.internal.StateMachines.Actor;
import br.com.temandei.requests.internal.StateMachines.ItemStatus;
import br.com.temandei.requests.internal.StateMachines.RequestStatus;
import br.com.temandei.shared.config.PublicUrls;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;
import br.com.temandei.templates.TemplateCatalog;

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
    private static final Duration DOWNLOAD_VALIDITY = Duration.ofMinutes(2);
    /** Quem le um PDF pagina a pagina pede trechos do arquivo por alguns minutos. */
    private static final Duration VIEW_VALIDITY = Duration.ofMinutes(10);
    /** Tipos que o navegador mostra com seguranca: PDF (sem script nem senha) e imagens recodificadas pelo servidor. */
    private static final java.util.Set<String> VIEWABLE_TYPES = java.util.Set.of("application/pdf", "image/jpeg", "image/png");
    private static final Duration VIEW_DEDUP = Duration.ofMinutes(10);
    /** Evita o duplo clique e o aviso repetido: o mesmo aviso (mesmo item, ou "tudo") so sai de novo depois de 2 minutos. */
    private static final Duration NOTICE_GAP = Duration.ofMinutes(2);

    private final RequestStore store;
    private final RequestSupport support;
    private final ClientDirectory clients;
    private final TemplateCatalog templates;
    private final ActiveClients activeClients;
    private final FileStorage storage;
    private final PublicUrls urls;
    private final EmailSender emailSender;
    private final NoticeTexts notices;
    private final LinkTokens tokens;
    private final ReminderStore reminderStore;
    private final br.com.temandei.billing.PlanGuard planGuard;
    private final RetentionStore retentionStore;
    private final BusinessCalendar calendar;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final JsonMapper json;

    RequestService(RequestStore store, RequestSupport support, ClientDirectory clients, TemplateCatalog templates,
                   ActiveClients activeClients, FileStorage storage, PublicUrls urls, EmailSender emailSender,
                   NoticeTexts notices, LinkTokens tokens, ReminderStore reminderStore, RetentionStore retentionStore,
                   br.com.temandei.billing.PlanGuard planGuard, BusinessCalendar calendar,
                   PlatformTransactionManager txManager, Clock clock, JsonMapper json) {
        this.notices = notices;
        this.tokens = tokens;
        this.reminderStore = reminderStore;
        this.planGuard = planGuard;
        this.retentionStore = retentionStore;
        this.calendar = calendar;
        this.store = store;
        this.support = support;
        this.clients = clients;
        this.templates = templates;
        this.activeClients = activeClients;
        this.storage = storage;
        this.urls = urls;
        this.emailSender = emailSender;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.json = json;
    }

    RequestWithLink create(AuthenticatedUser user, CreateRequestInput input) {
        return createFor(user.escritorioId(), user.userId(), actorOf(user), input);
    }

    /**
     * Cria a solicitacao em nome de um usuario ou, na recorrencia mensal, do sistema ({@code userId} nulo). Gera tambem os
     * lembretes da sequencia do modelo.
     */
    RequestWithLink createFor(UUID office, UUID userId, String actor, CreateRequestInput input) {
        EscritorioId officeId = EscritorioId.of(office);
        return inOffice(office, () -> tx.execute(status -> {
            if (retentionStore.cancellation(office).isPresent()) {
                throw ApiException.conflict("ESCRITORIO_CANCELADO", "O cancelamento deste escritório foi pedido: dá para "
                        + "exportar os dados, mas não criar novas solicitações. Reative o escritório em Configurações.");
            }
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
            // assinatura em dia e cota de clientes ativos do mes (so cliente novo no mes pode ser barrado)
            planGuard.checkNewRequest(officeId, client.id(), YearMonth.from(today));
            LocalDate deadline = input.prazo() != null ? input.prazo() : today.plusDays(template.prazoPadraoDias());
            if (deadline.isBefore(today)) {
                throw ApiException.badRequest("PRAZO_PASSADO", "O prazo não pode ser uma data que já passou.");
            }
            String title = input.titulo() == null || input.titulo().isBlank()
                    ? truncate(template.nome() + " — " + client.nome(), 200) : input.titulo().trim();

            UUID id = UUID.randomUUID();
            store.insertRequest(office, id, client.id(), contact.id(), template.id(), title, client.nome(),
                    contact.nome(), deadline, json.writeValueAsString(template.sequenciaLembretes()), userId, clock.instant());
            // Os obrigatorios sempre entram; dos opcionais, so os escolhidos (nulo = todos). O resto fica disponivel.
            Set<UUID> optionalIds = new HashSet<>();
            template.itens().stream().filter(i -> !i.obrigatorio()).forEach(i -> optionalIds.add(i.id()));
            Set<UUID> chosen = input.opcionaisIncluidos() == null ? optionalIds : new HashSet<>(input.opcionaisIncluidos());
            if (!optionalIds.containsAll(chosen)) {
                throw ApiException.badRequest("ITEM_INVALIDO", "Um dos itens escolhidos não é um item opcional deste modelo.");
            }
            if (template.itens().stream().noneMatch(i -> i.obrigatorio() || chosen.contains(i.id()))) {
                throw ApiException.badRequest("SOLICITACAO_VAZIA", "Escolha pelo menos um item para pedir ao cliente.");
            }
            int notRequested = 0;
            for (TemplateCatalog.Item item : template.itens()) {
                boolean requested = item.obrigatorio() || chosen.contains(item.id());
                notRequested += requested ? 0 : 1;
                store.insertItem(office, id, item.ordem(), item.titulo(), item.instrucao(), item.porQue(), item.exemplo(),
                        json.writeValueAsString(item.opcoesNaoSeAplica()), item.tipo().name(), item.obrigatorio(), requested,
                        item.sensivel(), item.pedeArquivoSeSim());
            }
            UUID linkId = UUID.randomUUID();
            String token = tokens.tokenFor(linkId);
            Instant expiresAt = linkExpiry(deadline, zone, clock.instant());
            store.insertLink(office, linkId, id, LinkTokens.hash(token), expiresAt);
            support.event(office, id, "CRIADA", actor, null,
                    Map.of("clienteId", client.id().toString(), "modeloId", template.id().toString(),
                            "opcionaisDisponiveis", notRequested));
            retentionStore.applyRetention(office, id);
            planReminders(office, id, template.sequenciaLembretes(), zone, deadline,
                    !Boolean.FALSE.equals(input.lembretesAutomaticos()));
            // Decisao 5: criar uma solicitacao torna o cliente ativo no mes (no fuso do escritorio).
            activeClients.register(officeId, client.id(), YearMonth.from(today));
            return new RequestWithLink(support.officeView(office, id), urls.requestLink(token), expiresAt);
        }));
    }

    /** Grava um lembrete por passo da sequencia; sem lembretes automaticos, a solicitacao nasce pausada. */
    private void planReminders(UUID office, UUID requestId, List<TemplateCatalog.ReminderStep> sequence, ZoneId zone,
                               LocalDate deadline, boolean automatic) {
        List<ReminderPlanner.Step> steps = sequence.stream()
                .map(s -> new ReminderPlanner.Step(s.ref(), s.dias(), s.alertaContador())).toList();
        ReminderStore.Window window = reminderStore.officeWindow(office);
        for (ReminderPlanner.Planned planned : ReminderPlanner.plan(steps, clock.instant(), zone, deadline, calendar,
                window.start(), window.end())) {
            reminderStore.insertReminder(office, requestId, planned);
        }
        if (!automatic) {
            reminderStore.setPaused(office, requestId, true);
        }
    }

    RequestView pauseReminders(AuthenticatedUser user, UUID id, boolean paused, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            if (reminderStore.isPaused(office, id) != paused) {
                reminderStore.setPaused(office, id, paused);
                support.event(office, id, paused ? "LEMBRETES_PAUSADOS" : "LEMBRETES_RETOMADOS", actorOf(user), ip, Map.of());
            }
            return support.officeView(office, id);
        }));
    }

    /**
     * WhatsApp "um clique": mesmo texto do aviso por e-mail, mais o link {@code wa.me} do telefone do contato. Nada e enviado
     * daqui; o contador abre o WhatsApp e aperta enviar.
     */
    WhatsAppLinkView whatsAppLink(AuthenticatedUser user, UUID id, UUID itemId, String link) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = openForReview(office, id);
            List<RequestStore.ItemRow> targets = noticeTargets(office, id, itemId);
            ClientDirectory.Contact contact = Optional.ofNullable(request.contatoId())
                    .flatMap(contactId -> clients.find(EscritorioId.of(office), request.clienteId())
                            .flatMap(client -> client.contact(contactId)))
                    .orElseThrow(() -> ApiException.conflict("CONTATO_NAO_ENCONTRADO",
                            "O contato desta solicitação não existe mais. Adicione um contato ao cliente."));
            if (contact.recusouMensagens()) {
                throw ApiException.conflict("CONTATO_RECUSOU", "Este contato pediu para não receber mensagens.");
            }
            String digits = contact.telefone() == null ? "" : contact.telefone().replaceAll("\\D", "");
            if (digits.isEmpty()) {
                throw ApiException.conflict("CONTATO_SEM_TELEFONE", "Este contato não tem telefone. Use o e-mail.");
            }
            String activeLink = null;
            if (link != null && !link.isBlank()) {
                if (!store.isActiveToken(office, id, LinkTokens.hash(tokenOf(link)), clock.instant())) {
                    throw ApiException.badRequest("LINK_INVALIDO", "Esse não é o link atual da solicitação.");
                }
                activeLink = link.trim();
            }
            List<NoticeTexts.Line> lines = noticeLines(targets);
            String text = notices.manual(store.officeName(office), request.clienteNome(), request.contatoNome(), "-",
                    request.titulo(), request.prazo(), lines, activeLink).textBody();
            return new WhatsAppLinkView(contact.telefone(), text,
                    "https://wa.me/" + digits + "?text=" + java.net.URLEncoder.encode(text, java.nio.charset.StandardCharsets.UTF_8)
                            .replace("+", "%20"));
        }));
    }

    private static List<NoticeTexts.Line> noticeLines(List<RequestStore.ItemRow> targets) {
        return targets.stream()
                .map(i -> new NoticeTexts.Line(i.titulo(), i.obrigatorio(),
                        i.status().equals(ItemStatus.CORRECAO_PEDIDA.name()) ? i.motivoCorrecao() : null))
                .toList();
    }

    RequestView get(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            return support.officeView(office, id);
        }));
    }

    RequestPage list(AuthenticatedUser user, String status, String situation, String search, UUID clientId, int page,
                     int size) {
        UUID office = user.escritorioId();
        int safeSize = Math.max(1, Math.min(size, MAX_PAGE_SIZE));
        int safePage = Math.max(0, page);
        return inOffice(office, () -> tx.execute(s -> {
            RequestStore.Filter filter = new RequestStore.Filter(blankToNull(status == null ? null : status.toUpperCase()),
                    clientId, blankToNull(situation == null ? null : situation.toUpperCase()), blankToNull(search),
                    support.today(office));
            return new RequestPage(
                    store.list(office, filter, safeSize, safePage * safeSize).stream()
                            .map(r -> new RequestSummaryView(r.id(), r.titulo(), r.clienteNome(), r.prazo(), r.status(),
                                    r.atrasada(), r.parada(), r.obrigatoriosConcluidos(), r.obrigatoriosTotal(), r.criadoEm()))
                            .toList(),
                    store.count(office, filter), safePage, safeSize);
        }));
    }

    // ----------------------------------------------------- decisao do escritorio sobre os itens

    RequestView acceptItem(AuthenticatedUser user, UUID id, UUID itemId, String ip) {
        return decide(user, id, itemId, ItemStatus.ACEITO, null, "ITEM_ACEITO", ip);
    }

    RequestView requestCorrection(AuthenticatedUser user, UUID id, UUID itemId, String reason, String ip) {
        return decide(user, id, itemId, ItemStatus.CORRECAO_PEDIDA, reason.trim(), "CORRECAO_PEDIDA", ip);
    }

    /** Desfaz um aceite: o item volta a "enviado" para ser revisado de novo. */
    RequestView reopenItem(AuthenticatedUser user, UUID id, UUID itemId, String ip) {
        return decide(user, id, itemId, ItemStatus.ENVIADO, null, "ITEM_REABERTO", ip);
    }

    private RequestView decide(AuthenticatedUser user, UUID id, UUID itemId, ItemStatus to, String reason,
                               String eventType, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            openForReview(office, id);
            RequestStore.ItemRow item = store.findItem(office, id, itemId).orElseThrow(
                    () -> ApiException.notFound("ITEM_NAO_ENCONTRADO", "Item não encontrado."));
            ItemStatus from = ItemStatus.valueOf(item.status());
            StateMachines.requireItemMove(from, to, Actor.ESCRITORIO);
            if (from != to) {
                store.decideItem(office, itemId, to.name(), reason, user.userId());
                Map<String, Object> details = new java.util.HashMap<>(Map.of("itemId", itemId.toString(),
                        "titulo", item.titulo()));
                if (reason != null) {
                    details.put("motivo", reason);
                }
                support.event(office, id, eventType, actorOf(user), ip, details);
                support.recompute(office, id, actorOf(user), ip);
            }
            return support.officeView(office, id);
        }));
    }

    /** Aceita de uma vez tudo o que o cliente enviou e ainda nao foi revisado. */
    RequestView acceptAll(AuthenticatedUser user, UUID id, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            openForReview(office, id);
            int accepted = 0;
            for (RequestStore.ItemRow item : store.items(office, id)) {
                if (item.status().equals(ItemStatus.ENVIADO.name())) {
                    store.decideItem(office, item.id(), ItemStatus.ACEITO.name(), null, user.userId());
                    accepted++;
                }
            }
            if (accepted > 0) {
                support.event(office, id, "ITENS_ACEITOS", actorOf(user), ip, Map.of("quantidade", accepted));
            }
            return support.officeView(office, id);
        }));
    }

    /** Fecha a solicitacao: so se esta completa e todo item obrigatorio foi aceito (ou nao se aplica). */
    RequestView conclude(AuthenticatedUser user, UUID id, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = openForReview(office, id);
            if (!StateMachines.canConclude(RequestStatus.valueOf(request.status()), support.itemStates(office, id))) {
                throw ApiException.conflict("ITENS_SEM_REVISAO", "Para concluir, a solicitação precisa estar completa e "
                        + "todos os itens obrigatórios aceitos. Revise os itens enviados.");
            }
            store.concludeRequest(office, id, clock.instant()); // o link continua valendo: o cliente ve "pedido concluido"
            reminderStore.cancelPending(office, id, "CONCLUIDA");
            retentionStore.applyRetention(office, id); // a retencao passa a contar da conclusao
            support.event(office, id, "CONCLUIDA", actorOf(user), ip, Map.of());
            return support.officeView(office, id);
        }));
    }

    private RequestStore.RequestRow openForReview(UUID office, UUID id) {
        RequestStore.RequestRow request = store.findRequestLocked(office, id).orElseThrow(
                () -> ApiException.notFound("SOLICITACAO_NAO_ENCONTRADA", "Solicitação não encontrada."));
        if (request.status().equals(RequestStatus.CONCLUIDA.name())) {
            throw ApiException.conflict("SOLICITACAO_ENCERRADA", "Esta solicitação já foi concluída.");
        }
        if (request.status().equals(RequestStatus.ENCERRADA.name())) {
            throw ApiException.conflict("SOLICITACAO_ENCERRADA", "Esta solicitação foi encerrada sem conclusão. Reabra para continuar.");
        }
        return request;
    }

    // ------------------------------------------------------- novo prazo, encerrar e reabrir

    /** Maior prazo aceito a partir de hoje: evita um ano digitado errado. */
    private static final int MAX_DEADLINE_DAYS = 365;

    /**
     * Muda o prazo (prorrogar, ou antecipar). Os lembretes contados a partir do prazo voltam a valer com as datas novas, o link
     * (inclusive o que ja tinha vencido) passa a valer ate 30 dias depois do prazo novo e a retencao volta a contar do prazo.
     */
    RequestView changeDeadline(AuthenticatedUser user, UUID id, DeadlineInput input, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = openForReview(office, id);
            requireFilesKept(office, id);
            LocalDate today = support.today(office);
            if (input.prazo().isBefore(today)) {
                throw ApiException.badRequest("PRAZO_PASSADO", "O prazo não pode ser uma data que já passou.");
            }
            if (input.prazo().isAfter(today.plusDays(MAX_DEADLINE_DAYS))) {
                throw ApiException.badRequest("PRAZO_LONGE", "O prazo pode ir até um ano a partir de hoje.");
            }
            if (input.prazo().equals(request.prazo())) {
                throw ApiException.conflict("PRAZO_IGUAL", "Este já é o prazo da solicitação.");
            }
            store.updateDeadline(office, id, input.prazo());
            applyDeadline(office, id, RequestStatus.valueOf(request.status()), input.prazo());
            Map<String, Object> details = new java.util.HashMap<>(Map.of("anterior", request.prazo().toString(),
                    "novo", input.prazo().toString()));
            if (input.motivo() != null && !input.motivo().isBlank()) {
                details.put("motivo", input.motivo().trim());
            }
            support.event(office, id, "PRAZO_ALTERADO", actorOf(user), ip, details);
            return support.officeView(office, id);
        }));
    }

    /**
     * O escritorio desiste de cobrar. Fica como estado final reversivel: os arquivos ja enviados, o protocolo e o historico
     * continuam, os lembretes param, a solicitacao sai das atrasadas e do painel, e a retencao passa a contar do encerramento. O
     * link continua valendo so para o cliente ver que foi encerrada.
     */
    RequestView close(AuthenticatedUser user, UUID id, CloseInput input, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = openForReview(office, id);
            store.closeRequest(office, id, clock.instant(), input.motivo().trim());
            reminderStore.cancelPending(office, id, "ENCERRADA");
            retentionStore.applyRetention(office, id);
            support.event(office, id, "ENCERRADA", actorOf(user), ip,
                    Map.of("motivo", input.motivo().trim(), "statusAnterior", request.status()));
            return support.officeView(office, id);
        }));
    }

    /**
     * Desfaz o encerramento: o status volta a ser o que os itens mandam. Se o prazo ja passou, e preciso informar um novo (senao a
     * solicitacao voltaria ja atrasada). Nao reabre o que o retencao ja apagou.
     */
    RequestView reopen(AuthenticatedUser user, UUID id, ReopenInput input, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = store.findRequestLocked(office, id).orElseThrow(
                    () -> ApiException.notFound("SOLICITACAO_NAO_ENCONTRADA", "Solicitação não encontrada."));
            if (!request.status().equals(RequestStatus.ENCERRADA.name())) {
                throw ApiException.conflict("SOLICITACAO_NAO_ENCERRADA", "Só dá para reabrir uma solicitação encerrada.");
            }
            requireFilesKept(office, id);
            LocalDate today = support.today(office);
            LocalDate deadline = input != null && input.prazo() != null ? input.prazo() : request.prazo();
            if (deadline.isBefore(today)) {
                throw ApiException.badRequest("PRAZO_PASSADO", "O prazo desta solicitação já passou. Informe um novo prazo para reabrir.");
            }
            if (deadline.isAfter(today.plusDays(MAX_DEADLINE_DAYS))) {
                throw ApiException.badRequest("PRAZO_LONGE", "O prazo pode ir até um ano a partir de hoje.");
            }
            RequestStatus next = StateMachines.derive(support.itemStates(office, id));
            store.reopenRequest(office, id, next.name(), next == RequestStatus.COMPLETA ? clock.instant() : null);
            if (!deadline.equals(request.prazo())) {
                store.updateDeadline(office, id, deadline);
            }
            applyDeadline(office, id, next, deadline);
            support.event(office, id, "REABERTA", actorOf(user), ip,
                    Map.of("prazo", deadline.toString(), "status", next.name()));
            return support.officeView(office, id);
        }));
    }

    /** O que depende do prazo: validade do link, retencao e (enquanto esperando o cliente) os lembretes. */
    private void applyDeadline(UUID office, UUID id, RequestStatus status, LocalDate deadline) {
        ZoneId zone = store.officeZone(office);
        store.extendLinks(office, id, linkExpiry(deadline, zone, clock.instant()));
        retentionStore.applyRetention(office, id);
        if (status == RequestStatus.ABERTA || status == RequestStatus.PARCIAL) {
            List<ReminderPlanner.Step> steps = reminderStore.remindersOf(office, id).stream()
                    .map(r -> new ReminderPlanner.Step(r.referencia(), r.dias(), r.alertaContador())).toList();
            ReminderStore.Window window = reminderStore.officeWindow(office);
            reminderStore.replanDeadlineReminders(office, id, ReminderPlanner.planDeadlineSteps(steps, clock.instant(), zone,
                    deadline, calendar, window.start(), window.end()));
        }
    }

    /** Depois que a retencao apaga os arquivos, nao ha o que retomar: o cliente nao conseguiria enviar de novo. */
    private void requireFilesKept(UUID office, UUID id) {
        if (retentionStore.lifecycle(office, id).arquivosApagadosEm() != null) {
            throw ApiException.conflict("ARQUIVOS_APAGADOS", "Os arquivos desta solicitação já foram apagados pelo prazo de "
                    + "retenção. Crie uma nova solicitação para este cliente.");
        }
    }

    // ------------------------------------------------------------- arquivos e auditoria de acesso

    /** Link de download de 2 minutos, sempre como anexo; cada download fica na trilha com quem baixou. */
    DownloadView download(AuthenticatedUser user, UUID id, UUID fileId, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            RequestStore.FileRow file = store.findFileInRequest(office, id, fileId).orElseThrow(
                    () -> ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado."));
            FileStorage.SignedUrl signed = storage.signedDownload(file.chave(), file.nome(), DOWNLOAD_VALIDITY);
            support.event(office, id, "ARQUIVO_BAIXADO", actorOf(user), ip,
                    Map.of("arquivoId", fileId.toString(), "nome", file.nome(), "itemId", file.itemId().toString()));
            return new DownloadView(signed.url().toString(), signed.expiresAt(), file.nome());
        }));
    }

    /** Link para ver o arquivo no navegador, sem baixar; so PDF e imagens. Cada visualizacao tambem fica na trilha. */
    DownloadView view(AuthenticatedUser user, UUID id, UUID fileId, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            RequestStore.FileRow file = store.findFileInRequest(office, id, fileId).orElseThrow(
                    () -> ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado."));
            if (!VIEWABLE_TYPES.contains(file.tipo())) {
                throw ApiException.conflict("PREVISAO_INDISPONIVEL",
                        "Este tipo de arquivo não pode ser visualizado aqui. Baixe para abrir.");
            }
            FileStorage.SignedUrl signed = storage.signedView(file.chave(), file.nome(), file.tipo(), VIEW_VALIDITY);
            support.event(office, id, "ARQUIVO_VISUALIZADO", actorOf(user), ip,
                    Map.of("arquivoId", fileId.toString(), "nome", file.nome(), "itemId", file.itemId().toString()));
            return new DownloadView(signed.url().toString(), signed.expiresAt(), file.nome());
        }));
    }

    /** Registra que o usuario abriu a solicitacao, no maximo uma vez a cada 10 minutos para nao encher a trilha. */
    void markViewed(AuthenticatedUser user, UUID id, String ip) {
        UUID office = user.escritorioId();
        inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            Instant since = clock.instant().minus(VIEW_DEDUP);
            if (!store.hasRecentEvent(office, id, "SOLICITACAO_VISUALIZADA", actorOf(user), since)) {
                support.event(office, id, "SOLICITACAO_VISUALIZADA", actorOf(user), ip, Map.of());
            }
            return null;
        }));
    }

    // ------------------------------------------------------------------------- painel "Hoje"

    TodayView today(AuthenticatedUser user) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            LocalDate today = support.today(office);
            int[] counts = store.todayCounts(office, today);
            List<TodayItem> items = store.needsAttention(office, today, 8).stream()
                    .map(r -> new TodayItem(r.id(), r.titulo(), r.clienteNome(), r.prazo(), r.status(),
                            switch (r.urgency()) {
                                case 0 -> "ATRASADA";
                                case 1 -> "REVISAR";
                                case 2 -> "HOJE";
                                default -> "PRAZO";
                            }, r.days(), r.requiredDone(), r.requiredTotal()))
                    .toList();
            return new TodayView(new TodayCounts(counts[0], counts[1], counts[2], counts[3], counts[4]), items,
                    store.countAll(office));
        }));
    }

    /**
     * O link que o cliente ja tem, refeito pelo segredo do servidor, sem invalidar nada (ver {@link LinkTokens}). So links
     * criados antes dessa regra nao podem ser refeitos; para esses o escritorio gera um novo.
     */
    RequestWithLink currentLink(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            require(office, id);
            Instant now = clock.instant();
            RequestStore.LinkRow link = store.activeLink(office, id, now).orElseThrow(() -> ApiException.conflict("LINK_INATIVO",
                    "Esta solicitação não tem link ativo. Gere um novo link."));
            String token = tokens.tokenFor(link.id());
            if (!store.isActiveToken(office, id, LinkTokens.hash(token), now)) {
                throw ApiException.conflict("LINK_NAO_RECUPERAVEL", "Este link é de uma versão antiga e não pode ser mostrado "
                        + "de novo. Gere um novo link (o atual deixa de funcionar).");
            }
            return new RequestWithLink(support.officeView(office, id), urls.requestLink(token), link.expiraEm());
        }));
    }

    /** Gera um link novo e invalida os anteriores (por exemplo, se o link foi enviado a quem nao devia). */
    RequestWithLink renewLink(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = require(office, id);
            IssuedLink issued = issueLink(office, request, actorOf(user));
            return new RequestWithLink(support.officeView(office, id), issued.url(), issued.expiresAt());
        }));
    }

    private record IssuedLink(String url, Instant expiresAt) {
    }

    /** Revoga os links anteriores e cria um novo; o token so existe aqui, no banco fica o hash. */
    private IssuedLink issueLink(UUID office, RequestStore.RequestRow request, String actor) {
        ZoneId zone = store.officeZone(office);
        Instant now = clock.instant();
        store.revokeLinks(office, request.id(), now);
        UUID linkId = UUID.randomUUID();
        String token = tokens.tokenFor(linkId);
        Instant expiresAt = linkExpiry(request.prazo(), zone, now);
        store.insertLink(office, linkId, request.id(), LinkTokens.hash(token), expiresAt);
        support.event(office, request.id(), "LINK_RENOVADO", actor, null, Map.of());
        return new IssuedLink(urls.requestLink(token), expiresAt);
    }

    // ------------------------------------------------------------ opcionais: solicitar, tornar obrigatorio, avisar

    /** Pede ao cliente um item opcional que ficou de fora (nao foi escolhido ao criar a solicitacao). */
    RequestView requestOptional(AuthenticatedUser user, UUID id, UUID itemId, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            openForReview(office, id);
            RequestStore.ItemRow item = store.findAnyItem(office, id, itemId).orElseThrow(
                    () -> ApiException.notFound("ITEM_NAO_ENCONTRADO", "Item não encontrado."));
            if (item.solicitado()) {
                throw ApiException.conflict("ITEM_JA_SOLICITADO", "Este item já foi pedido ao cliente.");
            }
            store.setRequested(office, itemId);
            support.event(office, id, "ITEM_SOLICITADO", actorOf(user), ip,
                    Map.of("itemId", itemId.toString(), "titulo", item.titulo()));
            support.recompute(office, id, actorOf(user), ip);
            return support.officeView(office, id);
        }));
    }

    /** Um opcional que o cliente ainda nao respondeu passa a obrigatorio: a solicitacao so fica completa quando ele enviar. */
    RequestView makeRequired(AuthenticatedUser user, UUID id, UUID itemId, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            openForReview(office, id);
            RequestStore.ItemRow item = store.findAnyItem(office, id, itemId).orElseThrow(
                    () -> ApiException.notFound("ITEM_NAO_ENCONTRADO", "Item não encontrado."));
            if (item.obrigatorio()) {
                throw ApiException.conflict("ITEM_JA_OBRIGATORIO", "Este item já é obrigatório.");
            }
            if (!item.solicitado()) {
                throw ApiException.conflict("ITEM_NAO_SOLICITADO", "Peça o item ao cliente antes de torná-lo obrigatório.");
            }
            if (!item.status().equals(ItemStatus.PENDENTE.name())) {
                throw ApiException.conflict("ITEM_JA_RESPONDIDO",
                        "O cliente já respondeu a este item. Se precisar de outra resposta, use \"Pedir correção\".");
            }
            store.setRequired(office, itemId);
            support.event(office, id, "ITEM_TORNADO_OBRIGATORIO", actorOf(user), ip,
                    Map.of("itemId", itemId.toString(), "titulo", item.titulo()));
            support.recompute(office, id, actorOf(user), ip);
            return support.officeView(office, id);
        }));
    }

    /**
     * Avisa o cliente por e-mail do que falta: de um item ou de tudo o que espera por ele. O link vai na mensagem se o
     * escritorio pedir: o atual (conferido contra o hash) ou um novo (que invalida o anterior). Sem link, o texto manda usar o
     * que o cliente ja recebeu. Respeita quem pediu para nao receber mensagens.
     */
    RequestWithLink notifyClient(AuthenticatedUser user, UUID id, NoticeInput input, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = openForReview(office, id);
            List<RequestStore.ItemRow> targets = noticeTargets(office, id, input.itemId());
            ClientDirectory.Contact contact = Optional.ofNullable(request.contatoId())
                    .flatMap(contactId -> clients.find(EscritorioId.of(office), request.clienteId())
                            .flatMap(client -> client.contact(contactId)))
                    .orElseThrow(() -> ApiException.conflict("CONTATO_NAO_ENCONTRADO",
                            "O contato desta solicitação não existe mais. Adicione um contato ao cliente."));
            if (contact.recusouMensagens()) {
                throw ApiException.conflict("CONTATO_RECUSOU", "Este contato pediu para não receber mensagens.");
            }
            if (contact.emailInvalido()) {
                throw ApiException.conflict("CONTATO_EMAIL_INVALIDO",
                        "O e-mail deste contato devolveu. Corrija o endereço no cadastro do cliente antes de enviar.");
            }
            if (contact.email() == null || contact.email().isBlank()) {
                throw ApiException.conflict("CONTATO_SEM_EMAIL",
                        "Este contato não tem e-mail. Copie a mensagem e envie pelo WhatsApp.");
            }
            if (store.hasRecentNotice(office, id, actorOf(user), input.itemId(), clock.instant().minus(NOTICE_GAP))) {
                throw ApiException.conflict("AVISO_RECENTE",
                        "Você acabou de avisar o cliente. Espere um pouco antes de mandar outro aviso.");
            }

            String link = null;
            Instant expiresAt = null;
            if (Boolean.TRUE.equals(input.novoLink())) {
                IssuedLink issued = issueLink(office, request, actorOf(user));
                link = issued.url();
                expiresAt = issued.expiresAt();
            } else if (input.link() != null && !input.link().isBlank()) {
                if (!store.isActiveToken(office, id, LinkTokens.hash(tokenOf(input.link())), clock.instant())) {
                    throw ApiException.badRequest("LINK_INVALIDO", "Esse não é o link atual da solicitação.");
                }
                link = input.link().trim();
            }

            List<NoticeTexts.Line> lines = noticeLines(targets);
            EmailSender.EmailMessage message = notices.manual(store.officeName(office), request.clienteNome(),
                    request.contatoNome(), contact.email(), request.titulo(), request.prazo(), lines, link);
            String providerId;
            try {
                providerId = emailSender.send(message.withSender(store.officeName(office), user.email())
                        .withListUnsubscribe(user.email()));
            } catch (RuntimeException e) {
                throw ApiException.conflict("EMAIL_NAO_ENVIADO", "Não conseguimos enviar o e-mail agora. Tente de novo em "
                        + "instantes ou copie a mensagem e envie pelo WhatsApp.");
            }
            Map<String, Object> details = new java.util.HashMap<>(Map.of("canal", "EMAIL",
                    "itens", targets.size(), "incluiuLink", link != null));
            if (targets.size() == 1) {
                details.put("itemId", targets.get(0).id().toString());
                details.put("titulo", targets.get(0).titulo());
            }
            reminderStore.recordSent(office, id, null, "AVISO_MANUAL", contact.id(), user.userId(), contact.email(),
                    providerId, clock.instant());
            support.event(office, id, "AVISO_ENVIADO", actorOf(user), ip, details);
            return new RequestWithLink(support.officeView(office, id), link, expiresAt);
        }));
    }

    /** Os itens do aviso: o escolhido (se estiver esperando o cliente) ou tudo o que espera por ele. */
    private List<RequestStore.ItemRow> noticeTargets(UUID office, UUID id, UUID itemId) {
        if (itemId != null) {
            RequestStore.ItemRow item = store.findItem(office, id, itemId).orElseThrow(
                    () -> ApiException.notFound("ITEM_NAO_ENCONTRADO", "Item não encontrado."));
            if (!waitingForClient(item)) {
                throw ApiException.conflict("ITEM_NAO_PENDENTE", "Este item não está esperando o cliente.");
            }
            return List.of(item);
        }
        List<RequestStore.ItemRow> waiting = store.items(office, id).stream().filter(RequestService::waitingForClient).toList();
        if (waiting.isEmpty()) {
            throw ApiException.conflict("NADA_PENDENTE", "O cliente não tem nada pendente.");
        }
        return waiting;
    }

    private static boolean waitingForClient(RequestStore.ItemRow item) {
        return item.status().equals(ItemStatus.PENDENTE.name()) || item.status().equals(ItemStatus.CORRECAO_PEDIDA.name());
    }

    /** O token e o ultimo trecho do caminho do link (sem a consulta). */
    private static String tokenOf(String link) {
        String path = link.trim();
        int query = path.indexOf('?');
        if (query >= 0) {
            path = path.substring(0, query);
        }
        return path.substring(path.lastIndexOf('/') + 1);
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

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static String truncate(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max);
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }

    static String hash(String token) {
        return LinkTokens.hash(token);
    }
}
