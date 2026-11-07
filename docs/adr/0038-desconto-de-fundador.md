# 0038. Desconto de fundador: 50% em qualquer plano, por 12 meses

Status: aceita (2026-11-07). Substitui a promessa "R$ 49 garantido por 12 meses" do ADR 0030 e da landing.

## Contexto

A promessa antiga prendia o fundador a um preço fixo de R$ 49, qualquer que fosse o plano, e nunca teve efeito no código: o Asaas cobraria o valor de tabela.
Um preço fixo também não acompanha o fundador que precisa de um plano maior. Passou-se a um desconto proporcional.

## Decisão

- **50% sobre o preço de tabela, em qualquer plano**, por **12 meses**. O percentual e a duração são configuração
  (`temandei.billing.founder-discount-percent` = 50 e `founder-discount-months` = 12).
- O escritório fundador ganha o desconto **no cadastro** (`assinatura.desconto_percentual`, V24). O relógio dos 12 meses **só começa na primeira cobrança**
  (quando a assinatura é criada no Asaas): `desconto_ate` = primeiro vencimento + 12 meses, gravado uma vez só (assinar de novo depois de cancelar não reinicia).
  Enquanto `desconto_ate` está vazio o desconto vale, e o teste de 30 dias não consome os meses.
- **O desconto acompanha a pessoa, não o plano:** trocar de plano mantém o percentual. O **valor da assinatura no Asaas é o com desconto**, tanto ao criar
  quanto a cada troca (`Discount.apply`). A tela mostra o preço de tabela riscado ao lado do que o escritório paga, e um aviso só para o fundador.
- **Depois dos 12 meses** o preço volta ao da tabela, com **aviso no 10º mês**. A conta do preço já respeita `desconto_ate` (a tela volta ao preço de tabela sozinha).
  O que ainda **falta fazer, antes do 10º mês do primeiro fundador**: um job que avisa por e-mail e, no fim, atualiza o valor da assinatura no Asaas para o da
  tabela. Sem ele o Asaas continuaria cobrando o valor com desconto depois da data.
- A confirmação de troca de plano (antes, o botão trocava na hora e o aviso aparecia fora da tela) mostra o valor que passa a valer; já com assinatura, avisa que
  a próxima fatura muda e que a já gerada continua no valor antigo.

## Conta (taxas do Asaas em 2026-11: Pix R$ 1,08 em promoção, R$ 2,15 cheio; S3 em São Paulo US$ 0,0405 por GB-mês)

Sobra por mês, com o Pix a R$ 2,15 e o armazenamento do plano cheio (dólar a R$ 6): Essencial R$ 24,50 → ~R$ 21; Profissional R$ 49,50 → ~R$ 42;
Escritório R$ 99,50 → ~R$ 83. O custo variável fica entre 5% e 15% do preço com desconto. Ficaram fora da conta a saída de dados do S3 (downloads) e o tempo de suporte.
O risco é limitado pelo número de códigos emitidos (um por escritório, 5 vagas).

## Consequências

- A Política de Privacidade não muda, mas os **Termos de Uso** precisam citar o desconto e o fim dele (revisão do advogado).
- A landing não cita preços absolutos para o fundador (os preços ainda são provisórios): diz "50% de desconto em qualquer plano, por 12 meses".
- Quem já era fundador antes da V24 (o escritório de ensaio) recebeu o desconto na migração.
