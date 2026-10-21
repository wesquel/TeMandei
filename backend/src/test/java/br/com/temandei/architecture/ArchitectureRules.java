package br.com.temandei.architecture;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import java.util.List;

import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.SystemScope;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import org.springframework.data.repository.Repository;

/**
 * Regras de arquitetura (decisao 4: conjunto pequeno). Sao fabricas parametrizadas pelo pacote base
 * para poderem ser aplicadas tambem as classes de teste em {@code archfixtures}, que violam as regras
 * de proposito e provam que elas falham.
 */
final class ArchitectureRules {

    static final String BASE = "br.com.temandei";
    static final List<String> MODULES = List.of(
            "identity", "clients", "templates", "requests", "files", "notifications", "billing", "platform");

    private ArchitectureRules() {
    }

    /** (a)+(b) O pacote {@code internal} de um modulo so e usado por classes do proprio modulo. */
    static ArchRule internalIsPrivate(String base, String module) {
        return noClasses().that().resideOutsideOfPackage(base + "." + module + "..")
                .should().dependOnClassesThat().resideInAPackage(base + "." + module + ".internal..")
                .because("o pacote internal do modulo " + module + " e privado; use a API publica do modulo")
                .allowEmptyShould(true);
    }

    /** (c) Sem ciclos entre modulos. */
    static ArchRule noCyclesBetweenModules(String base) {
        return slices().matching(base + ".(*)..")
                .should().beFreeOfCycles()
                .allowEmptyShould(true);
    }

    /** (c) O nucleo compartilhado nao conhece os modulos de negocio. */
    static ArchRule sharedDoesNotDependOnModules(String base, List<String> modules) {
        String[] packages = modules.stream().map(m -> base + "." + m + "..").toArray(String[]::new);
        return noClasses().that().resideInAPackage(base + ".shared..")
                .should().dependOnClassesThat().resideInAnyPackage(packages)
                .allowEmptyShould(true);
    }

    /**
     * (d) Repositorios estendem {@link Repository} diretamente (nunca CrudRepository/JpaRepository, que
     * trariam metodos sem filtro) e todo metodo declarado recebe {@link EscritorioId} ou e marcado
     * com {@link SystemScope}.
     */
    static ArchRule repositoriesAreTenantScoped() {
        return classes().that().areInterfaces().and().areAssignableTo(Repository.class)
                .should(beTenantScoped())
                .allowEmptyShould(true);
    }

    private static ArchCondition<JavaClass> beTenantScoped() {
        return new ArchCondition<>("estender Repository diretamente e exigir EscritorioId em todo metodo") {
            @Override
            public void check(JavaClass repository, ConditionEvents events) {
                if (repository.isEquivalentTo(Repository.class)) {
                    return;
                }
                for (JavaClass parent : repository.getAllRawInterfaces()) {
                    if (!parent.isEquivalentTo(Repository.class)) {
                        events.add(SimpleConditionEvent.violated(repository,
                                repository.getName() + " estende " + parent.getName()
                                        + "; estenda apenas org.springframework.data.repository.Repository"));
                    }
                }
                for (JavaMethod method : repository.getMethods()) {
                    boolean takesTenant = method.getRawParameterTypes().stream()
                            .anyMatch(type -> type.isEquivalentTo(EscritorioId.class));
                    boolean systemScope = method.isAnnotatedWith(SystemScope.class);
                    if (!takesTenant && !systemScope) {
                        events.add(SimpleConditionEvent.violated(method,
                                method.getFullName() + " nao recebe EscritorioId nem usa @SystemScope"));
                    }
                }
            }
        };
    }
}
