package br.com.coleta.archfixtures.repo.crud;

import org.springframework.data.repository.CrudRepository;

/** Viola a regra: CrudRepository traz findAll()/save() sem filtro de escritorio. */
public interface BadCrudRepository extends CrudRepository<Object, Long> {
}
