package br.com.temandei.notifications.internal;

import java.net.URI;

/**
 * Confirma a assinatura de um topico do SNS: o SNS so comeca a entregar depois que o endereco de destino abre o link
 * {@code SubscribeURL} que ele manda na mensagem de confirmacao. Atras de uma interface para o teste nao depender da rede.
 */
interface SnsSubscriptionConfirmer {

    /** @throws RuntimeException se o SNS nao respondeu com sucesso (o SNS tenta confirmar de novo mais tarde) */
    void confirm(URI subscribeUrl);
}
