package br.com.temandei.clients.internal;

import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Regras de clientes e contatos. Cada metodo abre a propria transacao; o escritorio ja esta no contexto da
 * requisicao (definido pelo filtro de tenant), que o gerenciador de transacoes repassa ao banco (RLS).
 */
@Service
class ClientService {

    static final int MAX_PAGE_SIZE = 200;

    private final ClientStore store;
    private final TransactionTemplate tx;
    private final Clock clock;

    ClientService(ClientStore store, PlatformTransactionManager txManager, Clock clock) {
        this.store = store;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    // ------------------------------------------------------------------ consulta

    ClientPage search(UUID office, String term, String tag, String archived, int page, int size) {
        int safeSize = Math.max(1, Math.min(size, MAX_PAGE_SIZE));
        int safePage = Math.max(0, page);
        String mode = archived == null ? "ATIVOS" : archived.toUpperCase(Locale.ROOT);
        String cleanTerm = blankToNull(term);
        String cleanTag = blankToNull(tag);
        return inOffice(office, () -> tx.execute(status -> new ClientPage(
                store.search(office, cleanTerm, cleanTag, mode, safeSize, safePage * safeSize).stream()
                        .map(ClientService::summary).toList(),
                store.count(office, cleanTerm, cleanTag, mode), safePage, safeSize)));
    }

    List<String> tags(UUID office) {
        return inOffice(office, () -> tx.execute(status -> store.distinctTags(office)));
    }

    ClientView get(UUID office, UUID id) {
        return inOffice(office, () -> tx.execute(status -> view(office, id)));
    }

    // ------------------------------------------------------------------- escrita

    ClientView create(UUID office, ClientInput input) {
        UUID id = UUID.randomUUID();
        try {
            return inOffice(office, () -> tx.execute(status -> {
                store.insertClient(office, id, input.nome().trim(), cleanTags(input.etiquetas()));
                saveInitialContacts(office, id, input.contatos());
                return view(office, id);
            }));
        } catch (DuplicateKeyException e) {
            throw duplicateName();
        }
    }

    ClientView update(UUID office, UUID id, ClientUpdate input) {
        try {
            return inOffice(office, () -> tx.execute(status -> {
                requireClient(office, id);
                store.updateClient(office, id, input.nome().trim(), cleanTags(input.etiquetas()));
                return view(office, id);
            }));
        } catch (DuplicateKeyException e) {
            throw duplicateName();
        }
    }

    ClientView archive(UUID office, UUID id) {
        return inOffice(office, () -> tx.execute(status -> {
            requireClient(office, id);
            store.setArchived(office, id, clock.instant());
            return view(office, id);
        }));
    }

    ClientView restore(UUID office, UUID id) {
        try {
            return inOffice(office, () -> tx.execute(status -> {
                requireClient(office, id);
                store.setArchived(office, id, null);
                return view(office, id);
            }));
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("CLIENTE_DUPLICADO",
                    "Já existe um cliente ativo com este nome. Renomeie um deles antes de restaurar.");
        }
    }

    ClientView addContact(UUID office, UUID clientId, ContactInput input) {
        ContactData data = ContactData.of(input);
        return inOffice(office, () -> tx.execute(status -> {
            requireClient(office, clientId);
            boolean first = store.contacts(office, clientId).isEmpty();
            boolean principal = first || Boolean.TRUE.equals(input.principal());
            if (principal) {
                store.clearPrincipal(office, clientId);
            }
            store.insertContact(office, clientId, UUID.randomUUID(), data.nome(), data.email(), data.telefone(),
                    data.canal(), principal, Boolean.TRUE.equals(input.recusouMensagens()));
            return view(office, clientId);
        }));
    }

    ClientView updateContact(UUID office, UUID clientId, UUID contactId, ContactInput input) {
        ContactData data = ContactData.of(input);
        return inOffice(office, () -> tx.execute(status -> {
            requireClient(office, clientId);
            if (!store.updateContact(office, clientId, contactId, data.nome(), data.email(), data.telefone(),
                    data.canal(), Boolean.TRUE.equals(input.recusouMensagens()))) {
                throw contactNotFound();
            }
            if (Boolean.TRUE.equals(input.principal())) {
                store.clearPrincipal(office, clientId);
                store.setPrincipal(office, clientId, contactId);
            }
            return view(office, clientId);
        }));
    }

    ClientView deleteContact(UUID office, UUID clientId, UUID contactId) {
        return inOffice(office, () -> tx.execute(status -> {
            requireClient(office, clientId);
            ClientStore.ContactRow contact = store.findContact(office, clientId, contactId)
                    .orElseThrow(ClientService::contactNotFound);
            store.deleteContact(office, clientId, contactId);
            if (contact.principal()) {
                // O contato principal saiu: o mais antigo passa a ser o principal.
                store.contacts(office, clientId).stream().findFirst()
                        .ifPresent(next -> store.setPrincipal(office, clientId, next.id()));
            }
            return view(office, clientId);
        }));
    }

    // ------------------------------------------------------------------- apoio

    private void saveInitialContacts(UUID office, UUID clientId, List<ContactInput> contacts) {
        if (contacts == null || contacts.isEmpty()) {
            return;
        }
        int principalIndex = 0;
        for (int i = 0; i < contacts.size(); i++) {
            if (Boolean.TRUE.equals(contacts.get(i).principal())) {
                principalIndex = i;
                break;
            }
        }
        for (int i = 0; i < contacts.size(); i++) {
            ContactInput input = contacts.get(i);
            ContactData data = ContactData.of(input);
            store.insertContact(office, clientId, UUID.randomUUID(), data.nome(), data.email(), data.telefone(),
                    data.canal(), i == principalIndex, Boolean.TRUE.equals(input.recusouMensagens()));
        }
    }

    private ClientView view(UUID office, UUID id) {
        ClientStore.ClientRow row = requireClient(office, id);
        List<ContactView> contacts = store.contacts(office, id).stream()
                .map(c -> new ContactView(c.id(), c.nome(), c.email(), c.telefone(), c.canalPreferido(), c.principal(),
                        c.recusouMensagens(), c.emailInvalido()))
                .toList();
        return new ClientView(row.id(), row.nome(), row.etiquetas(), row.arquivado(), contacts);
    }

    private ClientStore.ClientRow requireClient(UUID office, UUID id) {
        return store.findClient(office, id).orElseThrow(
                () -> ApiException.notFound("CLIENTE_NAO_ENCONTRADO", "Cliente não encontrado."));
    }

    private static ClientSummaryView summary(ClientStore.ClientRow row) {
        PrincipalContactView principal = row.principalNome() == null ? null
                : new PrincipalContactView(row.principalNome(), row.principalEmail(), row.principalTelefone());
        return new ClientSummaryView(row.id(), row.nome(), row.etiquetas(), row.arquivado(), row.totalContatos(),
                principal);
    }

    /** Remove espacos, repeticoes (ignorando maiusculas) e vazios, mantendo a ordem. */
    static List<String> cleanTags(List<String> tags) {
        if (tags == null) {
            return List.of();
        }
        Map<String, String> unique = new LinkedHashMap<>();
        for (String tag : tags) {
            String clean = tag == null ? "" : tag.trim().replaceAll("\\s+", " ");
            if (!clean.isEmpty()) {
                unique.putIfAbsent(clean.toLowerCase(Locale.ROOT), clean);
            }
        }
        return new ArrayList<>(unique.values());
    }

    private static ApiException duplicateName() {
        return ApiException.conflict("CLIENTE_DUPLICADO", "Já existe um cliente ativo com este nome.");
    }

    private static ApiException contactNotFound() {
        return ApiException.notFound("CONTATO_NAO_ENCONTRADO", "Contato não encontrado.");
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }

    /** Dados do contato ja validados e normalizados (telefone em E.164). */
    record ContactData(String nome, String email, String telefone, String canal) {

        static ContactData of(ContactInput input) {
            String email = input.email() == null || input.email().isBlank() ? null : input.email().trim();
            String phone;
            try {
                phone = PhoneNumbers.normalize(input.telefone()).orElse(null);
            } catch (IllegalArgumentException e) {
                throw ApiException.badRequest("TELEFONE_INVALIDO",
                        "Telefone inválido. Use DDD e número, por exemplo (11) 91234-5678.");
            }
            return build(input.nome().trim(), email, phone, input.canalPreferido());
        }

        static ContactData build(String nome, String email, String phone, String requestedChannel) {
            if (email == null && phone == null) {
                throw ApiException.badRequest("CONTATO_SEM_CANAL", "Informe o e-mail ou o telefone do contato.");
            }
            String canal = requestedChannel == null || requestedChannel.isBlank()
                    ? (email != null ? "EMAIL" : "WHATSAPP") : requestedChannel.trim().toUpperCase(Locale.ROOT);
            if (!canal.equals("EMAIL") && !canal.equals("WHATSAPP")) {
                throw ApiException.badRequest("CANAL_INVALIDO", "O canal preferido deve ser e-mail ou WhatsApp.");
            }
            if (canal.equals("EMAIL") && email == null) {
                throw ApiException.badRequest("CANAL_INVALIDO", "Para avisar por e-mail, informe o e-mail do contato.");
            }
            if (canal.equals("WHATSAPP") && phone == null) {
                throw ApiException.badRequest("CANAL_INVALIDO", "Para avisar por WhatsApp, informe o telefone do contato.");
            }
            return new ContactData(nome, email, phone, canal);
        }
    }
}
