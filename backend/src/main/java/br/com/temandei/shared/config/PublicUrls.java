package br.com.temandei.shared.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Enderecos publicos usados em links enviados por e-mail e entregues aos clientes finais
 * ({@code temandei.public.*}). Em producao apontam para o dominio do produto.
 *
 * @param officeUrl endereco do painel do escritorio (convites)
 * @param clientUrl endereco da pagina do cliente final (links de solicitacao: {@code <clientUrl>/r/<token>})
 * @param contactEmail caixa de contato humana ({@code contato@temandei.com.br} em producao): Reply-To padrao dos e-mails da
 *                     plataforma e "Duvidas? Escreva para" no rodape deles
 */
@ConfigurationProperties("temandei.public")
public record PublicUrls(
        @DefaultValue("http://localhost:4200") String officeUrl,
        @DefaultValue("http://localhost:4201") String clientUrl,
        @DefaultValue("contato@temandei.local") String contactEmail) {

    public String inviteLink(String token) {
        return trim(officeUrl) + "/convite/" + token;
    }

    /** Link do e-mail de redefinicao de senha (abre uma tela do painel que pede a senha nova). */
    public String passwordResetLink(String token) {
        return trim(officeUrl) + "/redefinir-senha/" + token;
    }

    /** Link do e-mail de confirmacao do endereco de e-mail. */
    public String emailVerificationLink(String token) {
        return trim(officeUrl) + "/verificar-email/" + token;
    }

    /** Link do e-mail de confirmacao do endereco novo (troca de e-mail). */
    public String emailChangeLink(String token) {
        return trim(officeUrl) + "/confirmar-novo-email/" + token;
    }

    public String requestLink(String token) {
        return trim(clientUrl) + "/r/" + token;
    }

    private static String trim(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }
}
