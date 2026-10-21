package br.com.temandei.files.internal;

import java.io.IOException;
import java.util.Set;

import org.openpdf.text.exceptions.BadPasswordException;
import org.openpdf.text.pdf.PdfArray;
import org.openpdf.text.pdf.PdfDictionary;
import org.openpdf.text.pdf.PdfName;
import org.openpdf.text.pdf.PdfObject;
import org.openpdf.text.pdf.PdfReader;

/**
 * PDF: recusa o que pede senha para abrir e o que carrega codigo ou anexos (/JavaScript, /JS, /Launch, /EmbeddedFile).
 * Percorre todos os objetos ja decodificados (inclusive os de fluxos comprimidos), nao so o texto cru do arquivo.
 */
final class PdfCheck {

    private static final Set<PdfName> DANGEROUS_KEYS = Set.of(PdfName.JS, PdfName.JAVASCRIPT, PdfName.EMBEDDEDFILES,
            PdfName.EF, PdfName.RICHMEDIA);
    private static final int MAX_DEPTH = 40;
    private static final Set<PdfName> DANGEROUS_ACTIONS = Set.of(PdfName.JAVASCRIPT, PdfName.LAUNCH);

    private PdfCheck() {
    }

    static void verify(byte[] content) throws Rejection {
        PdfReader reader = null;
        try {
            reader = new PdfReader(content);
            int size = reader.getXrefSize();
            for (int i = 1; i < size; i++) {
                PdfObject object = reader.getPdfObjectRelease(i);
                if (isDangerous(object, 0)) {
                    throw new Rejection("PDF_ATIVO", "Este PDF contém scripts ou arquivos embutidos, que não aceitamos "
                            + "por segurança. Gere o PDF de novo (por exemplo, imprimindo como PDF) e envie.");
                }
            }
        } catch (BadPasswordException e) {
            throw new Rejection("PDF_COM_SENHA", "Este PDF está protegido por senha. Envie uma versão sem senha.");
        } catch (IOException | RuntimeException e) {
            throw new Rejection("PDF_INVALIDO", "Não conseguimos abrir este PDF. Ele pode estar danificado.");
        } finally {
            if (reader != null) {
                reader.close();
            }
        }
    }

    /** Objetos diretos (um dicionario dentro de outro, como o OpenAction do catalogo) tambem sao percorridos. */
    private static boolean isDangerous(PdfObject object, int depth) {
        if (depth > MAX_DEPTH || object == null) {
            return false;
        }
        if (object instanceof PdfDictionary dictionary) {
            if (isDangerousDictionary(dictionary)) {
                return true;
            }
            for (PdfName key : dictionary.getKeys()) {
                if (isDangerous(dictionary.get(key), depth + 1)) {
                    return true;
                }
            }
        } else if (object instanceof PdfArray array) {
            for (int i = 0; i < array.size(); i++) {
                if (isDangerous(array.getPdfObject(i), depth + 1)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean isDangerousDictionary(PdfDictionary dictionary) {
        for (PdfName key : dictionary.getKeys()) {
            if (DANGEROUS_KEYS.contains(key)) {
                return true;
            }
        }
        PdfName action = dictionary.getAsName(PdfName.S);
        if (action != null && DANGEROUS_ACTIONS.contains(action)) {
            return true;
        }
        return PdfName.EMBEDDEDFILE.equals(dictionary.getAsName(PdfName.TYPE));
    }
}
