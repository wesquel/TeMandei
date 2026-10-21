package br.com.temandei.architecture;

import static br.com.temandei.architecture.ArchitectureRules.BASE;
import static br.com.temandei.architecture.ArchitectureRules.MODULES;

import java.util.List;
import java.util.stream.Stream;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/** Aplica as regras ao codigo de producao. Roda em `make check`. */
class ArchitectureTest {

    private static JavaClasses production;

    @BeforeAll
    static void importProduction() {
        production = new ClassFileImporter()
                .withImportOption(new ImportOption.DoNotIncludeTests())
                .importPackages(BASE);
    }

    @TestFactory
    Stream<DynamicTest> internalPackagesArePrivate() {
        return MODULES.stream().map(module -> DynamicTest.dynamicTest(
                "internal de " + module + " e privado",
                () -> ArchitectureRules.internalIsPrivate(BASE, module).check(production)));
    }

    @Test
    void noCyclesBetweenModules() {
        ArchitectureRules.noCyclesBetweenModules(BASE).check(production);
    }

    @Test
    void sharedDoesNotDependOnModules() {
        ArchitectureRules.sharedDoesNotDependOnModules(BASE, List.copyOf(MODULES)).check(production);
    }

    @Test
    void repositoriesAreTenantScoped() {
        ArchitectureRules.repositoriesAreTenantScoped().check(production);
    }
}
