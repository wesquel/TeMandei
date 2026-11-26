# 0040. Usuários e armazenamento sem limite nos planos (reversível por configuração)

Status: aceita (2026-11-26). Substitui, na prática, os limites de usuários e armazenamento do ADR 0024 e o limite mole de armazenamento do ADR 0039. O limite de **clientes ativos** continua.

## Contexto

Os três planos (Essencial, Profissional, Escritório) limitavam clientes ativos no mês, usuários (2, 5 e 15) e armazenamento (5, 20 e 60 GB). Na prática, usuários e GB eram números a mais na página de preço, avisos por e-mail ao chegar a 80% e 100%, e um bloqueio possível para quem convida mais gente ou envia mais arquivos, e o produto está em fase de conseguir os primeiros escritórios.

## Decisão

- Por padrão, **nenhum plano limita usuários nem armazenamento**. Só o limite de clientes ativos vale (e o aviso de 80% e 100% dele).
- É um **interruptor de configuração**: `temandei.billing.limit-users-and-storage` (variável `TEMANDEI_BILLING_LIMIT_USERS_AND_STORAGE`), padrão `false`. Com `true`, tudo volta como era: convite barrado acima do limite de usuários, avisos de uso, teto do armazenamento (150%) e conferência de uso ao trocar de plano.
- A tabela `plano` **mantém** os números de usuários e armazenamento de cada plano, e todo o código dos limites continua no backend. Nada foi apagado.
- A API deixa de mandar esses números quando o interruptor está desligado: `usuarios` e `armazenamentoMb` do plano e os medidores `uso.usuarios` e `uso.armazenamento` vêm nulos (ou ausentes). A tela Assinatura e a landing **só deixam de mostrar** os medidores e os números dos planos: **nenhuma tela, texto legal ou resposta promete "sem limite"** (decisão do usuário, 2026-11-26: não prometer). Com o interruptor ligado, mostram os números como antes.
- A cláusula dos planos nos Termos deixou de citar limites de usuários e armazenamento (só cita o de clientes ativos).

## Consequências

- Os testes que exercitam os limites ligam o interruptor por conta própria (`BillingIntegrationTest`, `UserDeactivationIntegrationTest`). `UnlimitedUsersAndStorageIntegrationTest` cobre o padrão desligado.
- **Custo:** armazenamento ilimitado é custo variável do escritório que mais enviar (disco da máquina e S3 de backup). Vale acompanhar pelo painel do operador (armazenamento total e por escritório) e, se um escritório pesar demais, ligar o interruptor ou criar um limite justo (por exemplo, por plano) em vez de voltar ao anterior sem olhar o uso.
- A retenção de arquivos (dias até apagar) continua, e é o que mais controla o espaço.
- Quem voltar a limitar precisa revisar de novo a landing, a tela Assinatura, os Termos e as respostas prontas (e avisar os escritórios que já usam sem limite).
