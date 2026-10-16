package br.com.coleta.archfixtures.internalaccess.beta;

import br.com.coleta.archfixtures.internalaccess.alpha.internal.Hidden;

/** Viola a regra: usa o pacote internal de outro modulo. */
public class Caller {
    Hidden hidden = new Hidden();
}
