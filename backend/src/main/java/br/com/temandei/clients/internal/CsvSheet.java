package br.com.temandei.clients.internal;

import java.io.IOException;
import java.io.StringReader;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import br.com.temandei.shared.web.ApiException;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;

/**
 * Leitura de planilhas CSV exportadas do Excel ou do Google Planilhas: aceita UTF-8 (com ou sem BOM) e Windows-1252,
 * separador virgula, ponto e virgula ou tabulacao, e sugere em que coluna esta cada campo pelo nome do cabecalho.
 */
final class CsvSheet {

    static final int MAX_ROWS = 5000;

    /** Campos que a importacao entende. */
    static final List<String> FIELDS = List.of("nome", "etiquetas", "contatoNome", "email", "telefone", "canal");

    private static final Map<String, Set<String>> SYNONYMS = Map.of(
            "nome", Set.of("nome", "razaosocial", "cliente", "empresa", "nomefantasia", "nomedocliente"),
            "etiquetas", Set.of("etiquetas", "etiqueta", "tags", "tag", "grupo", "grupos", "categoria", "segmento"),
            "contatoNome", Set.of("contato", "responsavel", "nomedocontato", "nomecontato", "contatonome"),
            "email", Set.of("email", "emailcontato", "emaildocontato", "correioeletronico"),
            "telefone", Set.of("telefone", "celular", "whatsapp", "fone", "tel", "telefonecontato"),
            "canal", Set.of("canal", "canalpreferido", "canaldecontato"));

    record Sheet(char delimiter, List<String> headers, List<List<String>> rows) {

        String cell(List<String> row, Integer index) {
            if (index == null || index < 0 || index >= row.size()) {
                return "";
            }
            String value = row.get(index);
            return value == null ? "" : value.trim();
        }
    }

    private CsvSheet() {
    }

    static Sheet parse(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw empty();
        }
        if (looksBinary(bytes)) {
            throw ApiException.badRequest("PLANILHA_INVALIDA", "Este arquivo não parece um CSV. Na planilha, use "
                    + "\"Salvar como\" e escolha CSV (separado por vírgulas ou por ponto e vírgula).");
        }
        String text = decode(bytes);
        if (text.startsWith("﻿")) {
            text = text.substring(1);
        }
        char delimiter = detectDelimiter(text);
        CSVFormat format = CSVFormat.DEFAULT.builder().setDelimiter(delimiter).setIgnoreEmptyLines(true)
                .setTrim(true).get();
        List<List<String>> all = new ArrayList<>();
        try (CSVParser parser = CSVParser.parse(new StringReader(text), format)) {
            for (CSVRecord record : parser) {
                List<String> row = new ArrayList<>(record.size());
                record.forEach(row::add);
                all.add(row);
                if (all.size() > MAX_ROWS + 1) {
                    throw ApiException.badRequest("PLANILHA_GRANDE",
                            "A planilha tem mais de " + MAX_ROWS + " linhas. Divida em arquivos menores.");
                }
            }
        } catch (IOException | IllegalStateException e) {
            throw ApiException.badRequest("PLANILHA_INVALIDA", "Não foi possível ler a planilha. Confira se é um CSV válido.");
        }
        if (all.size() < 2) {
            throw empty();
        }
        List<String> headers = all.getFirst();
        List<List<String>> rows = all.subList(1, all.size());
        return new Sheet(delimiter, headers, rows);
    }

    /** Sugere em que coluna esta cada campo, olhando o nome do cabecalho (ignora acentos, caixa e simbolos). */
    static Map<String, Integer> suggestMapping(List<String> headers) {
        Map<String, Integer> mapping = new LinkedHashMap<>();
        for (int i = 0; i < headers.size(); i++) {
            String key = normalize(headers.get(i));
            for (String field : FIELDS) {
                if (!mapping.containsKey(field) && SYNONYMS.get(field).contains(key)) {
                    mapping.put(field, i);
                }
            }
        }
        return mapping;
    }

    static String normalize(String header) {
        String base = Normalizer.normalize(header == null ? "" : header, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "");
        return base.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    private static ApiException empty() {
        return ApiException.badRequest("PLANILHA_VAZIA",
                "A planilha está vazia. Ela precisa ter uma linha de cabeçalho e pelo menos um cliente.");
    }

    private static boolean looksBinary(byte[] bytes) {
        int limit = Math.min(bytes.length, 4096);
        if (limit >= 2 && bytes[0] == 'P' && bytes[1] == 'K') {
            return true; // XLSX e outros formatos zipados
        }
        for (int i = 0; i < limit; i++) {
            if (bytes[i] == 0) {
                return true;
            }
        }
        return false;
    }

    private static String decode(byte[] bytes) {
        try {
            return StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException e) {
            return new String(bytes, Charset.forName("windows-1252"));
        }
    }

    private static char detectDelimiter(String text) {
        int end = text.indexOf('\n');
        String first = end < 0 ? text : text.substring(0, end);
        int semicolons = count(first, ';');
        int commas = count(first, ',');
        int tabs = count(first, '\t');
        if (tabs > semicolons && tabs > commas) {
            return '\t';
        }
        return semicolons > commas ? ';' : ',';
    }

    private static int count(String text, char c) {
        int n = 0;
        for (int i = 0; i < text.length(); i++) {
            if (text.charAt(i) == c) {
                n++;
            }
        }
        return n;
    }
}
