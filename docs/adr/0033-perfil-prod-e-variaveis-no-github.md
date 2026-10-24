# 0033. Perfil de produção e variáveis vindas do GitHub

Status: aceita (a parte da AWS, ainda não feita, está em `docs/runbooks/producao.md`, seção 5)

## Decisão

- **Perfil `prod` do Spring** (`application-prod.yml`) sem nenhum valor: só referências `${TEMANDEI_...}`. Variável obrigatória que falta
  **impede a aplicação de subir** (melhor que subir com um valor de desenvolvimento). Ligado também: cookie de sessão `Secure`, confiança nos
  cabeçalhos `X-Forwarded-*` (o backend só é alcançável pelo Nginx), limite de requisições pelo IP real, `actuator` só com `health`,
  desligamento gracioso, cadastro **fechado** por padrão e a chave do Asaas de produção como padrão (a subida recusa chave e endereço de
  ambientes diferentes).
- **A fonte única das variáveis é o ambiente `production` do GitHub**: Secrets para o que é segredo, Variables para configuração. O workflow
  `Deploy` as lista uma a uma, `deploy/render-env.sh` as confere e monta o `.env` (valores entre aspas simples, porque a chave do Asaas começa com
  `$` e o Compose interpretaria), e **falha antes de tocar no servidor** se algo faltar ou tiver cara errada. Os códigos de fundador são uma
  *Variable*, não um Secret, de propósito: dá para ver e editar a lista de convites emitidos.
- **O `.env` não viaja em comando.** Vai para um parâmetro `SecureString` do SSM Parameter Store e o servidor o lê de lá, para não ficar no
  histórico de comandos do SSM nem no log do workflow. O compose e os scripts (sem segredo) vão no próprio comando.
- **Imagens:** o JAR e o site são construídos no runner (rápido, nativo) e os Dockerfiles só copiam os arquivos para imagens **ARM64** (a
  família `t4g` da AWS custa menos). Backend (`temandei-api`) e site (`temandei-web`: Nginx com a landing, o painel e a página do cliente)
  vão para o GitHub Container Registry, privadas. O servidor faz login com um token só de leitura de pacotes.
- **Nginx, uma origem só** (`https://<domínio>`): `/` landing, `/api/` backend, `/r/` página do cliente, o resto o painel, como o gateway de
  desenvolvimento. HTTPS pelo certbot (Let's Encrypt) em contêiner, com renovação a cada 12 horas e recarga do Nginx a cada 6; a primeira emissão é
  `deploy/init-tls.sh` (certificado temporário, sobe o Nginx, pede o definitivo). O endereço do backend fica numa variável do Nginx com o
  resolvedor do Docker, para ele reencontrar o backend quando reinicia.
- **O deploy é sempre manual** (`workflow_dispatch`, só na `main`) e, enquanto `DEPLOY_ENABLED` não for `true`, só publica as imagens.
  Recomendado: aprovação obrigatória no ambiente `production`.
- **CI** (`ci.yml`) em todo push e pull request: `mvn verify` (Postgres em contêiner) e o front (textos, testes de componente, builds).

## Consequências
- Sem o servidor na AWS (papel OIDC, parâmetro, máquina com a etiqueta e o agente do SSM), o `Deploy` só publica imagens. Esse trabalho é a
  próxima etapa e já está listado no runbook.
- Trocar uma variável é: editar no GitHub e rodar o Deploy (reinicia o backend). Mudar `TEMANDEI_LINK_SECRET` invalida os links já enviados e
  perder `TEMANDEI_TOTP_ENCRYPTION_KEY` desliga o 2FA de todos: por isso `make prod-secrets` não sobrescreve o arquivo gerado e o runbook manda guardá-lo.
- O servidor guarda os arquivos dos clientes num volume local (uma só instância); S3, mais de uma instância e banco gerenciado são da fase seguinte.
