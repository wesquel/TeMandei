package br.com.temandei.notifications;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import br.com.temandei.notifications.EmailSender.EmailMessage;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class EmailMessageTest {

    private static EmailMessage message(Map<String, String> headers) {
        return new EmailMessage("cliente@teste.com", "Assunto", "texto", null, headers).withSender("Escritório", "contador@escritorio.com.br");
    }

    @Test
    void listUnsubscribeIsAMailtoToTheAddressWithAReadyMadeSubject() {
        EmailMessage out = message(Map.of()).withListUnsubscribe("contador@escritorio.com.br");
        assertThat(out.headers()).containsEntry("List-Unsubscribe",
                "<mailto:contador@escritorio.com.br?subject=N%C3%A3o%20quero%20mais%20receber%20estes%20e-mails>");
    }

    @Test
    void itKeepsTheOtherHeadersAndTheSender() {
        EmailMessage out = message(Map.of("X-Teste", "1")).withListUnsubscribe("contador@escritorio.com.br");
        assertThat(out.headers()).containsEntry("X-Teste", "1").containsKey("List-Unsubscribe");
        assertThat(out.fromName()).isEqualTo("Escritório");
        assertThat(out.replyTo()).isEqualTo("contador@escritorio.com.br");
        assertThat(out.to()).isEqualTo("cliente@teste.com");
    }

    @Test
    void itWorksWhenTheMessageHasNoHeadersAtAll() {
        EmailMessage out = new EmailMessage("a@b.com", "s", "t", null, null).withListUnsubscribe("x@y.com");
        assertThat(out.headers()).containsOnlyKeys("List-Unsubscribe");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"sem-arroba", "a@b.com>\r\nBcc: alguem@x.com", "a b@c.com", "a@b.com?subject=x", "<a@b.com>", "a@b.com, c@d.com"})
    void anAddressThatIsMissingOrLooksWrongAddsNoHeaderSoNothingCanBeInjected(String address) {
        EmailMessage original = message(Map.of());
        assertThat(original.withListUnsubscribe(address)).isSameAs(original);
    }
}
