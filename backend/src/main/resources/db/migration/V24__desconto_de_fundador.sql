-- Desconto de fundador: a assinatura guarda o percentual (0 = sem desconto) e ate quando vale. O escritorio fundador ganha o desconto no
-- cadastro; o relogio dos 12 meses so comeca na PRIMEIRA COBRANCA (quando a assinatura e criada no Asaas), por isso desconto_ate nasce vazio.
-- Vazio com percentual > 0 quer dizer "ainda nao comecou a contar": o desconto vale.
ALTER TABLE assinatura ADD COLUMN desconto_percentual integer     NOT NULL DEFAULT 0 CHECK (desconto_percentual BETWEEN 0 AND 90);
ALTER TABLE assinatura ADD COLUMN desconto_ate        timestamptz;

-- Quem ja era fundador antes desta migracao tambem ganha (como na V16, o RLS e FORCE tambem para o dono: so fica desligado durante o UPDATE).
ALTER TABLE assinatura NO FORCE ROW LEVEL SECURITY;
UPDATE assinatura SET desconto_percentual = 50 WHERE escritorio_id IN (SELECT escritorio_fundador_id FROM fundador);
ALTER TABLE assinatura FORCE ROW LEVEL SECURITY;
