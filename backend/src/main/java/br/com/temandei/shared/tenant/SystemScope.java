package br.com.temandei.shared.tenant;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Marca um metodo de repositorio que atravessa escritorios de proposito (jobs de lembrete, retencao,
 * recorrencia, painel do operador). So pode ser chamado com o papel de banco {@code temandei_system},
 * nunca a partir de uma requisicao de usuario. Cada uso deve ser revisado.
 */
@Documented
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface SystemScope {
}
