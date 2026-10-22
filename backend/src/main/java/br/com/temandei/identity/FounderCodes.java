package br.com.temandei.identity;

/**
 * Gancho para conferir um codigo de fundador ANTES de criar a conta. O modulo de identidade nao sabe o que um fundador ganha (isso e da
 * cobranca): ele so pergunta. A implementacao lanca {@code ApiException} se o codigo nao existir ou ja tiver sido usado.
 */
public interface FounderCodes {

    void check(String code);
}
