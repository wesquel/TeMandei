.PHONY: help up down logs reset-db build test front-install front-build check secrets scan hooks

help:
	@echo "make up        sobe Postgres, Mailpit e o gateway Nginx (requer Docker em execucao)"
	@echo "make down      derruba os conteineres (mantem os dados)"
	@echo "make reset-db  derruba e APAGA o volume do banco local"
	@echo "make build     compila o backend"
	@echo "make test      roda os testes do backend"
	@echo "make check     build + testes + regras de arquitetura (use antes de cada commit)"
	@echo "make secrets   procura segredos no repositorio (requer gitleaks instalado)"
	@echo "make scan      varre dependencias com Trivy via Docker (requer Docker em execucao)"
	@echo "make hooks     ativa o hook de pre-commit do repositorio"

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

reset-db:
	docker compose down -v

build:
	mvn -f backend/pom.xml -B -ntp -DskipTests compile

test:
	mvn -f backend/pom.xml -B -ntp test

front-install:
	npm --prefix frontend install

# Build de producao: falha se a client-page passar do orcamento de tamanho (angular.json).
front-build:
	cd frontend && npx ng build client-page && npx ng build office-app

check:
	mvn -f backend/pom.xml -B -ntp verify
	$(MAKE) front-build

secrets:
	gitleaks detect --source . --no-banner

scan:
	docker run --rm -v "$(CURDIR):/src" aquasec/trivy:latest fs --scanners vuln,secret --severity HIGH,CRITICAL /src/backend

hooks:
	git config core.hooksPath .githooks
