# Backup e restauração (Fase A, ambiente local)

Cobre o Postgres local (docker compose) e a pasta de arquivos enviados (`backend/data/files`). Na Fase B isto é substituído pelo
backup automático do RDS (restauração para um ponto no tempo) e pelo versionamento do S3; o princípio de ensaiar a restauração
continua valendo.

## O que é guardado

| O quê | Como | Onde fica |
|---|---|---|
| Banco inteiro (dados, políticas de RLS, funções, GRANTs, histórico de migrações) | `pg_dump -Fc` | `backups/<data-hora>/temandei.dump` |
| Arquivos enviados pelos clientes | `tar.gz` da pasta de arquivos | `backups/<data-hora>/arquivos.tar.gz` |

**Ordem importa:** o dump do banco sai primeiro e os arquivos depois. Assim o pacote de arquivos é um *superconjunto* do que o
banco conhece (sobra, no máximo, um arquivo que ainda não tinha sido concluído, que a limpeza de envios abandonados apaga). O
contrário, banco novo e arquivos velhos, deixaria linhas apontando para arquivos que não existem.

## Fazer um backup

```
make backup           # node tools/db-backup.mjs backup
```

### Todo dia, sozinho

```
make backup-agendar               # agenda às 02:00 (HORA=03:30 muda a hora)
make backup-desagendar            # tira o agendamento
```

No Windows cria a tarefa "TeMandei backup diario" no Agendador de Tarefas; em outros sistemas imprime a linha do `crontab`. A tarefa
roda `backup --rotacionar`: faz o backup e **apaga os antigos**, ficando com os **7 mais recentes e 1 por semana nas 4 semanas
seguintes** (`make backup-teste` ensaia essa regra). O resultado de cada execução vai para `backups/agendado.log`. **O Docker precisa
estar ligado** na hora agendada: se não estiver, o backup daquele dia falha e o log diz (confira o log de vez em quando).

### Para fora desta máquina

Um backup na mesma máquina não protege da perda da máquina. Aponte uma pasta que seja sincronizada ou um disco externo:

```
node tools/db-backup.mjs backup --rotacionar --copiar-para "D:\copias-temandei"
```

(para a tarefa diária: `make backup-agendar COPIA=D:/copias-temandei`; a cópia **não é rotacionada**, apague as velhas à mão). Se
a pasta for sincronizada com a nuvem, use uma conta com verificação em duas etapas. Os backups têm dados de clientes finais; trate-os como
tal (senha no disco, acesso restrito, apague os antigos). `--conferir` roda a restauração de conferência logo depois do backup.

## Conferir que o backup serve (não toca na base de verdade)

```
make restore-check    # node tools/db-backup.mjs verify
```

Restaura o último backup numa base temporária (`temandei_verify`), confere e a apaga. Confere: todas as tabelas voltaram, as
**políticas de RLS** voltaram (o papel da aplicação, sem contexto de escritório, vê zero escritórios), o papel do sistema vê tudo, os
GRANTs de escrita continuam, o histórico de migrações está inteiro e **cada arquivo que o banco diz ter está no pacote de
arquivos**. Saída esperada: "Restauração conferida: tabelas, RLS, GRANTs e migrações." Rode depois de qualquer mudança no banco e,
no mínimo, uma vez por mês.

## Restaurar de verdade (desastre)

1. Pare o backend (`Ctrl+C` no `make backend`). Não pare o Docker.
2. Escolha o backup (pasta `backups/<data-hora>`; sem argumento, o mais recente).
3. Banco: `node tools/db-backup.mjs restore backups/<data-hora> --db temandei --sobrescrever`. O `--sobrescrever` é obrigatório porque
   isto **apaga a base atual**. Sem `--db temandei`, restaura em `temandei_restore`, ao lado, para inspecionar sem risco.
4. Arquivos: `tar -xzf backups/<data-hora>/arquivos.tar.gz -C backend/data/files` (a pasta já existindo, sem apagá-la).
5. Suba o backend. Ele só aplica migrações que faltarem (um backup antigo sobe e migra sozinho).
6. Confira: entre com uma conta, abra uma solicitação com arquivo e baixe o ZIP.

Os papéis `temandei_owner`, `temandei_app` e `temandei_system` não fazem parte do dump: ficam no cluster e são criados por
`docker/postgres/init/01-roles.sh` na primeira subida do volume. Se o volume foi perdido, `make up` recria os papéis; depois
restaure como acima.

## Recuperar um único escritório (exclusão por engano)

Cancelar um escritório dá 30 dias de arrependimento (Configurações, "Reativar"). **Depois da exclusão definitiva só o backup
resolve.** A ferramenta devolve **um escritório só**, sem mexer nos outros:

1. **Simule** (não altera nada): `node tools/db-backup.mjs restore-office <id-do-escritório | e-mail de um usuário dele> [backups/<data-hora>]`.
   Ela restaura o backup numa base temporária e mostra, tabela a tabela, quantas linhas o escritório tem no backup e na base viva. Sem
   a pasta, usa o backup mais recente.
2. Com o contador e o advogado de acordo (e o dono do escritório sabendo que **o que foi criado depois do backup se perde**), pare o
   backend e **aplique**: o mesmo comando com `--aplicar`. Ele faz um backup de segurança da base viva, apaga as linhas atuais do
   escritório e copia as do backup **numa única transação** (se algo falhar, nada muda), e devolve os arquivos enviados a
   `backend/data/files` a partir de `arquivos.tar.gz`.
3. As sessões não voltam (as pessoas entram de novo). Suba o backend, entre com uma conta do escritório e abra uma solicitação com arquivo.
4. Registre o que foi feito na trilha de incidentes (`docs/runbooks/resposta-a-incidente.md`).

`make restore-office-teste` ensaia tudo isso na base local (exclui o escritório com mais dados, restaura e confere que voltou igual e
que os outros não mudaram). Se o backup for **mais antigo** que a base viva, colunas novas ficam no valor padrão; se a coluna nova for
obrigatória sem padrão, a transação falha e nada muda: restaure num ambiente de teste e migre antes.

## Fase B

- RDS: backup automático com retenção de 7 a 35 dias e restauração para ponto no tempo; **ensaiar a restauração** em instância
  separada antes da produção (item do checklist da Fase B).
- S3: versionamento ligado e ciclo de vida que respeita a retenção dos escritórios; o `FileStorageContractTest` já cobre o adaptador.
- Backups entre contas/regiões e com criptografia gerenciada (KMS).
