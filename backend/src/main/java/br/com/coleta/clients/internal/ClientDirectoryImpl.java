package br.com.coleta.clients.internal;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.coleta.clients.ClientDirectory;
import br.com.coleta.shared.tenant.EscritorioId;

import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class ClientDirectoryImpl implements ClientDirectory {

    private final ClientStore store;
    private final TransactionTemplate tx;

    ClientDirectoryImpl(ClientStore store, PlatformTransactionManager txManager) {
        this.store = store;
        this.tx = new TransactionTemplate(txManager);
    }

    @Override
    public Optional<Client> find(EscritorioId escritorioId, UUID clientId) {
        UUID office = escritorioId.value();
        return tx.execute(status -> store.findClient(office, clientId).map(row -> {
            List<Contact> contacts = store.contacts(office, clientId).stream()
                    .map(c -> new Contact(c.id(), c.nome(), c.email(), c.telefone(), c.canalPreferido(), c.principal(),
                            c.recusouMensagens()))
                    .toList();
            return new Client(row.id(), row.nome(), row.arquivado(), contacts);
        }));
    }
}
