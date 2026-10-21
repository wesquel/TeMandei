# 0003. Row-Level Security completo no MVP

Status: aceita

Política em toda tabela com `escritorio_id`, `FORCE ROW LEVEL SECURITY`. Três papéis de banco: `temandei_owner` (migrações), `temandei_app` (requisições, sem privilégio de dono) e `temandei_system` (jobs e painel do operador, BYPASSRLS). Cada requisição define `SET LOCAL app.escritorio_id` na transação.

**Por quê:** vazamento entre escritórios é o risco que encerra o negócio; o RLS é a segunda camada se o filtro do código falhar, e é mais barato adotar no início.

## Refinamento (semana 1)

- **Contexto por transação:** o `TenantAwareTransactionManager` executa `set_config('app.escritorio_id', …, true)` logo depois de abrir cada transação. O contexto é definido antes de abrir a transação e nunca trocado dentro dela (lança erro).
- **Login:** para localizar a conta antes de saber o escritório, existe o escopo `app.login_email`. A política de SELECT de `usuario` aceita `escritorio_id = contexto` **ou** `lower(email) = app_login_email()`; ele só revela a linha com aquele e-mail e não abre nenhuma outra tabela. Assim o login e o cadastro continuam no papel `temandei_app`, sem recorrer ao papel de sistema numa requisição de usuário.
- **Falha fechada:** sem contexto, o banco devolve zero linhas. Testado contra Postgres real, inclusive com o papel dono (FORCE RLS) e com pool de uma conexão.
