package br.com.temandei.files;

/**
 * Porta reservada para antivirus. No MVP so existe o NoopVirusScanner (decisao 8: sem antivirus);
 * ligar um motor depois nao exige mudar o fluxo de upload nem o modelo de dados.
 */
public interface VirusScanner {

    ScanStatus scan(String key);

    enum ScanStatus {
        NOT_SCANNED,
        CLEAN,
        INFECTED
    }
}
