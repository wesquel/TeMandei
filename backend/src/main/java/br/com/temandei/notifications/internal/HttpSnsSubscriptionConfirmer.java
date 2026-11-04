package br.com.temandei.notifications.internal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

import org.springframework.stereotype.Component;

/**
 * Abre o {@code SubscribeURL} do SNS (um GET) com tempo limite curto e sem seguir redirecionamentos. Quem chama ja conferiu que o
 * endereco e https e do dominio do SNS ({@link EmailFeedbackController}); o corpo da resposta nao e lido nem guardado.
 */
@Component
class HttpSnsSubscriptionConfirmer implements SnsSubscriptionConfirmer {

    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @Override
    public void confirm(URI subscribeUrl) {
        try {
            HttpResponse<Void> response = client.send(
                    HttpRequest.newBuilder(subscribeUrl).timeout(Duration.ofSeconds(10)).GET().build(),
                    HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() / 100 != 2) {
                throw new IllegalStateException("O SNS respondeu " + response.statusCode() + " ao confirmar a assinatura");
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Confirmacao do SNS interrompida", e);
        }
    }
}
