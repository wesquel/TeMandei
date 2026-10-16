package br.com.coleta.files.internal;

import br.com.coleta.files.VirusScanner;

import org.springframework.stereotype.Component;

/** Sem antivirus no MVP: marca o arquivo como nao verificado. */
@Component
class NoopVirusScanner implements VirusScanner {

    @Override
    public ScanStatus scan(String key) {
        return ScanStatus.NOT_SCANNED;
    }
}
