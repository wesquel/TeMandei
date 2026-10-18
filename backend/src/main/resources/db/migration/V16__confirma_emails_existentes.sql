-- Corrige a V15: o UPDATE que daria e-mail confirmado as contas que ja existiam nao pegou nenhuma linha, porque o RLS e FORCE
-- tambem vale para o dono (sem contexto de escritorio o dono nao enxerga linha nenhuma). Aqui o RLS e desligado so durante o
-- UPDATE (a migracao roda numa transacao, e o desligamento tambem e desfeito se algo falhar).
ALTER TABLE usuario NO FORCE ROW LEVEL SECURITY;
UPDATE usuario SET email_verificado_em = criado_em WHERE email_verificado_em IS NULL
  AND criado_em < (SELECT installed_on FROM flyway_schema_history WHERE version = '15'); -- so quem ja existia quando a V15 entrou
ALTER TABLE usuario FORCE ROW LEVEL SECURITY;
