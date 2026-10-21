# Carga (semana 8, tarefa 8.4)

Dois roteiros:

| Roteiro | O que mede | Como roda |
|---|---|---|
| `uploads.js` (k6) | clientes finais enviando PDF ao mesmo tempo (abrir página, pedir URL, enviar bytes, concluir) com 2 usuários do escritório no painel | `make load` |
| `ReminderLoadTest` (JUnit) | 380 lembretes vencendo no mesmo minuto, processados enquanto o escritório usa o painel | `make load-reminders` |

## Como rodar o k6

1. `make up` (Postgres, Mailpit).
2. Backend **sem** limite de requisições, porque todos os clientes simulados saem do mesmo IP (o limite tem teste próprio):
   `TEMANDEI_RATE_LIMIT_ENABLED=false make backend`
3. `make load` (usa a imagem `grafana/k6` do Docker). `VUS=25 make load` faz o teste de estresse (só erros contam, não latência).

O `setup()` cria um escritório novo (plano Escritório, para caber 120 clientes), um modelo, 120 clientes e 120 solicitações; cada
iteração usa um link diferente. Nada é limpo no fim: use `make reset-db` se quiser o banco zerado.

## Resultados de 18/10/2026 (máquina de desenvolvimento com ~100 MB livres de RAM, Docker Desktop, JVM com `-XX:TieredStopAtLevel=1`)

Metas do plano (a calibrar): p95 de operações comuns abaixo de ~300 ms.

| Operação | 1 cliente sozinho (piso) | 8 clientes + 2 do painel (perfil padrão) | 25 clientes + 3 do painel (estresse) |
|---|---|---|---|
| abrir a página do cliente | p95 36 ms | p95 188 ms | p95 470 ms |
| iniciar envio | 50 ms | 256 ms | 670 ms |
| enviar os bytes | 14 ms | 88 ms | 250 ms |
| concluir (inspeção + gravação) | 82 ms | 517 ms | 1,07 s |
| painel "Hoje" / lista de solicitações | 43 / 34 ms | 208 / 164 ms | 400 / 290 ms |
| erros | 0 | 0 | 0 |

Leitura: o perfil padrão passa em todas as metas (concluir tem meta própria de 800 ms por ler o arquivo inteiro). Em estresse nada
falha, mas a fila cresce: é esperado numa máquina assim e o número serve de linha de base para comparar com a nuvem (Fase B).

Job de lembretes (`make load-reminders`): 380 lembretes enviados, cada um uma única vez, em 10,9 s (29 ms cada), com o painel
respondendo ao lado (p95 27 ms, máximo 53 ms). O limite por rodada é de 1000 lembretes (50 lotes de 20), e o que sobra vai na rodada
seguinte, 30 s depois.

## O que a carga encontrou (e o que mudou)

1. **A conexão do banco ficava presa durante a inspeção do arquivo.** `concluir` abria a transação, lia o arquivo inteiro, conferia o
   tipo (PDF, planilha, imagem recodificada) e só então gravava. Com o pool padrão de 10 conexões, bastavam ~7 envios simultâneos para
   as outras requisições (inclusive as do painel) esperarem uma conexão: 16 de 30 threads paradas em `HikariPool.getConnection` no
   `jcmd Thread.print`, p95 acima de 2 s. **Correção:** `PublicRequestService.completeUpload` agora usa duas transações curtas e faz a
   inspeção **fora** delas; um envio concluído só por vez por arquivo (trava em memória) cobre o clique duplo.
   Em instância única isso basta; com mais de uma instância (Fase B) troque a trava por `pg_advisory_xact_lock`.
2. **Pool dimensionado.** `spring.datasource.hikari.maximum-pool-size` agora é 20 (variável `TEMANDEI_DB_POOL_SIZE`), com
   `connection-timeout` de 5 s para falhar rápido em vez de pendurar. Com 30 conexões (ainda antes da correção do item 1), o p95 de `iniciar-envio` caiu de 1,05 s para 342 ms no estresse.
   Na Fase B o valor tem que caber no `max_connections` do RDS.
3. **O que não foi resolvido:** em estresse a latência sobe mais do que o esperado para a CPU gasta (a JVM usa ~1 núcleo de 16;
   o Postgres 25%). A suspeita é a rede entre o Windows e o Postgres no Docker Desktop, que soma milissegundos a cada consulta. Repetir
   o k6 contra o staging (Fase B) antes de dizer que a meta de p95 vale em produção.
