package br.com.coleta.archfixtures.repo.good;

import java.util.List;

import br.com.coleta.shared.tenant.EscritorioId;
import br.com.coleta.shared.tenant.SystemScope;

import org.springframework.data.repository.Repository;

/** Respeita a regra. */
public interface GoodRepository extends Repository<Object, Long> {

    Object findByName(EscritorioId escritorioId, String name);

    @SystemScope
    List<Object> findAllForNightlyJob();
}
