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

- **Vagas e preço:** são **5 vagas** de fundador (a landing não diz mais 20). O R$ 49 por mês é **garantido por 12 meses**, e não "para
  sempre": depois disso o preço pode mudar com 60 dias de aviso, mantendo um desconto de fundador sobre a tabela. Uma promessa vitalícia
  amarraria o preço a custos que ainda não conhecemos (nuvem, gateway, suporte).

## Operação durante o piloto

- Ligar a um novo fundador: pôr o código em `TEMANDEI_BILLING_FOUNDER_CODES` (ou em `application-*.yml`), reiniciar e mandar o link.
- **Atenção ao dia 30 do primeiro fundador.** Só existe o gateway de pagamento de mentira (o Asaas é da Fase B), então, quando o teste
  acabar, a conta passa a só leitura e exportação. Até lá é preciso ter o Asaas, ou um jeito do operador estender o teste de um escritório.
