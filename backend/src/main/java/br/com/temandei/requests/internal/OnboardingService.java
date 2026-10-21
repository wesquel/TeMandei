package br.com.temandei.requests.internal;

import java.util.List;
import java.util.UUID;

import br.com.temandei.clients.ClientDirectory;
import br.com.temandei.shared.tenant.EscritorioId;

import org.springframework.stereotype.Service;

/**
 * Onboarding: onde o escritorio esta nos tres primeiros passos (cadastrar um cliente com contato, pedir os documentos, ver o
 * cliente enviar). Nao ha tabela nem marcador: o estado e calculado do que existe, entao nunca fica desatualizado. Roda no
 * contexto do escritorio (RLS), dentro de uma transacao do chamador.
 */
@Service
class OnboardingService {

    /** Os dias, depois do cadastro, em que sai e-mail (0 = na hora). */
    static final int[] EMAIL_DAYS = {0, 1, 3, 7, 12};

    /** Um passo e o numero que o descreve no e-mail e na tela. */
    record Step(int number, String code, boolean done) {
    }

    record Checklist(List<Step> steps, long clients, long requests, long clientSends) {

        boolean complete() {
            return steps.stream().allMatch(Step::done);
        }

        /** O primeiro passo que falta, ou 0 se todos estao feitos. */
        int nextStep() {
            return steps.stream().filter(s -> !s.done()).mapToInt(Step::number).findFirst().orElse(0);
        }
    }

    private final ClientDirectory clients;
    private final RequestStore requests;

    OnboardingService(ClientDirectory clients, RequestStore requests) {
        this.clients = clients;
        this.requests = requests;
    }

    Checklist checklist(UUID office) {
        EscritorioId officeId = EscritorioId.of(office);
        List<UUID> clientIds = clients.activeClientIds(officeId, null);
        // "com contato": basta um cliente que tenha pelo menos um contato (olha os primeiros; quem tem muitos clientes ja passou do inicio)
        boolean withContact = clientIds.stream().limit(20)
                .anyMatch(id -> clients.find(officeId, id).map(c -> !c.contatos().isEmpty()).orElse(false));
        long requestCount = requests.countAll(office);
        long sends = requests.clientActivityCount(office);
        return new Checklist(List.of(
                new Step(1, "CLIENTE", withContact),
                new Step(2, "SOLICITACAO", requestCount > 0),
                new Step(3, "ENVIO", sends > 0)), clientIds.size(), requestCount, sends);
    }
}
