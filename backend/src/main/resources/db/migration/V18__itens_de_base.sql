-- Itens de base: a biblioteca de itens que o escritorio escolhe ao montar um modelo (a pessoa digita pouco e o item ja vem
-- completo: instrucao, "por que pedimos", exemplo e opcoes de "nao se aplica"). Globais e somente leitura para a aplicacao; os
-- 35 primeiros saem dos modelos da biblioteca (V5/V9) e os demais sao novos. Todos nascem "a revisar por contador".
-- "sugerido" marca os itens que a categoria traz marcados ao comecar um modelo novo.
CREATE TABLE item_base (
    id                   uuid PRIMARY KEY,
    categoria            text    NOT NULL CHECK (categoria IN ('IRPF', 'FECHAMENTO_MENSAL', 'ADMISSAO', 'ABERTURA_EMPRESA', 'GERAL')),
    ordem                integer NOT NULL,
    titulo               text    NOT NULL,
    instrucao            text,
    por_que              text,
    exemplo              text,
    tipo                 text    NOT NULL CHECK (tipo IN ('ARQUIVO', 'TEXTO', 'VALOR', 'DATA', 'SIM_NAO')),
    obrigatorio          boolean NOT NULL DEFAULT true,
    sensivel             boolean NOT NULL DEFAULT false,
    pede_arquivo_se_sim  boolean NOT NULL DEFAULT false,
    opcoes_nao_se_aplica jsonb   NOT NULL DEFAULT '[]'::jsonb,
    sugerido             boolean NOT NULL DEFAULT false,
    revisado_por_contador boolean NOT NULL DEFAULT false,
    CONSTRAINT item_base_arquivo_so_sim_nao CHECK (NOT pede_arquivo_se_sim OR tipo = 'SIM_NAO')
);
CREATE INDEX item_base_categoria_idx ON item_base (categoria, ordem);
-- A aplicacao so le: quem altera o catalogo e uma migracao.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON item_base FROM temandei_app, temandei_system;

-- Itens que o escritorio guarda para reutilizar ("Salvar este item nos meus itens"); aqui o RLS vale como nas demais tabelas.
CREATE TABLE item_proprio (
    id                   uuid PRIMARY KEY,
    escritorio_id        uuid    NOT NULL REFERENCES escritorio (id),
    titulo               text    NOT NULL,
    instrucao            text,
    por_que              text,
    exemplo              text,
    tipo                 text    NOT NULL CHECK (tipo IN ('ARQUIVO', 'TEXTO', 'VALOR', 'DATA', 'SIM_NAO')),
    obrigatorio          boolean NOT NULL DEFAULT true,
    sensivel             boolean NOT NULL DEFAULT false,
    pede_arquivo_se_sim  boolean NOT NULL DEFAULT false,
    opcoes_nao_se_aplica jsonb   NOT NULL DEFAULT '[]'::jsonb,
    criado_em            timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT item_proprio_arquivo_so_sim_nao CHECK (NOT pede_arquivo_se_sim OR tipo = 'SIM_NAO')
);
CREATE UNIQUE INDEX item_proprio_titulo_uk ON item_proprio (escritorio_id, lower(titulo));
ALTER TABLE item_proprio ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_proprio FORCE ROW LEVEL SECURITY;
CREATE POLICY item_proprio_tenant ON item_proprio
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

-- A exclusao total do escritorio tambem leva os itens guardados (V12/V13/V15).
CREATE OR REPLACE FUNCTION excluir_escritorio_definitivo(alvo uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM set_config('app.escritorio_id', alvo::text, true);
    DELETE FROM evento WHERE escritorio_id = alvo;
    DELETE FROM notificacao_envio WHERE escritorio_id = alvo;
    DELETE FROM recorrencia_execucao WHERE escritorio_id = alvo;
    DELETE FROM recorrencia WHERE escritorio_id = alvo;
    DELETE FROM solicitacao WHERE escritorio_id = alvo;
    DELETE FROM cliente_ativo_mes WHERE escritorio_id = alvo;
    DELETE FROM cliente WHERE escritorio_id = alvo;
    DELETE FROM modelo_item WHERE escritorio_id = alvo;
    DELETE FROM modelo WHERE escritorio_id = alvo;
    DELETE FROM item_proprio WHERE escritorio_id = alvo;
    DELETE FROM convite WHERE escritorio_id = alvo;
    DELETE FROM codigo_recuperacao WHERE escritorio_id = alvo;
    DELETE FROM token_conta WHERE escritorio_id = alvo;
    DELETE FROM uso_aviso WHERE escritorio_id = alvo;
    DELETE FROM assinatura_evento WHERE escritorio_id = alvo;
    DELETE FROM assinatura WHERE escritorio_id = alvo;
    DELETE FROM usuario WHERE escritorio_id = alvo;
    DELETE FROM escritorio WHERE id = alvo;
    PERFORM set_config('app.escritorio_id', '', true);
END
$$;

INSERT INTO item_base (id, categoria, ordem, titulo, instrucao, por_que, exemplo, tipo, obrigatorio, sensivel, pede_arquivo_se_sim,
                       opcoes_nao_se_aplica, sugerido) VALUES
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 10, $t$Documento com foto e CPF dos sócios$t$, $t$Para cada sócio, fotografe o RG ou a CNH, frente e verso, sobre uma superfície plana e com boa luz.
Se o documento não tem o CPF, envie também o comprovante de CPF.
A foto e os números precisam estar legíveis. Pode enviar todos os arquivos juntos.$t$, $t$Os documentos dos sócios são exigidos para registrar a empresa na Junta Comercial e na Receita.$t$, $t$Foto da frente e do verso da CNH de cada sócio.$t$, 'ARQUIVO', true, true, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 20, $t$Comprovante de residência dos sócios$t$, $t$Envie uma conta de luz, água, gás, internet ou telefone de cada sócio, emitida nos últimos 3 meses.
Pode ser foto ou PDF, com o endereço completo e o CEP.$t$, $t$O endereço de cada sócio faz parte do contrato social.$t$, $t$PDF ou foto da conta de luz de cada sócio.$t$, 'ARQUIVO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 30, $t$Estado civil e regime de bens$t$, $t$Para cada sócio, escreva o nome, o estado civil e, se for casado ou viver em união estável, o regime de bens (comunhão parcial, comunhão universal ou separação total).
O regime está na certidão de casamento ou na escritura da união estável.$t$, $t$O contrato social registra o estado civil, e o regime de bens pode exigir a assinatura do cônjuge.$t$, $t$João Silva: casado, comunhão parcial de bens
Maria Souza: solteira$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 40, $t$Endereço da empresa$t$, $t$Escreva o endereço completo do imóvel onde a empresa vai funcionar: rua, número, complemento, bairro, cidade, estado e CEP.
Se vai funcionar na sua casa, informe o endereço da residência.
Avise se o imóvel é alugado, próprio ou cedido.$t$, $t$O endereço define a prefeitura que libera o alvará e alguns impostos locais.$t$, $t$Rua das Flores, 120, sala 2, Centro, São Paulo/SP, CEP 01000-000 (imóvel alugado)$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 50, $t$Inscrição do imóvel (IPTU)$t$, $t$Procure o carnê do IPTU do imóvel (ou o boleto ou PDF enviado pela prefeitura).
A inscrição imobiliária é um número que aparece no topo do carnê.
Se não achar o carnê, o site da prefeitura permite consultar pelo endereço.
Envie uma foto ou o PDF da página com esse número.$t$, $t$A prefeitura confere a inscrição do imóvel para liberar o alvará de funcionamento.$t$, $t$Foto da primeira página do carnê do IPTU, com a inscrição.$t$, 'ARQUIVO', true, false, false, $t$["Ainda não tenho o imóvel definido"]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 60, $t$Atividades da empresa$t$, $t$Conte o que a empresa vai fazer e vender, com o máximo de detalhes.
Se houver mais de uma atividade, liste todas e diga qual é a principal.
Se já souber, diga se vai atender o público no local, vender pela internet ou prestar serviços na casa do cliente.$t$, $t$As atividades definem o código (CNAE), o imposto e as licenças que a empresa precisa.$t$, $t$Venda de roupas femininas em loja física e pela internet. Atividade principal: venda na loja.$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 70, $t$Capital social e divisão entre os sócios$t$, $t$Informe o valor do capital social (o dinheiro ou os bens que os sócios colocam na empresa) e quanto cada sócio vai colocar, em reais e em porcentagem.
Se não tiver certeza, escreva uma sugestão: o escritório orienta.$t$, $t$A divisão do capital define a participação de cada sócio nos lucros e nas decisões.$t$, $t$Capital de R$ 10.000,00: João 60% (R$ 6.000,00) e Maria 40% (R$ 4.000,00)$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 80, $t$Opções de nome da empresa$t$, $t$Escreva 3 nomes para a empresa, do que você mais gosta para o que menos gosta.
Evite nomes muito comuns, porque podem já estar registrados.
Se quiser, informe também um nome fantasia (o nome da loja ou da marca).$t$, $t$Se o primeiro nome já existir na Junta Comercial, usamos o segundo, e o registro não atrasa.$t$, $t$1. Flor de Lis Moda Ltda
2. Lis Boutique Ltda
3. Moda Flor Ltda$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 90, $t$Documento de identidade com foto$t$, $t$Use o RG ou a CNH (o documento digital também vale).
Fotografe a frente e o verso sobre uma superfície plana, com boa luz e sem cortar as bordas.
A foto e os números precisam estar legíveis.$t$, $t$Conferimos seu nome, CPF e data de nascimento para registrar a admissão sem erro.$t$, $t$Foto da frente e do verso da CNH ou do RG.$t$, 'ARQUIVO', true, true, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 100, $t$Carteira de Trabalho Digital$t$, $t$Abra o aplicativo “Carteira de Trabalho Digital” e entre com a sua conta gov.br.
Abra a sua carteira e vá até a tela com os seus dados.
Tire um print dessa tela, com o número e a série da carteira, e envie aqui.$t$, $t$A carteira confirma o seu histórico de trabalho e os dados do registro.$t$, $t$Print da tela de dados da Carteira de Trabalho Digital.$t$, 'ARQUIVO', true, false, false, $t$["Ainda não tenho a Carteira de Trabalho Digital"]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 110, $t$Comprovante de residência$t$, $t$Envie uma conta de luz, água, gás, internet ou telefone, em seu nome ou de quem mora com você.
Pode ser foto ou PDF, emitida nos últimos 3 meses.
O endereço precisa estar completo, com CEP.$t$, $t$O endereço vai no seu registro e é usado para calcular o vale-transporte.$t$, $t$PDF ou foto da conta de luz do mês passado.$t$, 'ARQUIVO', true, false, false, $t$["Moro de aluguel e não tenho conta no meu nome"]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 120, $t$Dados bancários para o salário$t$, $t$Informe o banco, a agência e a conta com o dígito. A conta deve estar no seu nome.
Pode ser conta corrente, poupança ou conta salário.
Confira no aplicativo do banco para não errar.$t$, $t$É nessa conta que o salário será depositado. Um número errado atrasa o pagamento.$t$, $t$Nubank, agência 0001, conta 1234567-8$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 130, $t$Certidões dos filhos$t$, $t$Envie a certidão de nascimento de cada filho menor de 14 anos, em foto ou PDF.
Se quiser receber o salário-família ou cadastrar os filhos como dependentes, o documento é necessário.$t$, $t$A certidão libera o salário-família e o cadastro dos filhos como dependentes.$t$, $t$Foto da certidão de nascimento, frente e verso.$t$, 'ARQUIVO', false, true, false, $t$["Não tenho filhos menores de 14 anos"]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 140, $t$Exame admissional (ASO)$t$, $t$Faça o exame na clínica indicada pela empresa. Ela entrega o ASO (Atestado de Saúde Ocupacional) em papel ou em PDF.
Fotografe todas as páginas ou envie o PDF.
O documento precisa estar assinado pelo médico.$t$, $t$Sem o ASO, o trabalho não pode começar. O arquivo fica protegido e só o escritório vê.$t$, $t$PDF do ASO assinado pelo médico.$t$, 'ARQUIVO', true, true, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'ADMISSAO', 150, $t$Dados complementares$t$, $t$Escreva, em linhas separadas: endereço completo com CEP, escolaridade, estado civil, contato de emergência (nome e telefone) e se vai usar vale-transporte (e qual trajeto).$t$, $t$São dados exigidos no registro do funcionário e no cálculo do vale-transporte.$t$, $t$Rua das Flores, 120, Centro, CEP 01000-000
Ensino médio completo
Solteiro
Contato de emergência: Maria (mãe), (11) 91234-5678
Vale-transporte: sim, ônibus, ida e volta$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 160, $t$Extratos de todas as contas$t$, $t$Entre no internet banking ou no aplicativo do banco da empresa.
Procure “Extrato” e escolha o período do dia 1 ao último dia do mês.
Baixe em PDF (ou em OFX, se o banco oferecer).
Repita para cada conta da empresa, inclusive poupança e contas digitais, e envie todos juntos.$t$, $t$O extrato é a base da contabilidade: é com ele que o escritório confere entradas, saídas e impostos do mês.$t$, $t$PDF do extrato da conta corrente do mês.$t$, 'ARQUIVO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 170, $t$Maquininhas e contas de pagamento$t$, $t$Entre no portal ou no aplicativo da maquininha (Stone, Cielo, PagSeguro, Mercado Pago etc.).
Baixe o relatório de vendas e o de repasses do mês.
Se usa mais de uma maquininha ou conta de pagamento, envie um relatório de cada.$t$, $t$As vendas no cartão precisam bater com o que entrou no banco, senão o faturamento fica errado.$t$, $t$Relatório de vendas do mês, em PDF ou planilha.$t$, 'ARQUIVO', true, false, false, $t$["A empresa não usa maquininha", "Não houve vendas por maquininha neste mês"]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 180, $t$Comprovantes de despesas$t$, $t$Junte boletos pagos, recibos e notas das compras e serviços do mês que não chegaram por e-mail.
Fotografe cada papel com boa luz, com o valor e a data visíveis.
Pode enviar várias fotos de uma vez.$t$, $t$Despesa sem comprovante pode não ser aceita para diminuir o imposto da empresa.$t$, $t$Foto do recibo do aluguel, com valor e data legíveis.$t$, 'ARQUIVO', true, false, false, $t$["Todas as notas já foram enviadas por e-mail", "Não houve despesas fora do e-mail neste mês"]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 190, $t$Fatura do cartão da empresa$t$, $t$Se a empresa tem cartão de crédito próprio, abra o aplicativo do banco.
Entre em “Fatura” e baixe o PDF da fatura fechada no mês.
Se há mais de um cartão, envie um PDF de cada.$t$, $t$As compras no cartão são despesas da empresa e precisam entrar na contabilidade do mês certo.$t$, $t$PDF da fatura fechada do cartão.$t$, 'ARQUIVO', false, false, false, $t$["A empresa não tem cartão de crédito", "O cartão não foi usado neste mês"]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 200, $t$Contratos novos no mês?$t$, $t$Responda “Sim” se a empresa fez empréstimo, financiamento, aluguel ou comprou algum bem (máquina, veículo, imóvel) neste mês.
Se sim, envie o contrato ou a nota fiscal.
Se nada disso aconteceu, marque “Não”.$t$, $t$Esses contratos mudam as contas da empresa por vários meses e precisam ser registrados desde o começo.$t$, $t$Contrato de financiamento, em PDF.$t$, 'SIM_NAO', true, false, true, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 210, $t$Eventos da folha$t$, $t$Liste, por funcionário, o que fugiu do salário combinado no mês: horas extras, faltas, atestados, comissões, adiantamentos e bônus.
Uma linha por funcionário, com o valor ou a quantidade de horas.
Se a folha foi normal, escreva “Sem alterações”.$t$, $t$A folha de pagamento é calculada com base nisso. Informação faltando vira diferença no contracheque.$t$, $t$Ana: 8 horas extras e 1 falta
Carlos: comissão de R$ 450,00$t$, 'TEXTO', true, false, false, $t$["Folha sem alterações neste mês", "A empresa não tem funcionários"]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 220, $t$Admissões ou demissões?$t$, $t$Responda “Sim” se alguém entrou ou saiu da empresa neste mês, ou vai entrar ou sair em breve.
O escritório envia outro link para pedir os dados da pessoa.
Se ninguém entrou nem saiu, marque “Não”.$t$, $t$Admissão e demissão têm prazos curtos, e atrasar pode gerar multa para a empresa.$t$, NULL, 'SIM_NAO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 230, $t$Observações$t$, $t$Conte qualquer coisa diferente que aconteceu no mês: venda grande, cliente que não pagou, mudança de endereço, sócio novo, equipamento comprado.
Pode escrever do seu jeito: o escritório lê tudo.$t$, $t$Um detalhe que parece pequeno pode mudar o imposto do mês. É melhor avisar.$t$, $t$Vendi um equipamento usado por R$ 3.000,00 no dia 12.$t$, 'TEXTO', false, false, false, $t$["Nada de diferente neste mês"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 240, $t$Declaração do ano passado$t$, $t$Se você declarou o imposto de renda no ano passado com outro contador, peça a ele o PDF da declaração e o do recibo de entrega.
Se foi por conta própria, no programa da Receita use “Imprimir” para gerar o PDF.
Se não tiver os arquivos, pode pular.$t$, $t$Com a declaração do ano passado conferimos bens, dependentes e dívidas que continuam valendo, e evitamos esquecer algo.$t$, $t$PDF da declaração de 2026 e o recibo de entrega.$t$, 'ARQUIVO', false, false, false, $t$["Não fiz declaração no ano passado", "Foi feita por este escritório"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 250, $t$Informe do empregador$t$, $t$Peça ao RH da empresa o “Comprovante de Rendimentos Pagos”. Muitas empresas liberam no portal ou no aplicativo do funcionário.
Se teve mais de um empregador no ano, envie um informe de cada um.
O documento costuma estar disponível a partir de fevereiro.$t$, $t$A Receita já recebeu esse informe da empresa. Se o valor da sua declaração for diferente, ela pode cair na malha fina.$t$, $t$PDF do “Comprovante de Rendimentos Pagos e de Retenção de Imposto de Renda na Fonte”.$t$, 'ARQUIVO', true, false, false, $t$["Não trabalhei com carteira assinada no ano", "Trabalhei só por conta própria"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 260, $t$Informes de bancos e corretoras$t$, $t$Entre no aplicativo ou no site do banco (ou da corretora) e procure por “Informe de rendimentos”.
Baixe o PDF do ano da declaração.
Faça isso em cada banco, financeira ou corretora em que teve conta, poupança ou investimento, inclusive bancos digitais.
Envie todos os PDFs de uma vez: dá para selecionar vários arquivos.$t$, $t$Os bancos informam à Receita saldos e rendimentos. Precisamos dos mesmos números para a sua declaração bater.$t$, $t$PDF “Informe de Rendimentos Financeiros” de cada banco.$t$, 'ARQUIVO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 270, $t$Aposentadoria ou pensão (INSS)$t$, $t$Abra o aplicativo ou o site Meu INSS e entre com a sua conta gov.br.
Procure por “Extrato de Imposto de Renda” (ou “Informe de Rendimentos”).
Escolha o ano da declaração e baixe o PDF.
Envie o PDF aqui.$t$, $t$O INSS informa à Receita o que pagou a você no ano. Precisamos do mesmo documento para declarar o valor certo.$t$, $t$PDF do extrato para imposto de renda do Meu INSS.$t$, 'ARQUIVO', false, false, false, $t$["Não sou aposentado nem pensionista", "Não recebi benefício do INSS no ano"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 280, $t$Despesas médicas e odontológicas$t$, $t$Junte os recibos e as notas de consultas, exames, dentista, psicólogo, fisioterapia e internações pagos no ano.
Cada recibo precisa ter nome e CPF ou CNPJ de quem atendeu, valor e data.
Fotografe cada um com boa luz ou envie o PDF. Pode mandar vários arquivos.
O que o plano de saúde pagou não entra aqui, e o plano tem um item só dele.$t$, $t$Essas despesas podem diminuir o imposto a pagar, mas só valem com comprovante.$t$, $t$Recibo do dentista com nome, CPF ou CNPJ, valor e data.$t$, 'ARQUIVO', false, true, false, $t$["Não tive despesas médicas ou odontológicas", "Gastei, mas não tenho os recibos"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 290, $t$Plano de saúde$t$, $t$Entre no site ou no aplicativo da operadora e procure por “Informe de pagamentos” (ou “Demonstrativo para Imposto de Renda”).
Baixe o PDF do ano da declaração. Se há dependentes no plano, o documento deve mostrar o valor de cada pessoa.
Se o plano é da empresa e descontado em folha, peça o informe ao RH.$t$, $t$O que você pagou ao plano de saúde pode ser abatido do imposto.$t$, $t$PDF do informe de pagamentos da operadora.$t$, 'ARQUIVO', false, true, false, $t$["Não tenho plano de saúde", "O plano é pago só pela empresa"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 300, $t$Despesas com educação$t$, $t$Peça à escola, à faculdade ou ao curso o “Informe de pagamentos” do ano, ou junte os boletos e os recibos pagos.
O documento deve ter o CNPJ da instituição e o nome de quem estudou.
Inclua as mensalidades suas e as dos dependentes. Cursos livres, idiomas e material escolar normalmente não entram.$t$, $t$As mensalidades escolares podem reduzir o imposto, mas há um limite anual por pessoa e só valem com comprovante.$t$, $t$Declaração de pagamentos da faculdade, com CNPJ e nome do aluno.$t$, 'ARQUIVO', false, false, false, $t$["Não tive despesas com educação", "Os estudos são em escola pública ou com bolsa integral"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 310, $t$Dependentes$t$, $t$Escreva uma linha por dependente, com nome completo, CPF, data de nascimento e parentesco.
Podem ser filhos, cônjuge, pais ou outras pessoas que dependem de você.
Se o dependente tem renda própria, avise na mesma linha.$t$, $t$Cada dependente reduz o imposto e precisa estar com o CPF certo, senão a declaração pode ficar retida.$t$, $t$Maria Souza, CPF 123.456.789-00, nascida em 03/05/2015, filha
José Souza, CPF 987.654.321-00, nascido em 10/01/1950, pai$t$, 'TEXTO', false, false, false, $t$["Não tenho dependentes"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 320, $t$Comprou ou vendeu imóvel ou veículo?$t$, $t$Responda “Sim” se, durante o ano, você comprou, vendeu, doou ou recebeu de herança algum imóvel ou veículo.
Se sim, envie o contrato, a escritura ou a nota fiscal e os comprovantes de pagamento.
Se não aconteceu nada disso, marque “Não”.$t$, $t$Compra e venda de bens precisam aparecer na declaração e podem gerar imposto sobre o ganho.$t$, $t$Contrato de compra e venda ou escritura, em PDF.$t$, 'SIM_NAO', true, false, true, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 330, $t$Recebeu ou pagou aluguel?$t$, $t$Responda “Sim” se você recebeu aluguel de um imóvel seu ou pagou aluguel (por exemplo, o do seu consultório).
Se sim, envie o contrato e os recibos ou comprovantes dos meses.
Se não, marque “Não”.$t$, $t$O aluguel recebido é rendimento e precisa ser declarado. O escritório confere se o aluguel pago entra no seu caso.$t$, $t$Contrato de locação e recibos mensais.$t$, 'SIM_NAO', true, false, true, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 340, $t$Lucros e dividendos recebidos$t$, $t$Peça à empresa da qual você é sócio (ou que lhe pagou lucros) o informe de lucros e dividendos do ano.
Se a empresa é sua, peça ao contador dela.
Envie um arquivo por empresa.$t$, $t$Lucros e dividendos têm regras próprias de declaração, e precisamos do valor exato para classificá-los do jeito certo.$t$, $t$Informe de rendimentos com o campo “Lucros e dividendos”.$t$, 'ARQUIVO', false, false, false, $t$["Não recebi lucros nem dividendos", "Não sou sócio de nenhuma empresa"]$t$::jsonb, true),
    (gen_random_uuid(), 'IRPF', 350, $t$Conta para restituição$t$, $t$Informe o banco, a agência e a conta (com o dígito) onde quer receber a restituição, se houver.
A conta precisa estar no seu nome. Também dá para usar uma chave Pix do tipo CPF.
Confira os números no aplicativo do banco.$t$, $t$Se o imposto pago a mais voltar para você, ele cai nesta conta. Com um número errado, o dinheiro demora a chegar.$t$, $t$Banco do Brasil, agência 1234-5, conta 67890-1$t$, 'TEXTO', true, false, false, $t$[]$t$::jsonb, true),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 360, $t$Notas fiscais de compras$t$, $t$Junte as notas fiscais das compras de mercadorias, insumos ou serviços feitas no mês.
Se o fornecedor mandou o arquivo XML por e-mail, envie o XML (é mais confiável que a foto).
Se só tem a nota em papel, fotografe inteira, sobre uma superfície plana e com boa luz.$t$, $t$As notas de compra mostram o que a empresa pode abater e ajudam a conferir o estoque e os impostos do mês.$t$, $t$Arquivos XML ou PDF das notas dos fornecedores, ou fotos legíveis das notas em papel.$t$, 'ARQUIVO', true, false, false, $t$["Não comprei nada neste mês", "Todas as notas já foram enviadas antes"]$t$::jsonb, false),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 370, $t$Faturamento do mês$t$, $t$Informe o valor total vendido no mês, somando tudo o que entrou: dinheiro, Pix, cartão e boleto.
Use o valor bruto, antes de descontar taxas e impostos.$t$, $t$O faturamento define em qual faixa de imposto a empresa está e é conferido com as notas emitidas.$t$, $t$Ex.: 48.350,00$t$, 'VALOR', true, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 380, $t$Houve movimentação em dinheiro?$t$, $t$Responda “Sim” se houve pagamentos ou recebimentos em dinheiro vivo que não passaram pelo banco.
Responda “Não” se tudo foi pelo banco, por Pix ou pela maquininha.$t$, $t$O dinheiro que não passa pelo banco precisa ser registrado à parte para o fechamento bater.$t$, NULL, 'SIM_NAO', true, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 390, $t$Guias de impostos pagas no mês$t$, $t$Envie os comprovantes de pagamento das guias de impostos que a empresa pagou por conta própria no mês (por exemplo, DAS, FGTS, INSS).
Pode ser o PDF do comprovante ou a foto da tela do banco.$t$, $t$Serve para conferir o que já foi pago e evitar pagar duas vezes.$t$, $t$PDF do comprovante do pagamento da guia, mostrando o valor e a data.$t$, 'ARQUIVO', false, false, false, $t$["Não paguei nenhuma guia por conta própria", "Quem paga as guias é o escritório"]$t$::jsonb, false),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 400, $t$Folha de ponto$t$, $t$Envie a folha de ponto ou o relatório do relógio de ponto de cada funcionário no mês.
Se o ponto é eletrônico, exporte o relatório do mês em PDF.$t$, $t$O ponto confirma as horas extras, faltas e atrasos que entram na folha de pagamento.$t$, $t$PDF do relatório de ponto de todos os funcionários, do dia 1 ao último dia do mês.$t$, 'ARQUIVO', false, false, false, $t$["A empresa não controla ponto", "Não tenho funcionários"]$t$::jsonb, false),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 410, $t$Mudou endereço, sócios ou atividade?$t$, $t$Responda “Sim” se, neste mês, a empresa mudou de endereço, entrou ou saiu algum sócio ou passou a fazer uma atividade nova.
Se nada disso aconteceu, responda “Não”.$t$, $t$Mudanças assim precisam ser registradas nos órgãos oficiais e podem alterar os impostos.$t$, NULL, 'SIM_NAO', true, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'FECHAMENTO_MENSAL', 420, $t$Pró-labore pago aos sócios$t$, $t$Informe o valor total retirado como pró-labore (o “salário” dos sócios) neste mês.
Se há mais de um sócio, some os valores ou escreva um por linha nas observações.$t$, $t$O pró-labore tem contribuição ao INSS e entra nos cálculos do mês.$t$, $t$Ex.: 3.000,00$t$, 'VALOR', false, false, false, $t$["Nenhum sócio retirou pró-labore neste mês"]$t$::jsonb, false),
    (gen_random_uuid(), 'ADMISSAO', 430, $t$Data de início do trabalho$t$, $t$Informe o primeiro dia em que o funcionário vai trabalhar.
Precisa ser uma data futura ou o próprio dia da admissão.$t$, $t$O contrato e o registro do funcionário começam nesta data.$t$, $t$Ex.: 03/11/2026$t$, 'DATA', true, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'ADMISSAO', 440, $t$Número do PIS/NIS$t$, $t$Escreva o número do PIS (ou NIS) do funcionário, só com os números.
Se não souber, abra o aplicativo “Carteira de Trabalho Digital” ou o Meu INSS: o número aparece no perfil.$t$, $t$O PIS identifica o trabalhador no eSocial e no FGTS.$t$, $t$Ex.: 12345678901$t$, 'TEXTO', true, false, false, $t$["Não tenho PIS ainda (primeiro emprego)"]$t$::jsonb, false),
    (gen_random_uuid(), 'ADMISSAO', 450, $t$Foto 3x4$t$, $t$Envie uma foto de rosto, com fundo claro, sem óculos escuros nem boné.
Pode ser tirada com o celular, de frente e com boa luz.$t$, $t$Algumas empresas usam a foto no crachá e na ficha de registro.$t$, $t$Foto de rosto, frente, fundo liso e claro.$t$, 'ARQUIVO', false, false, false, $t$["A empresa não pede foto"]$t$::jsonb, false),
    (gen_random_uuid(), 'ADMISSAO', 460, $t$Trajeto e vale-transporte$t$, $t$Escreva como o funcionário vai ao trabalho: quais ônibus, trens ou metrôs usa e quantas conduções por dia.
Se não vai usar vale-transporte, escreva “Não vou usar”.$t$, $t$O vale-transporte é calculado pelo trajeto e pelos dias trabalhados.$t$, $t$Ex.: Ônibus 123 até o terminal e metrô linha 1: 2 conduções na ida e 2 na volta.$t$, 'TEXTO', false, false, false, $t$["Não vou usar vale-transporte"]$t$::jsonb, false),
    (gen_random_uuid(), 'IRPF', 470, $t$Previdência privada (PGBL)$t$, $t$Entre no site ou no aplicativo da instituição onde você tem previdência privada e procure o “informe de contribuições” do ano.
Se a contribuição foi do tipo PGBL, o informe mostra o valor pago. Baixe o PDF.$t$, $t$As contribuições ao PGBL podem diminuir o imposto a pagar.$t$, $t$PDF do informe de contribuições do ano, mostrando o valor total pago.$t$, 'ARQUIVO', false, false, false, $t$["Não tenho previdência privada", "Tenho só VGBL"]$t$::jsonb, false),
    (gen_random_uuid(), 'IRPF', 480, $t$Bens e direitos comprados no ano$t$, $t$Envie os documentos de qualquer bem comprado durante o ano: escritura ou contrato de imóvel, documento do veículo, nota de compra de bens de valor.
Se foi financiado, envie também o contrato do financiamento.$t$, $t$Os bens novos precisam ser incluídos na declaração com o valor e a data da compra.$t$, $t$Escritura, contrato de compra e venda ou documento do veículo (CRLV).$t$, 'ARQUIVO', false, false, false, $t$["Não comprei nenhum bem neste ano"]$t$::jsonb, false),
    (gen_random_uuid(), 'IRPF', 490, $t$Vendas de ações e fundos$t$, $t$Peça à corretora o relatório de operações do ano, as notas de corretagem ou o informe de rendimentos.
Se você vendeu ações, ETFs ou cotas de fundos, envie tudo o que mostra compras e vendas mês a mês.$t$, $t$Lucro na venda de ações pode ter imposto a pagar, mesmo quando foi vendido no prejuízo de outro mês.$t$, $t$Relatório anual da corretora e notas de corretagem em PDF.$t$, 'ARQUIVO', false, false, false, $t$["Não vendi ações nem fundos no ano", "Só comprei e mantive"]$t$::jsonb, false),
    (gen_random_uuid(), 'IRPF', 500, $t$Criptomoedas$t$, $t$Baixe de cada corretora de criptomoedas o extrato de compras, vendas e transferências do ano (algumas chamam de “relatório de operações”).
Se usou mais de uma corretora, envie o de cada uma.$t$, $t$Compras, vendas e saldos de criptomoedas precisam ser declarados, e o ganho nas vendas pode ter imposto.$t$, $t$Arquivo CSV ou PDF exportado da corretora com todas as operações do ano.$t$, 'ARQUIVO', false, false, false, $t$["Não tenho criptomoedas"]$t$::jsonb, false),
    (gen_random_uuid(), 'IRPF', 510, $t$Doações feitas ou recebidas$t$, $t$Envie o comprovante de qualquer doação em dinheiro ou bens, feita ou recebida, durante o ano: recibo, comprovante de transferência ou escritura de doação.
Se foi doação em família, escreva nas observações quem doou e quem recebeu.$t$, $t$Doações precisam ser declaradas e algumas podem ter imposto estadual.$t$, $t$Recibo ou comprovante de transferência, com nome, CPF e valor.$t$, 'ARQUIVO', false, false, false, $t$["Não fiz nem recebi doações"]$t$::jsonb, false),
    (gen_random_uuid(), 'IRPF', 520, $t$Pensão alimentícia paga$t$, $t$Envie a decisão judicial ou o acordo que fixou a pensão e os comprovantes dos pagamentos feitos no ano.
Se a pensão é descontada em folha, o informe do empregador já mostra: avise nas observações.$t$, $t$A pensão alimentícia paga por decisão judicial pode ser descontada do imposto.$t$, $t$PDF da decisão ou do acordo e comprovantes de pagamento do ano.$t$, 'ARQUIVO', false, true, false, $t$["Não pago pensão alimentícia"]$t$::jsonb, false),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 530, $t$Contrato de aluguel ou escritura do imóvel$t$, $t$Envie o contrato de aluguel (todas as páginas, com as assinaturas) ou a escritura do imóvel onde a empresa vai funcionar.
Se o imóvel é cedido por parente ou sócio, envie uma autorização escrita do dono.$t$, $t$A prefeitura e a Junta Comercial pedem a prova de que a empresa pode usar o endereço.$t$, $t$PDF do contrato completo, com as páginas assinadas.$t$, 'ARQUIVO', false, false, false, $t$["A empresa vai funcionar na minha casa, sem contrato", "Vou usar endereço virtual"]$t$::jsonb, false),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 540, $t$Certidão de casamento ou nascimento dos sócios$t$, $t$Para cada sócio, envie a certidão de casamento (quem é casado) ou de nascimento (quem é solteiro).
A foto precisa pegar a certidão inteira, legível.$t$, $t$O estado civil dos sócios entra no contrato social e define o regime de bens.$t$, $t$Foto ou PDF da certidão atualizada de cada sócio.$t$, 'ARQUIVO', false, true, false, $t$["Já enviei o estado civil por escrito"]$t$::jsonb, false),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 550, $t$Faturamento previsto para os próximos 12 meses$t$, $t$Informe quanto você espera faturar nos próximos 12 meses, somando tudo.
Uma estimativa honesta basta; ela ajuda a escolher o regime de impostos certo.$t$, $t$O faturamento esperado define se a empresa pode ser MEI, Simples Nacional ou outro regime.$t$, $t$Ex.: 240.000,00$t$, 'VALOR', true, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'ABERTURA_EMPRESA', 560, $t$Você já tem certificado digital?$t$, $t$Responda “Sim” se você (ou algum sócio) já tem um certificado digital e-CPF ou e-CNPJ válido.
Responda “Não” se nunca comprou ou se está vencido.$t$, $t$Muitos serviços da empresa exigem certificado digital, e a compra leva alguns dias.$t$, NULL, 'SIM_NAO', false, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 570, $t$Cartão CNPJ$t$, $t$Baixe o comprovante de inscrição e de situação cadastral no site da Receita Federal, digitando o CNPJ da empresa.
Salve em PDF e envie.$t$, $t$O cartão confere o nome, o endereço e as atividades que a empresa tem cadastrados hoje.$t$, $t$PDF do comprovante da Receita Federal, emitido há poucos dias.$t$, 'ARQUIVO', false, false, false, $t$["Ainda não tenho CNPJ"]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 580, $t$Contrato social e alterações$t$, $t$Envie o contrato social e todas as alterações feitas depois dele, na ordem.
Se a empresa é MEI ou individual, envie o certificado ou requerimento de empresário.$t$, $t$O contrato mostra quem são os sócios, o capital e o que a empresa pode fazer.$t$, $t$PDF do contrato social consolidado ou de cada alteração.$t$, 'ARQUIVO', false, false, false, $t$["Sou MEI", "Já enviei antes"]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 590, $t$Procuração$t$, $t$Envie a procuração assinada que autoriza o escritório a atuar em nome da empresa ou da pessoa.
O escritório pode enviar o modelo; depois de assinada, fotografe ou escaneie por inteiro.$t$, $t$Sem a procuração, o escritório não consegue acessar alguns serviços e processos em seu nome.$t$, $t$PDF ou foto da procuração assinada, com todas as páginas.$t$, 'ARQUIVO', false, false, false, $t$["Já tem procuração válida no escritório"]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 600, $t$Documento de identificação (RG ou CNH)$t$, $t$Fotografe o RG ou a CNH, frente e verso, sobre uma superfície plana e com boa luz.
O documento digital também vale, se mostrar a foto e o CPF.$t$, $t$O documento confirma quem é a pessoa nos cadastros e nos contratos.$t$, $t$Foto da frente e do verso do documento, sem cortes nem reflexo.$t$, 'ARQUIVO', true, true, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 610, $t$Comprovante de endereço da empresa$t$, $t$Envie uma conta recente (luz, água, internet ou telefone) em nome da empresa ou do endereço onde ela funciona.
A conta precisa mostrar o endereço completo e ter menos de 90 dias.$t$, $t$Alguns cadastros pedem prova do endereço atual da empresa.$t$, $t$Conta de luz ou água do mês passado, com o endereço visível.$t$, 'ARQUIVO', false, false, false, $t$["O contrato de aluguel já comprova o endereço"]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 620, $t$Contato para tirar dúvidas$t$, $t$Escreva o nome e o telefone (com WhatsApp, se tiver) de quem pode resolver dúvidas do dia a dia sobre os documentos.$t$, $t$Assim o escritório sabe com quem falar quando algo não bate.$t$, $t$Ex.: Marcos, WhatsApp (11) 91234-5678$t$, 'TEXTO', false, false, false, $t$[]$t$::jsonb, false),
    (gen_random_uuid(), 'GERAL', 630, $t$Observações para o contador$t$, $t$Conte qualquer coisa que o contador precise saber e que não coube nos outros itens.
Se não há nada a acrescentar, pode pular.$t$, $t$Um detalhe a mais evita idas e vindas depois.$t$, $t$Ex.: Troquei de banco em outubro; as contas novas estão nos extratos.$t$, 'TEXTO', false, false, false, $t$[]$t$::jsonb, false);
