package br.com.archfixtures.repo.good;

import java.util.List;

import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.SystemScope;

import org.springframework.data.repository.Repository;

/** Respeita a regra. */
public interface GoodRepository extends Repository<Object, Long> {

    Object findByName(EscritorioId escritorioId, String name);

    @SystemScope
    List<Object> findAllForNightlyJob();
}
