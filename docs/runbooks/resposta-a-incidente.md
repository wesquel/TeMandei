# Plano de resposta a incidente de segurança: as primeiras 24 horas

Vale para qualquer suspeita de acesso indevido a dados: link de cliente vazado, conta de escritório invadida, arquivo de um
escritório visto por outro, segredo exposto no git, backup perdido. Foi escrito na Fase A (sem produção); os pontos entre
colchetes dependem de decisões que ainda não existem (contatos, advogado) e **precisam ser preenchidos antes do primeiro piloto**.

Papéis (LGPD): o **escritório de contabilidade é o controlador** dos dados dos clientes dele; a **plataforma é operadora**. Quem
avisa a ANPD e os titulares é o controlador, mas a operadora tem que avisar o controlador **sem demora** e entregar os fatos (DPA,
`/legal/dpa`).

| Função | Quem | Contato |
|---|---|---|
| Responsável pelo incidente (decide e comunica) | [nome] | [telefone] |
| Apoio técnico | [nome] | [telefone] |
| Advogado de proteção de dados | [nome] | [telefone] |
| Encarregado (DPO) | [nome] | [e-mail] |

## Gravidade (decide o ritmo)

| Nível | Exemplo | Prazo para agir |
|---|---|---|
| **Crítico** | dados de um escritório visíveis a outro; banco ou backup exposto; segredo de produção vazado | imediato; todos param o resto |
| **Alto** | uma conta de escritório invadida; link de cliente vazado com documentos enviados | em até 1 hora |
| **Médio** | tentativa de força bruta, scanner, arquivo suspeito recusado pela inspeção | no mesmo dia |

## Hora 0 a 1: conter

1. **Anote a hora em que soube** e quem avisou. Abra um documento de linha do tempo (nada de apagar nem "arrumar" antes de copiar).
2. **Conter conforme o caso:**
   - *Link de cliente vazado:* no painel, abra a solicitação e use **Revogar link** (ou **Renovar**, que gera um novo). Vale na hora.
     Para **todos** os links de uma vez, troque `temandei.requests.link-secret` e reinicie: todos os links viram 404 e cada
     solicitação precisa de um link novo (Renovar).
   - *Conta de usuário invadida:* o administrador abre **Equipe** e usa **Desativar** no usuário: as sessões dele caem na hora, ele
     não entra mais e deixa de receber avisos. Depois de falar com a pessoa por outro canal, **Reativar** e peça que ela use
     **Esqueci a minha senha** (o link vale 1 hora, desconecta todos os aparelhos e avisa por e-mail). A própria pessoa também
     pode, em **Segurança**, ver os aparelhos conectados, encerrar os que não reconhece e trocar a senha. Sem acesso ao painel
     (administrador invadido), o operador faz o mesmo no banco:
     `delete from spring_session where principal_name = '<id do usuário>';` e
     `update usuario set desativado_em = now() where id = '<id do usuário>';` (o id sai de `select id from usuario where
     email = '...'`; a sessão guarda o id, não o e-mail).
   - *Todas as sessões:* `delete from spring_session` (todo mundo precisa entrar de novo).
   - *URLs assinadas de arquivo:* duram 2 e 10 minutos; para derrubá-las já, troque `temandei.storage.signing-key` e reinicie.
   - *Segredo exposto:* troque na hora o segredo (tabela abaixo), depois descubra como vazou.
   - *Sem saber o que está acontecendo:* pare o backend. Indisponível é melhor do que vazando; o cliente final pode esperar uma hora.
3. **Preserve as provas antes de mexer em mais nada:** `make backup` (cópia do banco e dos arquivos), copie os logs do backend, anote
   versão em execução (`git log -1`). A trilha `evento` é só de inserção (nem a aplicação apaga), então ela é a linha do tempo confiável.

| Segredo | Onde vive | O que acontece ao trocar |
|---|---|---|
| `temandei.requests.link-secret` | ambiente | todos os links de clientes deixam de valer (renovar um a um) |
| `temandei.storage.signing-key` | ambiente | só as URLs de arquivo em curso morrem (minutos) |
| `temandei.identity.totp-encryption-key` | ambiente | **não troque sem recriptografar**: todos os 2FA configurados deixam de funcionar |
| `temandei.billing.asaas.webhook-token` | ambiente + webhook do Asaas | trocar nos dois lados ao mesmo tempo, ou os webhooks voltam 401 |
| `temandei.billing.asaas.api-key` | ambiente (`application-secrets-asaas.yml` no local) | gerar outra no Asaas, trocar na aplicação e revogar a antiga; vazou = revogar na hora |
| `temandei.mail.webhook-secret` | ambiente + provedor de e-mail | idem |
| `temandei.operator.token` | ambiente | o painel do operador passa a pedir o novo token |
| Senha do SMTP | ambiente (`application-secrets.yml` no local) | trocar no provedor e na aplicação |
| Senhas dos papéis do banco | ambiente + `ALTER ROLE` | reiniciar a aplicação depois |

## Hora 1 a 4: entender o tamanho

Perguntas, nesta ordem, e onde achar a resposta:

1. **Quais escritórios e quais clientes foram afetados?** `select distinct escritorio_id from evento where ...` pelo período, e o
   painel do operador (`/operador`) para ver o que mudou de comportamento (erros, funil).
2. **Quem acessou o quê?** Eventos `ARQUIVO_BAIXADO` e `ARQUIVO_VISUALIZADO` registram usuário e IP; `SOLICITACAO_VISUALIZADA`,
   `LINK_RENOVADO` e `LINK_REVOGADO` contam o resto. Entradas de cliente final aparecem como ator `CLIENTE`, com IP.
3. **Houve acesso entre escritórios?** Rode `mvn -f backend/pom.xml test -Dtest='CrossAccess*IntegrationTest'` no código da versão que estava em produção (tag): se passa,
   a barreira (código + RLS) estava intacta nessa versão; para ver se o dado já vazou, só a trilha `evento` e os logs respondem. Se falha, é nível **Crítico**.
4. **Que dados foram expostos?** Nome, e-mail e telefone de clientes finais, documentos enviados (extratos, informes, CPF), respostas.
   Não há senhas em texto (hash Argon2) nem segredos de 2FA em texto (AES-GCM).
5. **O ataque ainda está acontecendo?** Veja os logs dos últimos minutos e as sessões ativas.

## Hora 4 a 24: comunicar e corrigir

1. **Avise o escritório afetado (controlador) por e-mail e telefone, sem demora**, dizendo o que se sabe e o que não se sabe. Modelo:

   > Assunto: Aviso de segurança sobre a sua conta no TeMandei
   > Em [data e hora] identificamos [o que aconteceu, em uma frase]. Isso pode ter exposto [tipos de dado] de [quantos] clientes seus.
   > Já fizemos [contenção]. Ainda estamos apurando [o que falta]. Recomendamos que você [ação: trocar a senha, avisar os clientes
   > afetados]. Vamos atualizar você até [hora]. Contato direto: [nome, telefone].

2. **Comunicação à ANPD e aos titulares:** a lei (LGPD, art. 48) manda comunicar incidente que possa causar risco ou dano relevante; o
   regulamento da ANPD (Resolução CD/ANPD nº 15/2024) fala em **3 dias úteis** a partir do conhecimento. **Confirme o prazo e o
   texto com o advogado**; o controlador (o escritório) é quem comunica, e a plataforma entrega os fatos.
3. **Corrija a causa** em uma branch, com um teste que reproduz o problema (como o `LogHygieneIntegrationTest` e o
   `CrossAccessSuite` fizeram com falhas reais). Só depois, nova versão.
4. **Se o dado exposto exigir ação do titular** (por exemplo, documento com CPF), oriente o escritório sobre o que dizer ao cliente.

## Depois das 24 horas

- Relatório em até 5 dias úteis: linha do tempo, causa, alcance, o que foi feito, o que muda (teste novo, alarme novo, regra nova).
- Atualize este plano e os runbooks com o que o incidente ensinou.
- Se a causa foi dependência, rode `make scan`; se foi segredo, `make secrets` e troque tudo o que passou pelo mesmo lugar.

## Ensaio

Antes do primeiro piloto e a cada 6 meses: simule o cenário "link de cliente vazado" (dura 30 minutos) e o "segredo no git"
(troca de `link-secret` e `signing-key` em staging), anotando quanto tempo cada passo levou. O ensaio completo de 24 horas entra no
checklist da Fase B.
