package br.com.temandei.files;

/**
 * Confere o que realmente chegou ao armazenamento, olhando os bytes e nao o que o cliente declarou: tipo verdadeiro
 * (magic bytes), PDF sem script nem anexo e sem senha, planilha sem macro e sem zip bomb, imagem decodificada e
 * recodificada (tira EXIF e carga embutida) e texto bem formado.
 * <p>
 * Roda depois do envio e antes de o arquivo contar para a solicitacao. Se recodificar uma imagem, ja troca o
 * conteudo guardado e devolve o tamanho e o hash do que ficou.
 */
public interface FileInspector {

    /** @param key chave no armazenamento; @param fileName nome enviado (so a extensao importa) */
    Verdict inspect(String key, String fileName);

    sealed interface Verdict permits Accepted, Rejected {
    }

    /** @param recoded verdadeiro se o conteudo guardado foi trocado por uma versao limpa */
    record Accepted(long sizeBytes, String sha256, boolean recoded) implements Verdict {
    }

    /** @param reason codigo estavel para a trilha de eventos; @param message texto em portugues para o cliente */
    record Rejected(String reason, String message) implements Verdict {
    }
}
