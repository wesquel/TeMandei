package br.com.temandei.files.internal;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import javax.xml.XMLConstants;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.parsers.SAXParserFactory;

import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

/** CSV, XML e OFX: precisam ser texto de verdade; XML tem de estar bem formado e sem DOCTYPE (XXE). */
final class TextCheck {

    private TextCheck() {
    }

    static void verify(byte[] content, ContentKind kind) throws Rejection {
        rejectBinary(content, kind);
        switch (kind) {
            case XML -> verifyXml(content);
            case OFX -> verifyOfx(content);
            default -> {
                // CSV: texto basta
            }
        }
    }

    private static void rejectBinary(byte[] content, ContentKind kind) throws Rejection {
        int control = 0;
        for (byte b : content) {
            int v = b & 0xFF;
            if (v == 0) {
                throw notText(kind);
            }
            if (v < 0x20 && v != '\t' && v != '\n' && v != '\r' && v != 0x0C) {
                control++;
            }
        }
        if (content.length > 0 && control * 100L / content.length >= 1) {
            throw notText(kind);
        }
    }

    private static Rejection notText(ContentKind kind) {
        return new Rejection("CONTEUDO_NAO_TEXTO", "Este arquivo não é um " + kind.label() + " de verdade (parece um arquivo "
                + "binário). Confira se enviou o arquivo certo.");
    }

    private static void verifyXml(byte[] content) throws Rejection {
        try {
            SAXParserFactory factory = SAXParserFactory.newInstance();
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            factory.newSAXParser().parse(new ByteArrayInputStream(content), new DefaultHandler());
        } catch (SAXException | IOException | ParserConfigurationException e) {
            throw new Rejection("XML_INVALIDO", "Este XML não está bem formado (ou usa declarações DOCTYPE, que não "
                    + "aceitamos). Gere o arquivo de novo no sistema de origem.");
        }
    }

    private static void verifyOfx(byte[] content) throws Rejection {
        String head = new String(content, 0, Math.min(content.length, 4096), StandardCharsets.ISO_8859_1)
                .toUpperCase(Locale.ROOT);
        if (!head.contains("OFXHEADER") && !head.contains("<OFX") && !head.contains("<?OFX")) {
            throw new Rejection("OFX_INVALIDO", "Este arquivo não parece um extrato OFX. Exporte de novo pelo internet "
                    + "banking, na opção OFX.");
        }
    }
}
