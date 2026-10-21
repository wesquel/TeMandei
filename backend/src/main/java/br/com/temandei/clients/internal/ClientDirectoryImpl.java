package br.com.temandei.clients.internal;

import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.clients.ClientDirectory;
import br.com.temandei.shared.tenant.EscritorioId;

import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class ClientDirectoryImpl implements ClientDirectory {

    private final ClientStore store;
    private final TransactionTemplate tx;
    private final Clock clock;

    ClientDirectoryImpl(ClientStore store, PlatformTransactionManager txManager, Clock clock) {
        this.store = store;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    @Override
    public List<UUID> activeClientIds(EscritorioId escritorioId, String tag) {
        return tx.execute(status -> store.activeClientIds(escritorioId.value(), tag));
    }

    @Override
    public void markEmailInvalid(EscritorioId escritorioId, UUID contactId, String address, String reason) {
        tx.executeWithoutResult(status -> store.markEmailInvalid(escritorioId.value(), contactId, address, reason,
                clock.instant()));
    }

    @Override
    public void markRefusedMessages(EscritorioId escritorioId, UUID contactId) {
        tx.executeWithoutResult(status -> store.markRefused(escritorioId.value(), contactId));
    }

    @Override
    public Optional<Client> find(EscritorioId escritorioId, UUID clientId) {
        UUID office = escritorioId.value();
        return tx.execute(status -> store.findClient(office, clientId).map(row -> {
            List<Contact> contacts = store.contacts(office, clientId).stream()
                    .map(c -> new Contact(c.id(), c.nome(), c.email(), c.telefone(), c.canalPreferido(), c.principal(),
                            c.recusouMensagens(), c.emailInvalido()))
                    .toList();
            return new Client(row.id(), row.nome(), row.arquivado(), contacts);
        }));
    }
}
