package br.com.temandei.files;

import java.util.UUID;

/**
 * Chaves de objeto no armazenamento: sempre aleatorias (UUID), nunca com nome de cliente, CPF ou nome de arquivo.
 * O formato {@code aa/bb/<uuid>} espalha os arquivos em subpastas.
 */
public final class StorageKeys {

    private StorageKeys() {
    }

    public static String newKey() {
        String id = UUID.randomUUID().toString();
        return id.substring(0, 2) + "/" + id.substring(2, 4) + "/" + id;
    }
}
