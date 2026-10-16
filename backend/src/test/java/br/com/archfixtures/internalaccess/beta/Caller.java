package br.com.archfixtures.internalaccess.beta;

import br.com.archfixtures.internalaccess.alpha.internal.Hidden;

/** Viola a regra: usa o pacote internal de outro modulo. */
public class Caller {
    Hidden hidden = new Hidden();
}
