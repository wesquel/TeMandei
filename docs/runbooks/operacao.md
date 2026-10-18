# Runbooks de operação

Situações comuns, o sintoma, como confirmar e o que fazer. Os comandos de banco rodam como dono ou administrador do Postgres
(`docker compose exec postgres psql -U postgres -d coleta`); o painel do operador (`/operador`, com o token) mostra os números sem
expor conteúdo de cliente.

## Lembretes não saem

1. O agendador está ligado? `coleta.scheduler.enabled` (padrão `true`). No log de subida, o aviso *"coleta.system-db.url nao esta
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
  (`coleta.mail.redirect-to`), por segurança.
- Bounce permanente ou reclamação de spam chega por `POST /api/webhooks/email` e marca o contato (e-mail inválido ou recusou
  mensagens); o escritório vê o aviso na ficha do cliente. Reativar é corrigir o e-mail do contato.
- Se cada e-mail levar ~20 s, é a consulta de DNS reverso do Jakarta Mail (veja o ADR 0024 e `mail.host`).
- O log guarda só a **classe** do erro de envio (a mensagem do SMTP traz o endereço do destinatário).

## Webhooks do gateway de pagamento parados

1. O painel do operador mostra "fila de webhooks" (eventos recebidos e ainda não processados) e erros do gateway.
2. `select status, count(*) from evento_gateway group by 1;`. Eventos `RECEBIDO` crescendo = o job não está processando; veja o log
   por *"Falha ao processar o evento"* (uma falha não bloqueia os outros: cada evento é uma transação).
3. A reconciliação (job a cada poucos minutos) corrige o estado perguntando ao gateway, mesmo sem webhook. No simulador:
   **Reconciliar agora**.
4. Assinatura inválida (401) em massa = segredo trocado só de um lado (`coleta.billing.webhook-secret`).

## Aplicação lenta ou com "connection is not available"

O pool do banco é de **20** conexões por instância (`COLETA_DB_POOL_SIZE`), com espera máxima de 5 s. Sintoma: erros 500/503 com
`HikariPool ... Connection is not available` e latência alta no painel junto com a do cliente.

1. Quantas conexões o Postgres tem? `select state, count(*) from pg_stat_activity where datname = 'coleta' group by 1;`
2. Alguma transação longa? `select pid, now() - xact_start as dura, state, left(query, 80) from pg_stat_activity where xact_start is not null order by dura desc;`
3. A causa conhecida era a inspeção de arquivo dentro de transação (corrigida na semana 8); se voltar com arquivos grandes, é o primeiro
   lugar a olhar.
4. Antes de aumentar o pool, confira `max_connections` do Postgres (padrão 100): `pool × instâncias + 2 do papel do sistema` tem que
   caber com folga. Veja `load/README.md` para medir.

## Disco cheio (arquivos)

- Tamanho: `du -sh backend/data/files` (local). Por escritório: `select escritorio_id, pg_size_pretty(sum(tamanho)) from arquivo where status = 'CONCLUIDO' and apagado_em is null group by 1 order by sum(tamanho) desc;`
- A retenção apaga sozinha os arquivos (a partir de `apagar_em`) e avisa os administradores 7 dias antes; o protocolo permanece.
- Envios abandonados (iniciados e nunca concluídos) são limpos pelo mesmo job.
- Plano e cota: o escritório é barrado ao passar de 110% do armazenamento do plano (só barra arquivos novos).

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

Quem perdeu o celular entra com um dos **8 códigos de recuperação** (de uso único) que viu ao ativar o 2FA. Sem os códigos, ainda não há
recuperação de senha nem de 2FA por e-mail (pendência): com a identidade confirmada por outro canal, o operador desativa o 2FA
(`update usuario set totp_confirmado = false, segredo_2fa = null where id = ...`) e, se preciso, define uma senha nova. Registre o
pedido e quem autorizou.

## Rotação de segredos

Veja a tabela do plano de incidente (`resposta-a-incidente.md`): cada segredo e o que quebra ao trocá-lo. Troca de rotina: a cada 6
meses ou quando alguém que conhecia o segredo sai.
