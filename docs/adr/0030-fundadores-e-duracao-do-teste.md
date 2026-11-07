# 0030. Fundadores: código de convite e teste de 30 dias

Status: aceita

## Decisão

- O teste grátis é de **14 dias** no cadastro comum e de **30 dias** para os **fundadores**. Os dois valores são configuração
  (`temandei.billing.trial-days` e `temandei.billing.founder-trial-days`), não mais uma constante no código. A landing promete 30 dias.
- Quem é fundador se cadastra com um **código de fundador**: `https://temandei.com.br/cadastrar?fundador=CODIGO` abre o campo já preenchido
  (ou a pessoa toca em "Tenho um código de fundador"). Os códigos ficam em `temandei.billing.founder-codes` (lista separada por vírgula;
  vazio = ninguém entra como fundador). **Um código por escritório**, de uso único.
- **Por que um código por pessoa:** os fundadores entram aos poucos (1 ou 2, depois mais 2, depois mais 1). Entregar um código de cada vez
  controla o ritmo, mostra quem usou qual e impede que o link de convite circule. Não dá para virar fundador "por engano": código inválido
  ou já usado **recusa o cadastro** com a mesma mensagem nos dois casos (quem tenta adivinhar não descobre quais códigos existem).
  Gere códigos longos e aleatórios (16 ou mais caracteres).
- O uso fica na tabela global `fundador` (V20): a chave primária impede dois usos e a exclusão do escritório libera o código. A coluna não
  se chama `escritorio_id` de propósito, porque a regra de RLS vale para dados do escritório.
- O escritório fundador aparece com o selo "Fundador" na tela de Assinatura.

- **Vagas e preço:** são **5 vagas** de fundador (a landing não diz mais 20). ~~O R$ 49 por mês é garantido por 12 meses~~ **Substituído pelo
  ADR 0038:** o fundador paga **50% a menos em qualquer plano, por 12 meses** a partir da primeira cobrança, e depois o preço volta ao da tabela
  (com aviso no 10º mês). Uma promessa vitalícia amarraria o preço a custos que ainda não conhecemos (nuvem, gateway, suporte).

## Cadastro fechado (só com código)

`temandei.signup.require-founder-code` (padrão **`true`**) fecha o `/cadastrar` para quem não tem código de fundador: o servidor devolve
403 `CADASTRO_FECHADO` e a tela mostra o aviso, o campo obrigatório e o link da lista de espera. `false` abre para todos. O padrão é fechado
de propósito: esquecer a configuração não abre o cadastro. No desenvolvimento (`application-local.yml`) fica aberto. Quem já tem conta e os
colegas convidados por um administrador não passam por essa regra. A tela pergunta o estado em `GET /api/public/cadastro`. Passo a passo
para chamar pessoas: `docs/runbooks/convites-de-fundador.md`.

## Operação durante o piloto

- Ligar a um novo fundador: pôr o código em `TEMANDEI_BILLING_FOUNDER_CODES` (ou em `application-*.yml`), reiniciar e mandar o link.
- **Dia 30 do primeiro fundador:** com o Asaas ligado (ADR 0031), o fundador assina na tela Assinatura (primeiro vencimento no último dia
  do teste). Se não assinar nem pagar, 1 dia depois do fim a conta vira só leitura e exportação, com um e-mail avisando.
