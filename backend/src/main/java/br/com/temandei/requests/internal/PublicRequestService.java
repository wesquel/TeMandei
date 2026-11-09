package br.com.temandei.requests.internal;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.files.FileInspector;
import br.com.temandei.files.FileStorage;
import br.com.temandei.files.StorageKeys;
import br.com.temandei.requests.internal.StateMachines.Actor;
import br.com.temandei.requests.internal.StateMachines.ItemStatus;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Pagina do cliente final: a unica credencial e o token do link. Cada operacao descobre o escritorio pelo hash do
 * token (escopo de busca do RLS) e depois trabalha na transacao daquele escritorio, com a linha da solicitacao
 * travada para que respostas e envios simultaneos nao corrompam o estado. Toda resposta devolve a tela completa.
 */
@Service
class PublicRequestService {

    private static final Duration UPLOAD_VALIDITY = Duration.ofMinutes(15);
    private static final BigDecimal MAX_VALUE = new BigDecimal("999999999999.99");

    private final RequestStore store;
    private final RetentionStore retentionStore;
    private final br.com.temandei.billing.PlanGuard planGuard;
    private final RequestSupport support;
    private final FileStorage storage;
    private final FileInspector inspector;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final long maxFileBytes;

    PublicRequestService(RequestStore store, RetentionStore retentionStore, br.com.temandei.billing.PlanGuard planGuard,
                         RequestSupport support, FileStorage storage, FileInspector inspector,
                         PlatformTransactionManager txManager, Clock clock,
                         @Value("${temandei.storage.max-file-bytes:26214400}") long maxFileBytes) {
        this.store = store;
        this.retentionStore = retentionStore;
        this.planGuard = planGuard;
        this.support = support;
        this.storage = storage;
        this.inspector = inspector;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.maxFileBytes = maxFileBytes;
    }

    private record Resolved(UUID office, UUID requestId) {
    }

    // ----------------------------------------------------------------------- consulta

    PublicRequestView view(String token) {
        Resolved r = resolve(token);
        return inOffice(r.office(), () -> tx.execute(status -> support.publicView(r.office(), r.requestId(), maxFileBytes)));
    }

    record Logo(byte[] bytes, String contentType) {
    }

    /** O logo do escritorio, para a pagina do cliente. A credencial e o token do link, como no resto da pagina. */
    Logo logo(String token) {
        Resolved r = resolve(token);
        String[] info = inOffice(r.office(), () -> tx.execute(status -> store.logoInfo(r.office())));
        if (info == null) {
            throw ApiException.notFound("SEM_LOGO", "Este escritório não tem logo.");
        }
        try (java.io.InputStream in = storage.open(info[0])) {
            return new Logo(in.readAllBytes(), info[1]);
        } catch (java.io.IOException | RuntimeException e) {
            throw ApiException.notFound("SEM_LOGO", "Este escritório não tem logo.");
        }
    }

    // ------------------------------------------------------------------------- envio

    UploadStarted startUpload(String token, UUID itemId, StartUploadInput input, String ip) {
        Resolved r = resolve(token);
        return inOffice(r.office(), () -> tx.execute(status -> {
            openRequest(r);
            RequestStore.ItemRow item = item(r, itemId);
            boolean takesFiles = item.tipo().equals("ARQUIVO") || (item.tipo().equals("SIM_NAO") && item.pedeArquivoSeSim());
            if (!takesFiles) {
                throw ApiException.conflict("ITEM_SEM_ARQUIVO", "Este item não pede arquivo.");
            }
            requireNotAccepted(item);
            String name = UploadRules.sanitizeName(input.nome());
            String contentType = UploadRules.contentTypeOf(name).orElseThrow(() -> ApiException.badRequest(
                    "TIPO_NAO_PERMITIDO", "Esse tipo de arquivo não é aceito. Envie "
                            + String.join(", ", UploadRules.extensions()).toUpperCase() + "."));
            if (input.tamanho() > maxFileBytes) {
                throw ApiException.payloadTooLarge("ARQUIVO_GRANDE_DEMAIS",
                        "O arquivo é maior que " + (maxFileBytes / (1024 * 1024)) + " MB.");
            }
            if (store.openFilesOfItem(r.office(), itemId) >= UploadRules.MAX_FILES_PER_ITEM) {
                throw ApiException.conflict("MUITOS_ARQUIVOS", "Este item já tem o máximo de arquivos.");
            }
            if (store.usedBytes(r.office(), r.requestId()) + input.tamanho() > UploadRules.MAX_BYTES_PER_REQUEST) {
                throw ApiException.payloadTooLarge("LIMITE_DA_SOLICITACAO",
                        "Você atingiu o limite de tamanho total desta solicitação.");
            }
            // armazenamento do plano (ADR 0039): o cliente final nunca e barrado por plano ou assinatura; so se avisa o escritorio
            planGuard.registerStorage(br.com.temandei.shared.tenant.EscritorioId.of(r.office()), input.tamanho());
            UUID fileId = UUID.randomUUID();
            String key = StorageKeys.newKey();
            store.insertFile(r.office(), r.requestId(), itemId, fileId, key, name, contentType, input.tamanho());
            FileStorage.SignedUrl signed = storage.signedUpload(key, input.tamanho(), contentType, UPLOAD_VALIDITY);
            return new UploadStarted(fileId, new UploadTarget(signed.url().toString(), "PUT", signed.requiredHeaders(),
                    signed.expiresAt()));
        }));
    }

    PublicRequestView completeUpload(String token, UUID itemId, UUID fileId, String ip) {
        Resolved r = resolve(token);
        // Um "concluir" por arquivo de cada vez (clique duplo): a inspecao abaixo roda FORA de transacao e pode recodificar o
        // arquivo no disco, entao dois ao mesmo tempo poderiam gravar bytes diferentes dos que o banco registra.
        Entry entry = acquire(fileId);
        try {
            return completeSerialized(r, itemId, fileId, ip);
        } finally {
            release(fileId, entry);
        }
    }

    private record Prepared(Completion done, RequestStore.FileRow file) {
    }

    private PublicRequestView completeSerialized(Resolved r, UUID itemId, UUID fileId, String ip) {
        // 1) confere o estado e se os bytes chegaram (transacao curta)
        Prepared prepared = inOffice(r.office(), () -> tx.execute(status -> {
            openRequest(r);
            item(r, itemId);
            RequestStore.FileRow file = store.findFile(r.office(), itemId, fileId).orElseThrow(
                    () -> ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado."));
            if (file.status().equals("CONCLUIDO")) {
                return new Prepared(Completion.ok(support.publicView(r.office(), r.requestId(), maxFileBytes)), file); // repetir nao muda nada
            }
            if (!file.status().equals("ENVIANDO")) {
                throw ApiException.conflict("ARQUIVO_INVALIDO", "Este arquivo não pode mais ser concluído.");
            }
            FileStorage.StoredObject stored = storage.stat(file.chave()).orElseThrow(() -> ApiException.conflict(
                    "UPLOAD_INCOMPLETO", "O arquivo ainda não chegou. Tente enviar de novo."));
            if (stored.sizeBytes() != file.tamanho()) {
                storage.delete(file.chave());
                store.removeFile(r.office(), fileId);
                throw ApiException.conflict("UPLOAD_INCOMPLETO", "O arquivo chegou incompleto. Tente enviar de novo.");
            }
            return new Prepared(null, file);
        }));
        if (prepared.done() != null) {
            return prepared.done().view();
        }

        // 2) o que chegou e conferido pelos bytes (tipo verdadeiro, PDF/planilha/imagem; imagens saem recodificadas). Pode levar
        //    segundos num arquivo grande, por isso nao segura uma conexao do banco: o pool e pequeno e serve a todo mundo.
        RequestStore.FileRow file = prepared.file();
        FileInspector.Verdict verdict = inspector.inspect(file.chave(), file.nome());

        // 3) grava o resultado (transacao curta); o estado e conferido de novo porque o mundo pode ter mudado
        Completion completion = inOffice(r.office(), () -> tx.execute(status -> {
            openRequest(r);
            RequestStore.ItemRow item = item(r, itemId);
            RequestStore.FileRow current = store.findFile(r.office(), itemId, fileId).orElseThrow(
                    () -> ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado."));
            if (!current.status().equals("ENVIANDO")) {
                throw ApiException.conflict("ARQUIVO_INVALIDO", "Este arquivo não pode mais ser concluído.");
            }
            if (verdict instanceof FileInspector.Rejected rejected) {
                return reject(r, item, current, rejected.reason(), rejected.message(), ip);
            }
            FileInspector.Accepted accepted = (FileInspector.Accepted) verdict;
            List<RequestStore.FileRow> twins = store.completedWithHash(r.office(), r.requestId(), accepted.sha256());
            if (twins.stream().anyMatch(t -> t.itemId().equals(itemId))) {
                return reject(r, item, current, "ARQUIVO_REPETIDO", "Você já enviou este arquivo neste item.", ip);
            }
            UUID duplicateOf = twins.isEmpty() ? null : twins.get(0).id();
            store.completeFile(r.office(), fileId, accepted.sha256(), accepted.sizeBytes(), duplicateOf);
            if (item.status().equals(ItemStatus.NAO_SE_APLICA.name())) {
                support.transitionItem(r.office(), item, ItemStatus.PENDENTE, Actor.CLIENTE); // mudou de ideia e enviou
            }
            reevaluate(r, itemId);
            Map<String, Object> details = new HashMap<>(Map.of("itemId", item.id().toString(),
                    "arquivoId", fileId.toString(), "nome", current.nome(), "tamanho", accepted.sizeBytes(),
                    "recodificado", accepted.recoded()));
            if (duplicateOf != null) {
                details.put("repetidoDe", duplicateOf.toString());
            }
            support.event(r.office(), r.requestId(), "ARQUIVO_ENVIADO", "CLIENTE", ip, details);
            support.recompute(r.office(), r.requestId(), "CLIENTE", ip);
            return Completion.ok(support.publicView(r.office(), r.requestId(), maxFileBytes));
        }));
        if (completion.rejection() != null) {
            throw ApiException.unprocessable("ARQUIVO_REJEITADO", completion.rejection());
        }
        return completion.view();
    }

    /** Trava de um arquivo, com contagem de quem espera para sair do mapa quando ninguem mais precisa dela. */
    private static final class Entry {
        final java.util.concurrent.locks.ReentrantLock lock = new java.util.concurrent.locks.ReentrantLock();
        int users;
    }

    private final Map<UUID, Entry> completing = new HashMap<>();

    private Entry acquire(UUID fileId) {
        Entry entry;
        synchronized (completing) {
            entry = completing.computeIfAbsent(fileId, k -> new Entry());
            entry.users++;
        }
        entry.lock.lock();
        return entry;
    }

    private void release(UUID fileId, Entry entry) {
        entry.lock.unlock();
        synchronized (completing) {
            if (--entry.users == 0) {
                completing.remove(fileId);
            }
        }
    }

    /** Registra a recusa (o evento precisa ser gravado, entao nao lanca aqui) e apaga o que foi enviado. */
    private Completion reject(Resolved r, RequestStore.ItemRow item, RequestStore.FileRow file, String reason,
                              String message, String ip) {
        storage.delete(file.chave());
        store.rejectFile(r.office(), file.id(), reason);
        support.event(r.office(), r.requestId(), "ARQUIVO_REJEITADO", "CLIENTE", ip,
                Map.of("itemId", item.id().toString(), "arquivoId", file.id().toString(), "nome", file.nome(),
                        "motivo", reason));
        return new Completion(null, message);
    }

    private record Completion(PublicRequestView view, String rejection) {
        static Completion ok(PublicRequestView view) {
            return new Completion(view, null);
        }
    }

    PublicRequestView deleteUpload(String token, UUID itemId, UUID fileId, String ip) {
        Resolved r = resolve(token);
        return inOffice(r.office(), () -> tx.execute(status -> {
            openRequest(r);
            RequestStore.ItemRow item = item(r, itemId);
            requireNotAccepted(item);
            RequestStore.FileRow file = store.findFile(r.office(), itemId, fileId)
                    .filter(f -> f.status().equals("ENVIANDO") || f.status().equals("CONCLUIDO"))
                    .orElseThrow(() -> ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado."));
            store.removeFile(r.office(), fileId);
            deleteFromStorageAfterCommit(file.chave());
            reevaluate(r, itemId);
            support.event(r.office(), r.requestId(), "ARQUIVO_REMOVIDO", "CLIENTE", ip,
                    Map.of("itemId", itemId.toString(), "arquivoId", fileId.toString(), "nome", file.nome()));
            support.recompute(r.office(), r.requestId(), "CLIENTE", ip);
            return support.publicView(r.office(), r.requestId(), maxFileBytes);
        }));
    }

    // ---------------------------------------------------------------------- respostas

    PublicRequestView answer(String token, UUID itemId, AnswerInput input, String ip) {
        Resolved r = resolve(token);
        return inOffice(r.office(), () -> tx.execute(status -> {
            openRequest(r);
            RequestStore.ItemRow item = item(r, itemId);
            requireNotAccepted(item);
            switch (item.tipo()) {
                case "TEXTO" -> {
                    String text = input.texto() == null ? "" : input.texto().trim();
                    if (text.isEmpty()) {
                        throw invalidAnswer("Escreva a resposta.");
                    }
                    store.setAnswer(r.office(), itemId, text, null, null, null);
                }
                case "VALOR" -> {
                    BigDecimal value = input.valor();
                    if (value == null || value.signum() < 0 || value.compareTo(MAX_VALUE) > 0 || value.scale() > 2) {
                        throw invalidAnswer("Informe um valor em reais, com até duas casas decimais.");
                    }
                    store.setAnswer(r.office(), itemId, null, value, null, null);
                }
                case "DATA" -> {
                    LocalDate date = input.data();
                    if (date == null || date.getYear() < 1900 || date.getYear() > 2100) {
                        throw invalidAnswer("Informe uma data válida.");
                    }
                    store.setAnswer(r.office(), itemId, null, null, date, null);
                }
                case "SIM_NAO" -> {
                    if (input.simNao() == null) {
                        throw invalidAnswer("Responda sim ou não.");
                    }
                    store.setAnswer(r.office(), itemId, null, null, null, input.simNao());
                }
                default -> throw ApiException.conflict("ITEM_SO_ARQUIVO", "Este item é respondido com um arquivo.");
            }
            if (item.status().equals(ItemStatus.NAO_SE_APLICA.name())) {
                support.transitionItem(r.office(), item, ItemStatus.PENDENTE, Actor.CLIENTE);
            }
            reevaluate(r, itemId);
            support.event(r.office(), r.requestId(), "RESPOSTA_ENVIADA", "CLIENTE", ip,
                    Map.of("itemId", itemId.toString()));
            support.recompute(r.office(), r.requestId(), "CLIENTE", ip);
            return support.publicView(r.office(), r.requestId(), maxFileBytes);
        }));
    }

    PublicRequestView notApplicable(String token, UUID itemId, NotApplicableInput input, String ip) {
        Resolved r = resolve(token);
        return inOffice(r.office(), () -> tx.execute(status -> {
            openRequest(r);
            RequestStore.ItemRow item = item(r, itemId);
            requireNotAccepted(item);
            if (store.countFiles(r.office(), itemId, "CONCLUIDO") > 0) {
                throw ApiException.conflict("ITEM_COM_ARQUIVOS",
                        "Remova os arquivos enviados antes de marcar este item como \"não se aplica\".");
            }
            StateMachines.requireItemMove(ItemStatus.valueOf(item.status()), ItemStatus.NAO_SE_APLICA, Actor.CLIENTE);
            store.setNotApplicable(r.office(), itemId, input.motivo().trim());
            support.event(r.office(), r.requestId(), "ITEM_NAO_SE_APLICA", "CLIENTE", ip,
                    Map.of("itemId", itemId.toString()));
            support.recompute(r.office(), r.requestId(), "CLIENTE", ip);
            return support.publicView(r.office(), r.requestId(), maxFileBytes);
        }));
    }

    // ------------------------------------------------------------------------- apoio

    /** Descobre o escritorio e a solicitacao pelo token. Link invalido, revogado ou vencido: sempre o mesmo 404. */
    private Resolved resolve(String token) {
        if (token == null || token.length() < 20 || token.length() > 100) {
            throw invalidLink();
        }
        String hash = RequestService.hash(token);
        Instant now = clock.instant();
        RequestStore.LinkRow link = TenantContext.callWith(TenantContext.Scope.ofLookup(hash),
                        () -> tx.execute(status -> store.findLinkByHash(hash)))
                .filter(l -> l.revogadoEm() == null && l.expiraEm().isAfter(now))
                .orElseThrow(PublicRequestService::invalidLink);
        return new Resolved(link.escritorioId(), link.solicitacaoId());
    }

    private void openRequest(Resolved r) {
        RequestStore.RequestRow request = store.findRequestLocked(r.office(), r.requestId())
                .orElseThrow(PublicRequestService::invalidLink);
        if (request.status().equals("CONCLUIDA")) {
            throw ApiException.conflict("SOLICITACAO_ENCERRADA", "O escritório já concluiu esta solicitação.");
        }
        if (request.status().equals("ENCERRADA")) {
            throw ApiException.conflict("SOLICITACAO_ENCERRADA", "O escritório encerrou esta solicitação. Se ainda quiser "
                    + "enviar algo, fale com ele.");
        }
        if (retentionStore.lifecycle(r.office(), r.requestId()).arquivosApagadosEm() != null) {
            throw ApiException.conflict("ARQUIVOS_APAGADOS", "Os arquivos desta solicitação já foram apagados pelo prazo de "
                    + "retenção. Peça um novo pedido ao escritório.");
        }
    }

    private RequestStore.ItemRow item(Resolved r, UUID itemId) {
        return store.findItem(r.office(), r.requestId(), itemId)
                .orElseThrow(() -> ApiException.notFound("ITEM_NAO_ENCONTRADO", "Item não encontrado."));
    }

    private static void requireNotAccepted(RequestStore.ItemRow item) {
        if (item.status().equals("ACEITO")) {
            throw ApiException.conflict("ITEM_ACEITO", "O escritório já aceitou este item.");
        }
    }

    private void reevaluate(Resolved r, UUID itemId) {
        support.reevaluateItem(r.office(), item(r, itemId));
    }

    /** O arquivo so sai do armazenamento se a transacao do banco for confirmada. */
    private void deleteFromStorageAfterCommit(String key) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                storage.delete(key);
            }
        });
    }

    private static ApiException invalidLink() {
        return ApiException.notFound("LINK_INVALIDO", "Este link é inválido ou expirou. Peça um novo ao seu escritório.");
    }

    private static ApiException invalidAnswer(String message) {
        return ApiException.badRequest("RESPOSTA_INVALIDA", message);
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }
}
