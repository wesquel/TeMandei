.PHONY: prod-secrets prod-check nginx-check asaas-smoke asaas-webhook help load load-reminders onboarding-preview lembrete-agora backend-dia-util backup backup-agendar backup-desagendar backup-teste restore-check restore-office-teste up down logs reset-db backend fronts fronts-stop fronts-status front build test front-install front-build front-test front-client landing leads check e2e measure demo secrets scan hooks

help:
	@echo "make up        sobe Postgres, Mailpit e o gateway Nginx (requer Docker em execucao)"
	@echo "make down      derruba os conteineres (mantem os dados)"
	@echo "make reset-db  derruba e APAGA o volume do banco local"
	@echo "make backend    sobe o backend com o perfil local (http://localhost:8080)"
	@echo "make fronts    DERRUBA e sobe os 3 fronts nas portas exatas: painel 4200, cliente 4201 e landing 4300 (em segundo plano)"
	@echo "make fronts-stop    derruba os 3 fronts"
	@echo "make fronts-status  mostra quais fronts estao no ar"
	@echo "make front      sobe so o painel em primeiro plano (http://localhost:4200)"
	@echo "make prod-secrets   gera os segredos de producao (para colar nos Secrets do GitHub)"
	@echo "make prod-check     confere o perfil prod no seu computador (precisa de make up e do JAR)"
	@echo "make nginx-check    confere a configuracao do Nginx de producao com nginx -t (precisa do Docker)"
	@echo "make asaas-smoke    confere a chave do sandbox do Asaas (cria e apaga uma assinatura de teste)"
	@echo "make asaas-webhook  cadastra/lista o webhook do Asaas (ARGS=...)"
	@echo "make build     compila o backend"
	@echo "make test      roda os testes do backend"
	@echo "make check     build + testes do backend + testes de componente do painel + regras de arquitetura (use antes de cada commit)"
	@echo "make front-test    so os testes de componente do painel (Vitest, sem navegador)"
	@echo "make front-client  sobe a pagina do cliente final (http://localhost:4201/r/<token>)"
	@echo "make e2e       fluxos completos no navegador (requer make up, make backend e make fronts)"
	@echo "make landing   monta e serve a landing page (http://localhost:4300); o formulario grava na lista de espera"
	@echo "make leads     lista quem entrou na lista de espera da landing"
	@echo "make demo      cria um escritorio de demonstracao com clientes e pedidos em varios estados (demo@temandei.local)"
	@echo "make measure   mede a pagina do cliente final com rede e CPU reduzidas (requer make up e backend)"
	@echo "make load      carga com k6: clientes enviando arquivos ao mesmo tempo (backend com TEMANDEI_RATE_LIMIT_ENABLED=false; veja load/README.md)"
	@echo "make load-reminders  carga do job de lembretes (380 lembretes vencendo juntos)"
	@echo "make onboarding-preview EMAIL=x DIA=7   ve o e-mail de onboarding do dia 0, 1, 3, 7 ou 12 no Mailpit"
	@echo "make lembrete-agora SOLICITACAO=\"Padaria\"   antecipa o proximo lembrete automatico da solicitacao e ele chega no Mailpit (em fim de semana, suba antes com make backend-dia-util e acrescente FORCAR=1)"
	@echo "make backend-dia-util   sobe o backend com o relogio adiantado para o proximo dia util as 10h (so dev): o e-mail do link e os lembretes saem mesmo no fim de semana"
	@echo "make backup    copia o banco e os arquivos para backups/<data-hora>"
	@echo "make backup-agendar   agenda o backup diario (02:00, com rotacao 7 diarios + 4 semanais); HORA=03:30 muda a hora, COPIA=D:/pasta tambem copia para fora da maquina"
	@echo "make backup-desagendar   tira o agendamento do backup diario"
	@echo "make backup-teste      ensaia a rotacao dos backups (nao precisa de Docker)"
	@echo "make restore-office-teste   ensaio da volta de UM escritorio (exclui e restaura o de mais dados da base local)"
	@echo "make restore-check   restaura o ultimo backup numa base de teste e confere (nao toca na base de verdade)"
	@echo "make secrets   procura segredos no historico e nos arquivos (gitleaks via Docker)"
	@echo "make scan      varre dependencias (Maven e npm) com Trivy via Docker; falha se houver HIGH/CRITICAL"
	@echo "make hooks     ativa o hook de pre-commit do repositorio"

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

reset-db:
	docker compose down -v

# Libera a porta 8080 (derruba um backend velho que tenha ficado no ar) e sobe o backend de novo, sempre.
backend:
	node tools/free-port.mjs 8080
	mvn -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=local

# Derruba e sobe painel (4200), cliente (4201) e landing (4300) em segundo plano. Logs em .run/fronts/.
fronts:
	node tools/fronts.mjs restart

fronts-stop:
	node tools/fronts.mjs stop

fronts-status:
	node tools/fronts.mjs status

front:
	cd frontend && npx ng serve office-app

front-client:
	cd frontend && npx ng serve client-page

demo:
	node e2e/seed-demo.mjs

landing:
	node landing/build.mjs
	node landing/serve.mjs

leads:
	docker compose exec -T postgres psql -U postgres -d temandei -c "select criado_em::date as dia, nome, email, whatsapp, tamanho_equipe as equipe, faixa_clientes as clientes, como_cobra, ferramenta, origem from lista_espera order by criado_em desc"

# Carga (semana 8). O backend precisa estar de pe com TEMANDEI_RATE_LIMIT_ENABLED=false (todos os clientes simulados saem do mesmo IP).
# Perfil padrao: 8 clientes enviando ao mesmo tempo e 2 usuarios no painel; use VUS=25 para estresse.
load:
	docker run --rm -i -v "$(CURDIR)/load:/load" -e BASE_URL=$${BASE_URL:-http://host.docker.internal:8080} -e VUS=$${VUS:-8} -e CLIENTS=$${CLIENTS:-120} grafana/k6 run /load/uploads.js

load-reminders:
	mvn -f backend/pom.xml -B -ntp test -Dtest=ReminderLoadTest -Dtemandei.load.reminders=380

onboarding-preview:
	node tools/onboarding-preview.mjs $(EMAIL) $(DIA)

backend-dia-util:
	node tools/free-port.mjs 8080
	TEMANDEI_DEV_CLOCK_OFFSET=$$(node tools/relogio-dia-util.mjs) mvn -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=local

lembrete-agora:
	node tools/lembrete-agora.mjs "$(SOLICITACAO)" $(if $(FORCAR),--mesmo-assim)

backup:
	node tools/db-backup.mjs backup

backup-agendar:
	node tools/db-backup.mjs agendar --hora $(or $(HORA),02:00) $(if $(COPIA),--copiar-para "$(COPIA)")

backup-desagendar:
	node tools/db-backup.mjs agendar --remover

backup-teste:
	node tools/check-rotation.mjs

# Producao: gera os segredos aleatorios em .run/prod-secrets.env (fora do git; guarde num gerenciador de senhas) e confere o perfil "prod" no seu
# computador (precisa de make up e do JAR). Detalhes: docs/runbooks/producao.md
prod-secrets:
	node tools/gen-prod-secrets.mjs $(ARGS)

prod-check:
	bash deploy/check-prod-profile.sh

nginx-check:
	bash deploy/check-nginx.sh

# Asaas SANDBOX com a chave de verdade (backend/application-secrets-asaas.yml): cria e apaga uma assinatura de teste. Opcoes: ARGS=--receber ou ARGS=--manter
asaas-smoke:
	node tools/asaas-smoke.mjs $(ARGS)

# Cadastra o webhook no Asaas: make asaas-webhook ARGS="criar https://SEU-ENDERECO/api/webhooks/gateway" (ou ARGS=listar)
asaas-webhook:
	node tools/asaas-webhook.mjs $(ARGS)

restore-check:
	node tools/db-backup.mjs verify

restore-office-teste:
	node tools/check-restore-office.mjs

measure:
	cd frontend && npx ng build client-page
	cd e2e && node measure-client-page.mjs

build:
	mvn -f backend/pom.xml -B -ntp -DskipTests compile

test:
	mvn -f backend/pom.xml -B -ntp test

front-install:
	npm --prefix frontend install

# Testes de componente do painel (Vitest + jsdom): combobox, chips, cartao de configuracao, lembretes, linha de item...
front-test:
	cd frontend && npx ng test office-app --watch=false

# Build de producao: falha se a client-page passar do orcamento de tamanho (angular.json).
front-build:
	cd frontend && npm run i18n:check && npx ng build client-page && npx ng build office-app

check:
	mvn -f backend/pom.xml -B -ntp verify
	$(MAKE) front-test
	$(MAKE) front-build

e2e:
	cd e2e && npm install --no-audit --no-fund && npx playwright install chromium && node flow.mjs && node flow-office.mjs && node flow-clients.mjs && node flow-tour.mjs && node flow-templates.mjs && node flow-requests.mjs && node flow-closing.mjs && node flow-reminders.mjs && node flow-lifecycle.mjs && node flow-billing.mjs && node flow-landing.mjs && node flow-journey.mjs && node flow-account.mjs && node flow-mobile.mjs && node flow-a11y.mjs

secrets:
	docker run --rm -v "$(CURDIR):/repo" zricethezav/gitleaks:latest detect --source /repo --no-banner --redact

scan:
	# Usa o ~/.m2 (evita 429 do Maven Central) e um volume para o banco de vulnerabilidades (~130 MB, baixado uma vez).
	docker run --rm -v "$(CURDIR):/src" -v "$(HOME)/.m2:/root/.m2" -v trivy-cache:/root/.cache/trivy aquasec/trivy:latest fs --quiet --timeout 20m --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --skip-dirs /src/frontend/node_modules --skip-dirs /src/e2e/node_modules --skip-dirs /src/backend/target --skip-dirs /src/frontend/dist /src

hooks:
	git config core.hooksPath .githooks
