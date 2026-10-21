package br.com.temandei.clients;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.shared.tenant.EscritorioId;

/**
 * API publica do modulo de clientes para os demais modulos (por exemplo, solicitacoes). Roda dentro do
 * contexto do tenant da requisicao; o RLS impede ver clientes de outro escritorio.
 */
public interface ClientDirectory {

    Optional<Client> find(EscritorioId escritorioId, UUID clientId);

    /** Clientes ativos do escritorio (so a lista de ids; use {@link #find} para os contatos). Etiqueta nula = todos. */
    List<UUID> activeClientIds(EscritorioId escritorioId, String tag);

    /** O e-mail devolveu (bounce permanente): os lembretes param ate o escritorio corrigir o endereco. */
    void markEmailInvalid(EscritorioId escritorioId, UUID contactId, String address, String reason);

    /** A pessoa marcou a mensagem como spam: tratada como pedido para nao receber mais mensagens. */
    void markRefusedMessages(EscritorioId escritorioId, UUID contactId);

    record Client(UUID id, String nome, boolean arquivado, List<Contact> contatos) {

        public Optional<Contact> contact(UUID contactId) {
            return contatos.stream().filter(c -> c.id().equals(contactId)).findFirst();
        }

        public Optional<Contact> mainContact() {
            return contatos.stream().filter(Contact::principal).findFirst().or(() -> contatos.stream().findFirst());
        }
    }

    record Contact(UUID id, String nome, String email, String telefone, String canalPreferido, boolean principal,
                   boolean recusouMensagens, boolean emailInvalido) {

        /** Da para mandar e-mail automatico: tem endereco, nao pediu para parar e o endereco nao devolveu. */
        public boolean canReceiveEmail() {
            return email != null && !email.isBlank() && !recusouMensagens && !emailInvalido;
        }
    }
}
