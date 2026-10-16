package br.com.coleta.clients;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.coleta.shared.tenant.EscritorioId;

/**
 * API publica do modulo de clientes para os demais modulos (por exemplo, solicitacoes). Roda dentro do
 * contexto do tenant da requisicao; o RLS impede ver clientes de outro escritorio.
 */
public interface ClientDirectory {

    Optional<Client> find(EscritorioId escritorioId, UUID clientId);

    record Client(UUID id, String nome, boolean arquivado, List<Contact> contatos) {

        public Optional<Contact> contact(UUID contactId) {
            return contatos.stream().filter(c -> c.id().equals(contactId)).findFirst();
        }

        public Optional<Contact> mainContact() {
            return contatos.stream().filter(Contact::principal).findFirst().or(() -> contatos.stream().findFirst());
        }
    }

    record Contact(UUID id, String nome, String email, String telefone, String canalPreferido, boolean principal,
                   boolean recusouMensagens) {
    }
}
