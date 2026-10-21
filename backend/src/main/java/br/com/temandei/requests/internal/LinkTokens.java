package br.com.temandei.requests.internal;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Token do link do cliente = HMAC-SHA256(segredo do servidor, id do link). Continua impossivel adivinhar (256 bits) e o banco
 * continua guardando so o hash, entao um vazamento do banco nao entrega nenhum link utilizavel. A diferenca para um sorteio
 * puro: o servidor consegue REFAZER o token de um link ativo, o que os lembretes automaticos precisam (so o segredo, que fica
 * fora do banco, junto com o id do link). Links criados antes desta regra tinham token sorteado e nao podem ser refeitos.
 */
@Component
class LinkTokens {

    private final SecretKeySpec key;

    LinkTokens(@Value("${temandei.requests.link-secret}") String secret) {
        if (secret == null || secret.length() < 32) {
            throw new IllegalStateException("temandei.requests.link-secret precisa ter pelo menos 32 caracteres");
        }
        this.key = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }

    String tokenFor(UUID linkId) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mac.doFinal(linkId.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
