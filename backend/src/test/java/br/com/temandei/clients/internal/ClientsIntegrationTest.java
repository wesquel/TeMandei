package br.com.temandei.clients.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ClientsIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private Office office() {
        return TestOffices.newOffice(port);
    }

    private static Map<String, Object> contact(String nome, String email, String telefone, String canal) {
        java.util.Map<String, Object> contact = new java.util.LinkedHashMap<>();
        contact.put("nome", nome);
        if (email != null) {
            contact.put("email", email);
        }
        if (telefone != null) {
            contact.put("telefone", telefone);
        }
        if (canal != null) {
            contact.put("canalPreferido", canal);
        }
        return contact;
    }

    private ApiClient.Response createClient(Office o, String name, List<String> tags, List<Map<String, Object>> contacts) {
        return o.api().post("/api/clientes", Map.of("nome", name, "etiquetas", tags, "contatos", contacts));
    }

    @Test
    void createsAClientNormalizingPhoneAndTagsAndMakingTheFirstContactPrincipal() {
        Office o = office();

        ApiClient.Response created = createClient(o, "  Padaria Pão Nosso ", List.of("Simples", "simples", " MEI  "),
                List.of(contact("Sr. João", "joao@padaria.com", "(11) 91234-5678", "WHATSAPP"),
                        contact("Dona Maria", null, "11 3333-4444", null)));

        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        assertThat(created.text("nome")).isEqualTo("Padaria Pão Nosso");
        assertThat(created.body().path("etiquetas").valueStream().map(n -> n.asString("")).toList())
                .containsExactly("Simples", "MEI");
        var contacts = created.body().path("contatos");
        assertThat(contacts.size()).isEqualTo(2);
        assertThat(contacts.get(0).path("principal").asBoolean()).isTrue();
        assertThat(contacts.get(0).path("telefone").asString("")).isEqualTo("+5511912345678");
        assertThat(contacts.get(0).path("canalPreferido").asString("")).isEqualTo("WHATSAPP");
        assertThat(contacts.get(1).path("telefone").asString("")).isEqualTo("+551133334444");
        assertThat(contacts.get(1).path("canalPreferido").asString("")).as("sem e-mail, o padrao e WhatsApp").isEqualTo("WHATSAPP");
    }

    @Test
    void rejectsInvalidData() {
        Office o = office();

        ApiClient.Response badPhone = createClient(o, "A", List.of(), List.of(contact("X", null, "123", null)));
        assertThat(badPhone.status()).isEqualTo(400);
        assertThat(badPhone.text("code")).isEqualTo("TELEFONE_INVALIDO");

        ApiClient.Response noChannel = createClient(o, "B", List.of(), List.of(contact("X", null, null, null)));
        assertThat(noChannel.text("code")).isEqualTo("CONTATO_SEM_CANAL");

        ApiClient.Response whatsappWithoutPhone = createClient(o, "C", List.of(),
                List.of(contact("X", "x@x.com", null, "WHATSAPP")));
        assertThat(whatsappWithoutPhone.text("code")).isEqualTo("CANAL_INVALIDO");

        ApiClient.Response blankName = createClient(o, " ", List.of(), List.of());
        assertThat(blankName.status()).isEqualTo(400);
        assertThat(blankName.text("code")).isEqualTo("DADOS_INVALIDOS");

        ApiClient.Response badEmail = createClient(o, "D", List.of(), List.of(contact("X", "nao-e-email", null, null)));
        assertThat(badEmail.status()).isEqualTo(400);
    }

    @Test
    void anActiveNameCannotBeRepeatedButAnArchivedOneCanBeReused() {
        Office o = office();
        String id = createClient(o, "Clínica Sorriso", List.of(), List.of()).text("id");

        assertThat(createClient(o, "clínica SORRISO", List.of(), List.of()).status()).isEqualTo(409);

        assertThat(o.api().post("/api/clientes/" + id + "/arquivar", null).status()).isEqualTo(200);
        assertThat(createClient(o, "Clínica Sorriso", List.of(), List.of()).status()).isEqualTo(201);

        ApiClient.Response restore = o.api().post("/api/clientes/" + id + "/restaurar", null);
        assertThat(restore.status()).isEqualTo(409);
        assertThat(restore.text("code")).isEqualTo("CLIENTE_DUPLICADO");
    }

    @Test
    void listingFiltersByStatusTextTagAndPaginates() {
        Office o = office();
        createClient(o, "Alfa Contabilidade", List.of("Simples"), List.of(contact("Ana", "ana@alfa.com", null, null)));
        createClient(o, "Beta Mercado", List.of("Simples", "Varejo"), List.of(contact("Bruno", "bruno@beta.com", null, null)));
        String gamma = createClient(o, "Gama Clínica", List.of("Saúde"), List.of()).text("id");
        o.api().post("/api/clientes/" + gamma + "/arquivar", null);

        assertThat(o.api().get("/api/clientes").body().path("total").asLong()).isEqualTo(2);
        assertThat(o.api().get("/api/clientes?situacao=ARQUIVADOS").body().path("total").asLong()).isEqualTo(1);
        assertThat(o.api().get("/api/clientes?situacao=TODOS").body().path("total").asLong()).isEqualTo(3);
        assertThat(o.api().get("/api/clientes?busca=merc").body().path("total").asLong()).isEqualTo(1);
        assertThat(o.api().get("/api/clientes?busca=bruno@beta").body().path("total").asLong()).as("busca por contato").isEqualTo(1);
        assertThat(o.api().get("/api/clientes?etiqueta=varejo").body().path("total").asLong()).as("etiqueta sem diferenciar caixa").isEqualTo(1);
        assertThat(o.api().get("/api/clientes?busca=%25").body().path("total").asLong()).as("% e tratado como texto").isZero();

        ApiClient.Response page = o.api().get("/api/clientes?tamanho=1&pagina=1");
        assertThat(page.body().path("itens").size()).isEqualTo(1);
        assertThat(page.body().path("itens").get(0).path("nome").asString("")).isEqualTo("Beta Mercado");
        assertThat(page.body().path("total").asLong()).isEqualTo(2);
        assertThat(o.api().get("/api/clientes/etiquetas").body().valueStream().map(n -> n.asString("")).toList())
                .containsExactly("Simples", "Varejo");
    }

    @Test
    void contactsCanBeAddedChangedAndRemovedKeepingExactlyOnePrincipal() {
        Office o = office();
        ApiClient.Response created = createClient(o, "Delta", List.of(), List.of(contact("Primeiro", "p@d.com", null, null)));
        String id = created.text("id");
        String firstContact = created.body().path("contatos").get(0).path("id").asString("");

        ApiClient.Response added = o.api().post("/api/clientes/" + id + "/contatos", Map.of(
                "nome", "Segundo", "email", "s@d.com", "principal", true));
        assertThat(added.status()).isEqualTo(201);
        var contacts = added.body().path("contatos");
        assertThat(contacts.valueStream().filter(c -> c.path("principal").asBoolean()).count()).isEqualTo(1);
        assertThat(contacts.get(0).path("nome").asString("")).as("o novo principal vem primeiro").isEqualTo("Segundo");

        ApiClient.Response updated = o.api().put("/api/clientes/" + id + "/contatos/" + firstContact, Map.of(
                "nome", "Primeiro Editado", "email", "p@d.com", "telefone", "(21) 99999-0000", "canalPreferido", "WHATSAPP",
                "recusouMensagens", true));
        assertThat(updated.status()).as(updated.raw()).isEqualTo(200);

        String principal = contacts.get(0).path("id").asString("");
        ApiClient.Response removed = o.api().delete("/api/clientes/" + id + "/contatos/" + principal);
        assertThat(removed.status()).isEqualTo(200);
        assertThat(removed.body().path("contatos").size()).isEqualTo(1);
        assertThat(removed.body().path("contatos").get(0).path("principal").asBoolean()).as("o outro assume").isTrue();
        assertThat(removed.body().path("contatos").get(0).path("recusouMensagens").asBoolean()).isTrue();
        assertThat(o.api().delete("/api/clientes/" + id + "/contatos/" + UUID.randomUUID()).status()).isEqualTo(404);
    }

    @Test
    void updatingAndRenamingARecordWorksAndKeepsContacts() {
        Office o = office();
        ApiClient.Response created = createClient(o, "Epsilon", List.of("a"), List.of(contact("X", "x@e.com", null, null)));
        String id = created.text("id");

        ApiClient.Response updated = o.api().put("/api/clientes/" + id, Map.of("nome", "Epsilon Ltda", "etiquetas", List.of("b", "c")));

        assertThat(updated.status()).isEqualTo(200);
        assertThat(updated.text("nome")).isEqualTo("Epsilon Ltda");
        assertThat(updated.body().path("contatos").size()).isEqualTo(1);
        assertThat(o.api().put("/api/clientes/" + UUID.randomUUID(), Map.of("nome", "Z", "etiquetas", List.of())).status())
                .isEqualTo(404);
    }

    @Test
    void anOfficeNeverSeesOrChangesAnotherOfficesClients() {
        Office a = office();
        Office b = office();
        ApiClient.Response created = createClient(a, "Cliente de A", List.of("secreta"),
                List.of(contact("Contato", "c@a.com", null, null)));
        String id = created.text("id");
        String contactId = created.body().path("contatos").get(0).path("id").asString("");

        assertThat(b.api().get("/api/clientes/" + id).status()).isEqualTo(404);
        assertThat(b.api().put("/api/clientes/" + id, Map.of("nome", "Invadido", "etiquetas", List.of())).status()).isEqualTo(404);
        assertThat(b.api().post("/api/clientes/" + id + "/arquivar", null).status()).isEqualTo(404);
        assertThat(b.api().post("/api/clientes/" + id + "/contatos", Map.of("nome", "X", "email", "x@x.com")).status()).isEqualTo(404);
        assertThat(b.api().delete("/api/clientes/" + id + "/contatos/" + contactId).status()).isEqualTo(404);
        assertThat(b.api().get("/api/clientes?situacao=TODOS").body().path("total").asLong()).isZero();
        assertThat(b.api().get("/api/clientes?busca=Cliente").body().path("total").asLong()).isZero();
        assertThat(b.api().get("/api/clientes/etiquetas").body().size()).isZero();
        // O mesmo nome pode existir nos dois escritorios.
        assertThat(createClient(b, "Cliente de A", List.of(), List.of()).status()).isEqualTo(201);
        assertThat(a.api().get("/api/clientes/" + id).text("nome")).isEqualTo("Cliente de A");
    }

    @Test
    void requiresLogin() {
        assertThat(new ApiClient(port).get("/api/clientes").status()).isEqualTo(401);
    }

    @Test
    void phoneNumbersAreNormalizedToE164() {
        assertThat(PhoneNumbers.normalize("(11) 91234-5678")).contains("+5511912345678");
        assertThat(PhoneNumbers.normalize("11912345678")).contains("+5511912345678");
        assertThat(PhoneNumbers.normalize("1133334444")).contains("+551133334444");
        assertThat(PhoneNumbers.normalize("+55 (11) 91234-5678")).contains("+5511912345678");
        assertThat(PhoneNumbers.normalize("5511912345678")).contains("+5511912345678");
        assertThat(PhoneNumbers.normalize("+351 912 345 678")).contains("+351912345678");
        assertThat(PhoneNumbers.normalize("0044 20 7946 0958")).contains("+442079460958");
        assertThat(PhoneNumbers.normalize("  ")).isEmpty();
        assertThat(PhoneNumbers.normalize(null)).isEmpty();
        for (String bad : List.of("123", "abc", "+0123456789", "119123456789012345", "(11) 1234")) {
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> PhoneNumbers.normalize(bad))
                    .isInstanceOf(IllegalArgumentException.class);
        }
    }
}
