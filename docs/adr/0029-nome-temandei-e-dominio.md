# 0029. O produto se chama TeMandei (temandei.com.br)

Status: aceita

O nome provisório "Coleta" deu lugar a **TeMandei**, com o domínio **temandei.com.br** já registrado (22/10/2026). Como nada estava no
ar e só o autor usou o sistema, para testar, a troca foi **completa**, dos textos aos identificadores internos, sem migração de dados.

## O que mudou

- **Tudo o que a pessoa vê:** landing, painel, página do cliente, títulos das abas, `manifest.webmanifest`, textos legais e todos os
  e-mails (assuntos e corpos em `messages.properties`, o remetente "Escritório X (TeMandei)" e o aviso ao operador).
  Gramática: "o TeMandei", como "o WhatsApp" ("no TeMandei", "do TeMandei").
- **Emissor do TOTP:** "TeMandei".
- **Domínios de desenvolvimento:** `*.coleta.local` virou `*.temandei.local` (remetente padrão, `mail.host`, operador local e a conta de
  demonstração `demo@temandei.local`).
- **Código:** o pacote Java é `br.com.temandei` (classe `TeMandeiApplication`, `artifactId` `temandei-backend`).
- **Configuração:** as chaves `coleta.*` viraram `temandei.*` (e as variáveis `COLETA_*`, `TEMANDEI_*`); o nome da aplicação do Spring e o
  projeto do Docker Compose são `temandei`.
- **Banco:** o banco é `temandei` e os papéis são `temandei_owner`, `temandei_app` e `temandei_system` (as migrações foram editadas no
  lugar, porque não havia banco em uso para preservar; um banco criado antes da troca precisa ser refeito com `make reset-db`).
- **Navegador:** as chaves de `localStorage` são `temandei-tema` e `temandei.modelo.rascunho` (quem testou antes perde o tema escolhido e
  o rascunho uma vez).
- **Landing:** `canonical`, `og:url`, `og:site_name` e `og:locale` apontando para `https://temandei.com.br/`; o link do mock mostra
  `temandei.com.br/r/…`.

A palavra comum "coleta" (de "coleta de documentos") continua onde faz sentido na frase; o que mudou é o nome do produto.

## Depois da troca, no seu computador

1. `make reset-db` (apaga o volume antigo do banco) e `make up` (cria o novo, com os papéis `temandei_*`).
2. `make backend`: o Flyway recria todo o esquema.
3. `make demo` cria a conta `demo@temandei.local`.
4. Se o Docker ainda listar o volume `coleta_pgdata`, remova com `docker volume rm coleta_pgdata`.

## Para a Fase B (nuvem)

- Endereço público: o `temandei.public.office-url` (e a URL dos links enviados aos clientes) vira `https://temandei.com.br` em produção. A
  landing e o painel já assumem a mesma origem (`/entrar` relativo).
- E-mail: identidade do SES no domínio `temandei.com.br` (SPF, DKIM e DMARC), remetente padrão `nao-responda@temandei.com.br`; o operador
  recebe em `operador@temandei.com.br` (ou outra caixa). O `temandei.mail.from` hoje é `TeMandei <nao-responda@temandei.local>`.
- O `og:image` da landing ainda não existe (a imagem de compartilhamento precisa ser criada); o domínio, agora, já se sabe.
- Subdomínios, **decidido em 2026-11-04: tudo em `temandei.com.br`** (landing, painel e página do cliente na mesma origem, como hoje; sem
  `app.`). O Nginx, o certificado (`temandei.com.br` e `www.`), os registros A do Terraform e a URL do webhook de e-mail já assumem isso.
  Separar o painel em `app.` exigiria mudar o DNS, o Nginx e o certificado, e tornar absolutos os links `/entrar` da landing.
