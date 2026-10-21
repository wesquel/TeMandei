package br.com.temandei.shared.web;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Limites de requisicoes por minuto ({@code temandei.rate-limit.*}). Protegem as rotas sem login: a pagina do cliente
 * final, o convite, o armazenamento e o login. Contagem em memoria; com mais de uma instancia (Fase B) passa a ser
 * compartilhada.
 *
 * @param publicPerIpPerMinute     requisicoes de um mesmo IP em {@code /api/public}
 * @param publicPerTokenPerMinute  requisicoes a um mesmo link de solicitacao
 * @param uploadsPerTokenPerMinute inicios de envio de arquivo por link
 * @param authPerIpPerMinute       login, cadastro e convite por IP
 * @param trustForwardedFor        usar o primeiro endereco de X-Forwarded-For (so atras de um proxy confiavel)
 */
@ConfigurationProperties("temandei.rate-limit")
public record RateLimitProperties(
        @DefaultValue("true") boolean enabled,
        @DefaultValue("300") int publicPerIpPerMinute,
        @DefaultValue("120") int publicPerTokenPerMinute,
        @DefaultValue("30") int uploadsPerTokenPerMinute,
        @DefaultValue("30") int authPerIpPerMinute,
        @DefaultValue("false") boolean trustForwardedFor) {
}
