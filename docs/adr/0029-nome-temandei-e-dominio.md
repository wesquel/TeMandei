# 0029. O produto se chama TeMandei (temandei.com.br)

Status: aceita

O nome provisório "Coleta" deu lugar a **TeMandei**, com o domínio **temandei.com.br** já registrado (22/10/2026).

## O que mudou (tudo o que a pessoa vê)

- Landing, painel do escritório, página do cliente, títulos das abas, `manifest.webmanifest`, textos legais e todos os e-mails
  (assuntos e corpos em `messages.properties`, o remetente "Escritório X (TeMandei)" e o aviso ao operador).
- O emissor do TOTP passou a ser "TeMandei": só aparece no aplicativo autenticador de quem ativar o 2FA **depois** da mudança; quem já
  ativou continua funcionando, porque o segredo é o que vale, não o rótulo.
- Domínios de desenvolvimento: `*.coleta.local` virou `*.temandei.local` (remetente padrão, `mail.host`, conta de demonstração
  `demo@temandei.local` e o operador local). A conta `demo@coleta.local` que já existir no seu banco de testes fica parada; `make demo`
  cria a nova.
- A landing ganhou `canonical`, `og:url`, `og:site_name` e `og:locale` apontando para `https://temandei.com.br/`.
- Gramática: "o TeMandei", como "o WhatsApp" ("no TeMandei", "do TeMandei").

## O que ficou com o nome antigo, de propósito

Identificadores internos que ninguém vê, e que mudar custaria caro sem ganho: o pacote Java `br.com.coleta`, a classe `ColetaApplication`,
o `artifactId` `coleta-backend`, o banco `coleta` e os papéis `coleta_owner`, `coleta_app` e `coleta_system` (renomear exige mexer em volumes
já criados e em backups), o nome do projeto do Docker Compose, as chaves `coleta.*` da configuração, as variáveis `COLETA_*` e as chaves
de `localStorage` (`coleta-tema`, `coleta.modelo.rascunho`: trocá-las faria cada pessoa perder o tema e o rascunho uma vez). Se um dia
valer a pena, é uma tarefa própria, com migração e janela de manutenção.

## Para a Fase B (nuvem)

- Endereço público: o `coleta.public.office-url` (e a URL dos links enviados aos clientes) vira `https://temandei.com.br` em produção. A
  landing e o painel já assumem a mesma origem (`/entrar` relativo).
- E-mail: identidade do SES no domínio `temandei.com.br` (SPF, DKIM e DMARC), remetente padrão `nao-responda@temandei.com.br`; o operador
  recebe em `operador@temandei.com.br` (ou outra caixa). O `coleta.mail.from` hoje é `TeMandei <nao-responda@temandei.local>`.
- O `og:image` da landing ainda não existe (a imagem de compartilhamento precisa ser criada); o domínio, agora, já se sabe.
- Sugestão de subdomínios, a decidir na B1: `temandei.com.br` (landing e painel, como hoje) ou `app.temandei.com.br` para o painel; se
  separar, os links `/entrar` da landing passam a ser absolutos.
