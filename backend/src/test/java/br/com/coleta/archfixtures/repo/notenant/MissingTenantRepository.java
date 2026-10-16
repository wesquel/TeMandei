package br.com.coleta.archfixtures.repo.notenant;

import org.springframework.data.repository.Repository;

/** Viola a regra: metodo sem EscritorioId e sem @SystemScope. */
public interface MissingTenantRepository extends Repository<Object, Long> {
    Object findByName(String name);
}
