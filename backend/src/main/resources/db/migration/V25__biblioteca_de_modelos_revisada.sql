-- Os quatro modelos da biblioteca (escritorio_id nulo) ja foram conferidos por contador: saem de "a revisar por contador".
-- Os modelos que cada escritorio copia ou cria continuam com a marca dele (o campo "Revisado pelo meu contador" do editor) e os itens de base
-- (item_base) nao mudam aqui.
-- Como na V9, o RLS e FORCE tambem para o dono da tabela: so fica desligado durante o UPDATE.
ALTER TABLE modelo NO FORCE ROW LEVEL SECURITY;
UPDATE modelo SET revisado_por_contador = true WHERE escritorio_id IS NULL AND revisado_por_contador = false;
ALTER TABLE modelo FORCE ROW LEVEL SECURITY;
