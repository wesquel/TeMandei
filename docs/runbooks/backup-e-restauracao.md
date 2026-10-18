# Backup e restauração (Fase A, ambiente local)

Cobre o Postgres local (docker compose) e a pasta de arquivos enviados (`backend/data/files`). Na Fase B isto é substituído pelo
backup automático do RDS (restauração para um ponto no tempo) e pelo versionamento do S3; o princípio de ensaiar a restauração
continua valendo.

## O que é guardado

| O quê | Como | Onde fica |
|---|---|---|
| Banco inteiro (dados, políticas de RLS, funções, GRANTs, histórico de migrações) | `pg_dump -Fc` | `backups/<data-hora>/coleta.dump` |
| Arquivos enviados pelos clientes | `tar.gz` da pasta de arquivos | `backups/<data-hora>/arquivos.tar.gz` |

**Ordem importa:** o dump do banco sai primeiro e os arquivos depois. Assim o pacote de arquivos é um *superconjunto* do que o
banco conhece (sobra, no máximo, um arquivo que ainda não tinha sido concluído, que a limpeza de envios abandonados apaga). O
contrário, banco novo e arquivos velhos, deixaria linhas apontando para arquivos que não existem.

## Fazer um backup

```
make backup           # node tools/db-backup.mjs backup
```

Para rodar todo dia, agende o comando no Agendador de Tarefas do Windows (ou `cron`) com a pasta do repositório como diretório
de trabalho. Sugestão: 1 por dia, guardar os 7 últimos diários e 4 semanais, e **copiar para fora desta máquina** (disco externo
ou armazenamento em nuvem com criptografia): um backup na mesma máquina não protege da perda da máquina. Os backups têm dados de
clientes finais; trate-os como tal (senha no disco, acesso restrito) e apague os antigos.

## Conferir que o backup serve (não toca na base de verdade)

```
make restore-check    # node tools/db-backup.mjs verify
```

Restaura o último backup numa base temporária (`coleta_verify`), confere e a apaga. Confere: todas as tabelas voltaram, as
**políticas de RLS** voltaram (o papel da aplicação, sem contexto de escritório, vê zero escritórios), o papel do sistema vê tudo, os
GRANTs de escrita continuam, o histórico de migrações está inteiro e **cada arquivo que o banco diz ter está no pacote de
arquivos**. Saída esperada: "Restauração conferida: tabelas, RLS, GRANTs e migrações." Rode depois de qualquer mudança no banco e,
no mínimo, uma vez por mês.

## Restaurar de verdade (desastre)

1. Pare o backend (`Ctrl+C` no `make backend`). Não pare o Docker.
2. Escolha o backup (pasta `backups/<data-hora>`; sem argumento, o mais recente).
3. Banco: `node tools/db-backup.mjs restore backups/<data-hora> --db coleta --sobrescrever`. O `--sobrescrever` é obrigatório porque
   isto **apaga a base atual**. Sem `--db coleta`, restaura em `coleta_restore`, ao lado, para inspecionar sem risco.
4. Arquivos: `tar -xzf backups/<data-hora>/arquivos.tar.gz -C backend/data/files` (a pasta já existindo, sem apagá-la).
5. Suba o backend. Ele só aplica migrações que faltarem (um backup antigo sobe e migra sozinho).
6. Confira: entre com uma conta, abra uma solicitação com arquivo e baixe o ZIP.

Os papéis `coleta_owner`, `coleta_app` e `coleta_system` não fazem parte do dump: ficam no cluster e são criados por
`docker/postgres/init/01-roles.sh` na primeira subida do volume. Se o volume foi perdido, `make up` recria os papéis; depois
restaure como acima.

## Recuperar um único escritório (exclusão por engano)

Cancelar um escritório dá 30 dias de arrependimento (Configurações, "Reativar"). **Depois da exclusão definitiva só o backup
resolve**, e não há ferramenta pronta para restaurar um escritório só:

1. `node tools/db-backup.mjs restore backups/<data-hora>` (cria `coleta_restore`, sem tocar na base viva).
2. Com o contador e o advogado de acordo, copie as linhas do escritório (todas as tabelas com `escritorio_id`) e os arquivos
   correspondentes (chaves em `arquivo.chave`) para a base viva. Faça num ambiente de teste primeiro.
3. Registre o que foi feito na trilha de incidentes (`docs/runbooks/resposta-a-incidente.md`).

## Fase B

- RDS: backup automático com retenção de 7 a 35 dias e restauração para ponto no tempo; **ensaiar a restauração** em instância
  separada antes da produção (item do checklist da Fase B).
- S3: versionamento ligado e ciclo de vida que respeita a retenção dos escritórios; o `FileStorageContractTest` já cobre o adaptador.
- Backups entre contas/regiões e com criptografia gerenciada (KMS).
