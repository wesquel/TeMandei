package br.com.temandei.clients.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Importacao de clientes por planilha CSV. Cada linha vale por si: linha com erro vai para o relatorio e as
 * demais sao importadas. E segura de repetir: um cliente e identificado pelo nome (entre os ativos) e um
 * contato pelo e-mail ou telefone, entao importar o mesmo arquivo duas vezes nao duplica nem altera nada.
 * A simulacao ({@code dryRun}) faz o mesmo trabalho e desfaz tudo no fim.
 */
@Service
class ClientImportService {

    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern TAG_SEPARATORS = Pattern.compile("[|;,]");
    private static final int MAX_ERRORS_REPORTED = 200;

    record Preview(String delimitador, List<String> cabecalhos, List<List<String>> amostra, int totalLinhas,
                   Map<String, Integer> mapeamentoSugerido) {
    }

    record RowError(int linha, String mensagem) {
    }

    record Report(boolean simulacao, int totalLinhas, int criados, int atualizados, int iguais, int comErro,
                  List<RowError> erros) {
    }

    private enum Outcome { CRIADO, ATUALIZADO, IGUAL }

    private final ClientStore store;
    private final TransactionTemplate tx;

    ClientImportService(ClientStore store, PlatformTransactionManager txManager) {
        this.store = store;
        this.tx = new TransactionTemplate(txManager);
    }

    Preview preview(byte[] bytes) {
        CsvSheet.Sheet sheet = CsvSheet.parse(bytes);
        List<List<String>> sample = sheet.rows().stream().limit(5).toList();
        return new Preview(String.valueOf(sheet.delimiter()), sheet.headers(), sample, sheet.rows().size(),
                CsvSheet.suggestMapping(sheet.headers()));
    }

    Report run(UUID office, byte[] bytes, Map<String, Integer> mapping, boolean dryRun) {
        CsvSheet.Sheet sheet = CsvSheet.parse(bytes);
        validateMapping(mapping, sheet.headers().size());
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), () -> tx.execute(status -> {
            int created = 0;
            int updated = 0;
            int same = 0;
            List<RowError> errors = new ArrayList<>();
            int errorCount = 0;
            for (int i = 0; i < sheet.rows().size(); i++) {
                int line = i + 2; // linha da planilha: a 1 e o cabecalho
                try {
                    switch (processRow(office, sheet, sheet.rows().get(i), mapping)) {
                        case CRIADO -> created++;
                        case ATUALIZADO -> updated++;
                        case IGUAL -> same++;
                    }
                } catch (RowException e) {
                    errorCount++;
                    if (errors.size() < MAX_ERRORS_REPORTED) {
                        errors.add(new RowError(line, e.getMessage()));
                    }
                }
            }
            if (dryRun) {
                status.setRollbackOnly();
            }
            return new Report(dryRun, sheet.rows().size(), created, updated, same, errorCount, errors);
        }));
    }

    // -------------------------------------------------------------------- linha

    private Outcome processRow(UUID office, CsvSheet.Sheet sheet, List<String> row, Map<String, Integer> mapping) {
        String name = sheet.cell(row, mapping.get("nome")).replaceAll("\\s+", " ");
        if (name.isEmpty()) {
            throw new RowException("Informe o nome do cliente.");
        }
        if (name.length() > 160) {
            throw new RowException("O nome do cliente tem mais de 160 caracteres.");
        }
        List<String> tags = ClientService.cleanTags(List.of(
                TAG_SEPARATORS.split(sheet.cell(row, mapping.get("etiquetas")))));
        if (tags.size() > 10 || tags.stream().anyMatch(t -> t.length() > 40)) {
            throw new RowException("Use no máximo 10 etiquetas de até 40 caracteres.");
        }
        ContactCandidate contact = contactOf(sheet, row, mapping, name);

        ClientStore.ClientRow existing = store.findActiveByName(office, name).orElse(null);
        if (existing == null) {
            UUID id = UUID.randomUUID();
            store.insertClient(office, id, name, tags);
            if (contact != null) {
                store.insertContact(office, id, UUID.randomUUID(), contact.data().nome(), contact.data().email(),
                        contact.data().telefone(), contact.data().canal(), true, false);
            }
            return Outcome.CRIADO;
        }

        boolean changed = false;
        List<String> mergedTags = ClientService.cleanTags(concat(existing.etiquetas(), tags));
        if (!mergedTags.equals(existing.etiquetas())) {
            if (mergedTags.size() > 10) {
                throw new RowException("Com as etiquetas da planilha, o cliente passaria de 10 etiquetas.");
            }
            store.updateClient(office, existing.id(), existing.nome(), mergedTags);
            changed = true;
        }
        if (contact != null) {
            changed |= mergeContact(office, existing, contact);
        }
        return changed ? Outcome.ATUALIZADO : Outcome.IGUAL;
    }

    private boolean mergeContact(UUID office, ClientStore.ClientRow client, ContactCandidate candidate) {
        ClientStore.ContactRow current = store.findContactByEmailOrPhone(office, client.id(),
                candidate.data().email(), candidate.data().telefone()).orElse(null);
        if (current == null) {
            boolean noPrincipal = store.contacts(office, client.id()).stream().noneMatch(ClientStore.ContactRow::principal);
            store.insertContact(office, client.id(), UUID.randomUUID(), candidate.data().nome(),
                    candidate.data().email(), candidate.data().telefone(), candidate.data().canal(), noPrincipal, false);
            return true;
        }
        // Nao apaga nada que ja existe: so completa o que a planilha traz.
        String nome = candidate.explicitName() ? candidate.data().nome() : current.nome();
        String email = candidate.data().email() != null ? candidate.data().email() : current.email();
        String phone = candidate.data().telefone() != null ? candidate.data().telefone() : current.telefone();
        String channel = candidate.explicitChannel() ? candidate.data().canal() : current.canalPreferido();
        if (channel.equals("WHATSAPP") && phone == null) {
            channel = current.canalPreferido();
        }
        if (channel.equals("EMAIL") && email == null) {
            channel = current.canalPreferido();
        }
        boolean same = nome.equals(current.nome()) && equal(email, current.email()) && equal(phone, current.telefone())
                && channel.equals(current.canalPreferido());
        if (same) {
            return false;
        }
        store.updateContact(office, client.id(), current.id(), nome, email, phone, channel, current.recusouMensagens());
        return true;
    }

    private ContactCandidate contactOf(CsvSheet.Sheet sheet, List<String> row, Map<String, Integer> mapping,
                                       String clientName) {
        String email = sheet.cell(row, mapping.get("email"));
        String phoneText = sheet.cell(row, mapping.get("telefone"));
        if (email.isEmpty() && phoneText.isEmpty()) {
            return null;
        }
        if (!email.isEmpty() && (!EMAIL.matcher(email).matches() || email.length() > 200)) {
            throw new RowException("E-mail inválido: " + email);
        }
        String phone;
        try {
            phone = PhoneNumbers.normalize(phoneText).orElse(null);
        } catch (IllegalArgumentException e) {
            throw new RowException("Telefone inválido: " + phoneText);
        }
        String contactName = sheet.cell(row, mapping.get("contatoNome")).replaceAll("\\s+", " ");
        if (contactName.length() > 120) {
            throw new RowException("O nome do contato tem mais de 120 caracteres.");
        }
        String channel = sheet.cell(row, mapping.get("canal"));
        try {
            ClientService.ContactData data = ClientService.ContactData.build(
                    contactName.isEmpty() ? clientName : contactName, email.isEmpty() ? null : email, phone,
                    channel.isEmpty() ? null : normalizeChannel(channel));
            return new ContactCandidate(data, !contactName.isEmpty(), !channel.isEmpty());
        } catch (ApiException e) {
            throw new RowException(e.getMessage());
        }
    }

    /** Aceita "whatsapp", "WhatsApp", "zap", "e-mail", "email"... */
    private static String normalizeChannel(String raw) {
        String key = CsvSheet.normalize(raw);
        if (key.contains("whats") || key.equals("zap")) {
            return "WHATSAPP";
        }
        if (key.contains("mail")) {
            return "EMAIL";
        }
        return raw.toUpperCase(Locale.ROOT);
    }

    private static void validateMapping(Map<String, Integer> mapping, int columns) {
        if (mapping == null || mapping.get("nome") == null) {
            throw ApiException.badRequest("MAPEAMENTO_INVALIDO", "Escolha qual coluna tem o nome do cliente.");
        }
        for (Map.Entry<String, Integer> entry : mapping.entrySet()) {
            if (!CsvSheet.FIELDS.contains(entry.getKey())) {
                throw ApiException.badRequest("MAPEAMENTO_INVALIDO", "Campo desconhecido: " + entry.getKey());
            }
            Integer index = entry.getValue();
            if (index == null) {
                continue;
            }
            if (index < 0 || index >= columns) {
                throw ApiException.badRequest("MAPEAMENTO_INVALIDO", "A coluna escolhida para \"" + entry.getKey()
                        + "\" não existe na planilha.");
            }
        }
    }

    private static boolean equal(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }

    private static List<String> concat(List<String> a, List<String> b) {
        List<String> all = new ArrayList<>(a);
        all.addAll(b);
        return all;
    }

    private record ContactCandidate(ClientService.ContactData data, boolean explicitName, boolean explicitChannel) {
    }

    /** Erro de uma linha: vai para o relatorio e nao interrompe a importacao. */
    private static final class RowException extends RuntimeException {
        RowException(String message) {
            super(message, null, false, false);
        }
    }
}
