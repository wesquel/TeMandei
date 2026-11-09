# Runbooks de operação

Situações comuns, o sintoma, como confirmar e o que fazer. Os comandos de banco rodam como dono ou administrador do Postgres
(`docker compose exec postgres psql -U postgres -d temandei`); o painel do operador (`/operador`, com o token) mostra os números sem
expor conteúdo de cliente.

## Lembretes não saem

1. O agendador está ligado? `temandei.scheduler.enabled` (padrão `true`). No log de subida, o aviso *"temandei.system-db.url nao esta
   configurado: lembretes... NAO vao rodar"* significa que falta o papel do sistema.
2. Há lembretes vencidos esperando? `select status, count(*) from lembrete where programado_para <= now() group by 1;`
3. Estão sendo **pulados de propósito**? `select motivo, count(*) from lembrete where status = 'PULADO' group by 1;`. Os motivos
   comuns são: solicitação pausada, contato recusou mensagens, e-mail inválido, limite semanal (5 por contato), fora do horário ou
   dia não útil (esses são reagendados, não pulados).
4. O escritório está com a assinatura atrasada ou cancelada? Nesses estados nada é enviado (Assinatura mostra o motivo).
5. O envio falha? `select erro, count(*) from notificacao_envio where status = 'FALHOU' group by 1;` e `lembrete.tentativas`
   (3 tentativas, com espera crescente de 15 min).

## E-mails não chegam ou voltam

- Local: abra o Mailpit (http://localhost:8025). Em `smtp-real`, tudo é redirecionado para a própria caixa do operador
  (`temandei.mail.redirect-to`), por segurança.
- Bounce permanente ou reclamação de spam chega por `POST /api/webhooks/email` e marca o contato (e-mail inválido ou recusou
  mensagens); o escritório vê o aviso na ficha do cliente. Reativar é corrigir o e-mail do contato. Em produção quem chama é o SNS
  (ligação em `producao.md`, seção 5b); 401 em massa = o segredo do endereço assinado no SNS não é o da variável do servidor.
- Os lembretes e os avisos manuais levam o cabeçalho `List-Unsubscribe` (um `mailto:` para o endereço de respostas do escritório). Quando um
  cliente final "cancela a inscrição" no programa de e-mail dele, chega um e-mail ao escritório: marque o contato como *Pediu para não
  receber mensagens* na ficha do cliente.
- Se cada e-mail levar ~20 s, é a consulta de DNS reverso do Jakarta Mail (veja o ADR 0024 e `mail.host`).
- O log guarda só a **classe** do erro de envio (a mensagem do SMTP traz o endereço do destinatário).

## Webhooks do gateway de pagamento parados

1. O painel do operador mostra "fila de webhooks" (eventos recebidos e ainda não processados) e erros do gateway.
2. `select status, count(*) from evento_gateway group by 1;`. Eventos `RECEBIDO` crescendo = o job não está processando; veja o log
   por *"Falha ao processar o evento"* (uma falha não bloqueia os outros: cada evento é uma transação).
3. A reconciliação (job a cada poucos minutos) corrige o estado perguntando ao Asaas, mesmo sem webhook; na tela Assinatura, **Já paguei,
   atualizar** faz isso para um escritório na hora.
4. 401 em massa = token trocado só de um lado (`temandei.billing.asaas.webhook-token` x `authToken` do webhook no Asaas). Ver
   `docs/runbooks/asaas.md`.

## Aplicação lenta ou com "connection is not available"

O pool do banco é de **20** conexões por instância (`TEMANDEI_DB_POOL_SIZE`), com espera máxima de 5 s. Sintoma: erros 500/503 com
`HikariPool ... Connection is not available` e latência alta no painel junto com a do cliente.

1. Quantas conexões o Postgres tem? `select state, count(*) from pg_stat_activity where datname = 'temandei' group by 1;`
2. Alguma transação longa? `select pid, now() - xact_start as dura, state, left(query, 80) from pg_stat_activity where xact_start is not null order by dura desc;`
3. A causa conhecida era a inspeção de arquivo dentro de transação (corrigida na semana 8); se voltar com arquivos grandes, é o primeiro
   lugar a olhar.
4. Antes de aumentar o pool, confira `max_connections` do Postgres (padrão 100): `pool × instâncias + 2 do papel do sistema` tem que
   caber com folga. Veja `load/README.md` para medir.

## Disco cheio (arquivos)

- Tamanho: `du -sh backend/data/files` (local). Por escritório: `select escritorio_id, pg_size_pretty(sum(tamanho)) from arquivo where status = 'CONCLUIDO' and apagado_em is null group by 1 order by sum(tamanho) desc;`
- A retenção apaga sozinha os arquivos (a partir de `apagar_em`) e avisa os administradores 7 dias antes; o protocolo permanece.
- Envios abandonados (iniciados e nunca concluídos) são limpos pelo mesmo job.
- Plano e cota (ADR 0039): o armazenamento é um limite "mole". O cliente final nunca é barrado; os administradores recebem aviso a 80% e a 100%, e passando de **150%** do plano o escritório não cria solicitações novas (erro `LIMITE_DE_ARMAZENAMENTO`) até liberar espaço (diminuir os dias de retenção em Configurações) ou trocar de plano. Use a consulta acima para achar quem está acima.

## Migração falhou na subida

O Flyway roda com o papel dono e aborta a subida se uma migração falhar. **Não edite uma migração já aplicada.** Em desenvolvimento:
`make reset-db`. Em um ambiente com dados: restaure o backup anterior à migração
(`docs/runbooks/backup-e-restauracao.md`), corrija a migração e suba de novo.

## Escritório pede para sair ou para apagar tudo

- Cancelar: Configurações, "Cancelar o escritório" (pede a senha). Dá 30 dias para exportar; depois, a exclusão total roda no job
  (`excluir_escritorio_definitivo`, que apaga também a trilha de eventos). Reativar dentro dos 30 dias desfaz tudo.
- Pedido de exclusão antecipada (LGPD): o administrador cancela; para antecipar o prazo, só o operador, com o banco, e com o pedido
  por escrito guardado.
- Pedido de um **cliente final** para apagar os dados dele: o controlador é o escritório; ele apaga o cliente (e as solicitações pela
  retenção). A plataforma não apaga por conta própria.

## Sem acesso ao 2FA / à conta

- **Esqueceu a senha:** "Esqueci a minha senha" na tela de entrar (link por e-mail, 1 hora, uso único; desconecta todos os aparelhos e
  também destrava uma conta bloqueada por tentativas erradas). O 2FA continua valendo depois da senha nova.
- **Perdeu o celular do 2FA:** entra com um dos **8 códigos de recuperação** (de uso único) que viu ao ativar. Sem os códigos, não há
  recuperação do 2FA por e-mail (de propósito: senão o e-mail desfaria o segundo fator). Com a identidade confirmada por outro canal, o
  operador desativa o 2FA (`update usuario set totp_confirmado = false, segredo_2fa = null where id = ...`). Registre o pedido e
  quem autorizou.
- **E-mail digitado errado no cadastro:** enquanto não for confirmado, o sistema não manda avisos nem resumos para ele (só o link de
  confirmação). Não há troca de e-mail pela tela ainda: corrigir exige o banco (`usuario.email`) e novo envio do link.

## Equipe: desativar usuário

O administrador usa **Equipe, Desativar**: as sessões caem na hora, a pessoa não entra (a mensagem diz que a conta foi desativada,
mas só depois de acertar a senha), deixa de receber avisos e libera a vaga do plano. Nada que ela fez é apagado. **Reativar**
confere a vaga do plano de novo. Não dá para desativar a si mesmo nem o último administrador ativo.

## Voltar para a versão anterior (rollback)

Ensaiado em 2026-11-06, nos dois sentidos: **30 s por troca de versão**, com uns **15 s de resposta 502** (o alarme do site só dispara depois de 3 minutos).
Cada troca faz antes um backup `pre-deploy` no S3. O servidor guarda a versão atual em `versao.txt` e a anterior em `anterior.txt` (ao lado do `deploy.sh`);
o `anterior.txt` só muda quando a versão **muda**, então repetir o Deploy do mesmo commit não o apaga.

**Antes de voltar, confira o banco** (o Flyway só anda para frente e **não desfaz** migrações): se a versão nova trouxe migração, o código antigo pode quebrar
contra o banco novo. Compare a última migração aplicada (`select max(version::int) from flyway_schema_history where success`, no `db`) com as do commit antigo
(`git ls-tree -r --name-only <commit> backend/src/main/resources/db/migration`). **Se a nova versão adicionou migrações, não volte só o código:** restaure o dump
de `postgres/pre-deploy/` (veja `backup-e-restauracao.md`).

**Voltar (rápido, ~30 s), do seu computador, pelo SSM:**
```powershell
aws sso login --profile temandei-prod
$p = '{"commands":["cd /opt/temandei/deploy && cat versao.txt anterior.txt && ./deploy.sh $(cat anterior.txt)"]}'
[IO.File]::WriteAllText("$env:TEMP\rollback.json", $p, (New-Object Text.UTF8Encoding($false)))
aws ssm send-command --profile temandei-prod --region sa-east-1 --document-name AWS-RunShellScript --targets "Key=tag:Name,Values=temandei-prod" --parameters "file://$($env:TEMP -replace '\\','/')/rollback.json" --query Command.CommandId --output text
```
O último comando devolve um id; o resultado sai com
`aws ssm get-command-invocation --profile temandei-prod --region sa-east-1 --command-id <id> --instance-id <id-da-maquina> --query StandardOutputContent --output text`
(o id da máquina é o `id_do_servidor` do `terraform output`). Termina em "Backend saudavel." Depois confira `https://temandei.com.br/healthz`.

**Alternativa (mais lenta, 3 a 5 min, sem terminal):** no GitHub, Actions, abra o último Deploy **bom** e use **Re-run all jobs**: ele refaz o deploy daquele commit
(com as Variables e Secrets de hoje).

Depois do rollback o servidor fica na versão antiga até o próximo Deploy, que o leva de volta para a `main`: **corrija a causa antes**. As imagens antigas ficam no
servidor; se o disco passar de 70%, `docker image prune -a --filter until=720h` limpa as de mais de 30 dias.

## Alarme: site fora do ar

O Route 53 consulta `http://temandei.com.br/healthz` a cada 30 s; o alarme dispara depois de ~3 minutos seguidos sem resposta (um Deploy derruba o
backend por menos que isso). Vem por e-mail ("temandei-site-fora-do-ar").

1. De fora: `curl -i https://temandei.com.br/healthz` (deve devolver `{"status":"UP"...}`). Se o HTTPS falha mas `http://` responde, o problema é o certificado.
2. Dentro da máquina (SSM; não há porta 22): `cd /opt/temandei/deploy && docker compose -f docker-compose.prod.yml ps -a` e
   `docker compose -f docker-compose.prod.yml logs --tail 60 api web`.
3. Causas comuns: Deploy em andamento (espere e confira o Actions); `api` reiniciando por falta de memória (`docker inspect` mostra `OOMKilled`; suba
   `TEMANDEI_API_MEMORY` ou a máquina); `web` caindo por certificado ou configuração (`make nginx-check` reproduz o erro de sintaxe); disco cheio
   (`df -h /`); máquina parada ou com falha de verificação (console do EC2).
4. Voltar à versão anterior: rode o Deploy de novo com o commit anterior (a etiqueta anterior está em `anterior.txt`, ao lado do `deploy.sh`).

## Alarme: bounce ou reclamação altos (SES)

Avisa a 4% de bounce e a 0,05% de reclamação, antes dos 5% e 0,1% em que a AWS coloca a conta em revisão (a 10% e 0,5% ela **pausa os envios**).
Com poucos envios por dia, um único bounce já passa do limite: olhe o log do backend por `Retorno de e-mail` antes de se preocupar.

1. Quem está devolvendo? No log, `Retorno de e-mail: BOUNCE_PERMANENT` e `COMPLAINT`; o contato fica marcado (e-mail inválido ou *recusou mensagens*) e
   a ficha do cliente mostra o aviso ao escritório.
2. Se vier de um escritório só (lista velha, e-mails digitados errado), pause as solicitações dele e fale com o administrador do escritório.
3. Console do SES, região São Paulo, *Reputation metrics*, mostra a evolução. Se a conta for pausada, responda ao caso da AWS explicando a causa e o que mudou.

## O que NÃO tem alarme (confira à mão)

Por decisão de 2026-11-06 (decidimos ver como se comporta antes de gastar com métricas customizadas), estes três **falham em silêncio**:

| O quê | Como conferir | Quando |
|---|---|---|
| Backup noturno | `aws s3 ls s3://temandei-backups-079131596920/postgres/diario/` (deve haver um dump por dia) ou, no servidor, `journalctl -u temandei-backup -n 30`; o backup de antes do deploy avisa no log do Deploy | toda semana |
| Disco da máquina | no servidor, `df -h /` e `docker system df`; aja a partir de 80% (aumentar o volume é possível sem desligar) | toda semana |
| Restauração do backup | no servidor, `cd /opt/temandei/deploy && ./restore-check.sh` (deve terminar em "Restauracao conferida") | todo mês e depois de mudar o banco |

Os scripts de backup continuam publicando as métricas `TeMandei/BackupConcluido` e `TeMandei/RestauracaoConferida` no CloudWatch; quando
decidirmos alarmar, é só criar os alarmes sobre elas.

## Olhar o banco de produção (pgAdmin ou psql)

O banco **não tem endereço público**: o security group só abre 80 e 443. O compose publica a 5432 **só no loopback da máquina**
(`127.0.0.1:5432`), e o acesso é por um túnel do SSM, sem SSH e sem abrir porta.

1. No seu computador (precisa do Session Manager plugin; deixe a janela aberta):
   ```powershell
   aws ssm start-session --profile temandei-prod --region sa-east-1 --target i-04c0b043ec129a0ef --document-name AWS-StartPortForwardingSession --parameters "portNumber=5432,localPortNumber=15432"
   ```
2. No pgAdmin: host `localhost`, porta `15432`, banco `temandei`, **sem** a aba SSH Tunnel. Usuário `temandei_app` (o RLS vale: sem contexto de
   escritório as tabelas aparecem vazias, o que é o isolamento funcionando) ou `temandei_system` (vê todos os escritórios). As senhas são as
   `TEMANDEI_DB_*_PASSWORD` dos Secrets do GitHub. Evite o `postgres`, que ignora o RLS.
3. **Não altere dados à mão** sem antes `cd /opt/temandei/deploy && ./backup.sh diario`.
4. Sem pgAdmin, só o console: `docker compose -f docker-compose.prod.yml exec db psql -U postgres -d temandei` (dentro de uma sessão do SSM).

## Rotação de segredos

Veja a tabela do plano de incidente (`resposta-a-incidente.md`): cada segredo e o que quebra ao trocá-lo. Troca de rotina: a cada 6
meses ou quando alguém que conhecia o segredo sai.
