# 0003. Row-Level Security completo no MVP

Status: aceita

Política em toda tabela com `escritorio_id`, `FORCE ROW LEVEL SECURITY`. Três papéis de banco: `coleta_owner` (migrações), `coleta_app` (requisições, sem privilégio de dono) e `coleta_system` (jobs e painel do operador, BYPASSRLS). Cada requisição define `SET LOCAL app.escritorio_id` na transação.

**Por quê:** vazamento entre escritórios é o risco que encerra o negócio; o RLS é a segunda camada se o filtro do código falhar, e é mais barato adotar no início.
