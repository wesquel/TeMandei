package br.com.coleta.architecture;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;

import org.junit.jupiter.api.Test;

/**
 * Prova que cada regra realmente falha quando violada (e passa quando respeitada), usando classes
 * de proposito erradas em {@code br.com.coleta.archfixtures}. Sem isso, uma regra que nunca dispara
 * passaria despercebida.
 */
class ArchitectureRulesSelfTest {

    private static final String FIXTURES = "br.com.coleta.archfixtures";

    private static JavaClasses classesOf(String subPackage) {
        return new ClassFileImporter().importPackages(FIXTURES + "." + subPackage);
    }

    @Test
    void internalPackageUsedByAnotherModuleFails() {
        String base = FIXTURES + ".internalaccess";
        assertThatThrownBy(() -> ArchitectureRules.internalIsPrivate(base, "alpha").check(classesOf("internalaccess")))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining("alpha.internal");
    }

    @Test
    void internalPackageUsedByItsOwnModulePasses() {
        String base = FIXTURES + ".internalaccess";
        // O modulo "beta" nao tem acesso indevido: a regra para ele deve passar.
        ArchitectureRules.internalIsPrivate(base, "beta").check(classesOf("internalaccess"));
    }

    @Test
    void cycleBetweenModulesFails() {
        assertThatThrownBy(() -> ArchitectureRules.noCyclesBetweenModules(FIXTURES + ".cycle")
                .check(classesOf("cycle")))
                .isInstanceOf(AssertionError.class);
    }

    @Test
    void sharedDependingOnAModuleFails() {
        String base = FIXTURES + ".shareddep";
        assertThatThrownBy(() -> ArchitectureRules.sharedDoesNotDependOnModules(base, List.of("business"))
                .check(classesOf("shareddep")))
                .isInstanceOf(AssertionError.class);
    }

    @Test
    void repositoryExtendingCrudRepositoryFails() {
        assertThatThrownBy(() -> ArchitectureRules.repositoriesAreTenantScoped().check(classesOf("repo.crud")))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining("estenda apenas");
    }

    @Test
    void repositoryMethodWithoutEscritorioIdFails() {
        assertThatThrownBy(() -> ArchitectureRules.repositoriesAreTenantScoped().check(classesOf("repo.notenant")))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining("nao recebe EscritorioId");
    }

    @Test
    void tenantScopedRepositoryPasses() {
        ArchitectureRules.repositoriesAreTenantScoped().check(classesOf("repo.good"));
    }
}
