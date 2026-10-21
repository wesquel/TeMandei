# 0025. Endurecimento, carga e onboarding (semana 8)

Status: aceita

## Acesso cruzado com o filtro do código desligado

O isolamento entre escritórios tem duas camadas: o filtro `escritorio_id = :e` nas consultas e o RLS do banco. Testar só com as duas
ligadas não prova que a segunda funciona. `NoCodeTenantFilter` embrulha o `DataSource` da aplicação (nunca o pool do papel de sistema)
e troca cada `escritorio_id = ?` por `(?::uuid is not null)` antes de a consulta chegar ao Postgres: a condição some, o número de
parâmetros fica igual. A mesma suíte (`CrossAccessSuite`) roda nos dois modos. Prova de que o teste enxerga: com o RLS de `cliente`
desligado de propósito, a versão sem filtro falha com o cliente de outro escritório devolvido em 200.

A suíte exige **404** (nunca 403) em toda rota que recebe o identificador de um recurso de outro escritório, confere que o recurso
continua intacto, que as listas de B nunca contêm algo de A, que sem login tudo responde 401, que colaborador não alcança rota de
administrador e que o painel do operador não abre com sessão de escritório. Um teste de **cobertura** lista as rotas do Spring e
falha se uma nova não estiver no catálogo ou numa lista de exceções com motivo: ninguém "esquece" uma rota.

## O que a carga mudou

- **A inspeção do arquivo saía de dentro da transação.** `concluir` segurava uma conexão do banco enquanto lia o arquivo, conferia o
  tipo e recodificava imagens. Com o pool de 10 bastavam ~7 envios simultâneos para enfileirar tudo, inclusive o painel. Agora são duas
  transações curtas com a inspeção no meio, e um trinco em memória por arquivo (clique duplo) garante um "concluir" por vez. Em mais de
  uma instância (Fase B) o trinco vira um estado `VERIFICANDO` no banco ou `pg_advisory_lock`.
- **Pool de 20** (`TEMANDEI_DB_POOL_SIZE`) com espera máxima de 5 s. Nos testes, 5 (cada contexto em cache tem o seu pool).
- Job de lembretes: 380 lembretes em ~11 s, painel respondendo ao lado (p95 27 ms). O limite por rodada (1000) fica como está.

## Backup

`tools/db-backup.mjs`: `pg_dump -Fc` do banco primeiro e o pacote de arquivos depois (o pacote é superconjunto do banco, nunca o
contrário). `verify` restaura numa base temporária e confere o que não pode se perder: RLS (políticas e comportamento do papel da
aplicação), GRANTs, migrações e a presença de cada arquivo concluído no pacote. Restaurar em cima da base de verdade exige
`--sobrescrever`.

## Higiene de log

`LogHygieneIntegrationTest` grava todos os logs enquanto provoca erros com valores-sentinela (login errado, cadastro repetido, corpo
inválido, link e webhook inválidos, SMTP cuja mensagem de erro traz o endereço, lembrete e onboarding que falham) e procura os
sentinelas em mensagens, argumentos, mensagens de exceção e rastros. Achou um vazamento real: o aviso de convite não enviado logava
`e.getMessage()` do SMTP, que traz o e-mail do convidado. Agora loga só a classe do erro. **Risco que fica:** rastro de exceção de banco
pode trazer valores de linha; acesso aos logs é restrito e fica no runbook.

## Onboarding

- **Checklist sem tabela:** `GET /api/onboarding` calcula os 3 passos do que existe (cliente com contato, solicitação criada,
  atividade do cliente final na trilha). Nunca fica desatualizado e não há estado para sincronizar. "Dispensar" é só do navegador.
- **E-mails dos dias 0, 1, 3, 7 e 12** na fila existente (`notificacao_envio`, tipo `ONBOARDING`, índice único por usuário e passo):
  um por administrador, só dentro do horário de envio do escritório (menos a boas-vindas), cada passo vale por 2 dias (a boas-vindas,
  por 1) para que um serviço parado não despeje a sequência inteira nem em conta antiga.
- **Reavaliados na hora de enviar**, como os lembretes: dia 1 e 3 somem se os 3 passos já foram feitos; dia 7 e 12 somem para quem já
  assinou (`PlanGuard.trialDaysLeft`); quem desligou "Dicas de início" depois de o e-mail entrar na fila não recebe.
- O texto fica em `messages.properties`, puro, e sempre diz como parar de receber.

## Consequências

- Rota nova sem entrada no catálogo do acesso cruzado quebra o build (de propósito).
- Pendências externas para fechar a Fase A: revisão do advogado (textos legais) e do contador (modelos), contatos do plano de incidente.
- A Fase B repete a suíte de acesso cruzado e o `SecurityIntegrationTest` contra o staging e contra o adaptador S3.
