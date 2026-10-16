# Coleta (nome provisório)

SaaS que pede, cobra e organiza os documentos que um escritório de contabilidade precisa receber dos clientes.
O cliente final recebe um link sem login; o sistema cobra sozinho só o que falta; o contador acompanha tudo num painel.

- Análise de oportunidade: `contexto/Analise_Coleta_de_Documentos_Contabilidade_v1.1.pdf`
- Plano de desenvolvimento: [PLANO_DESENVOLVIMENTO.md](PLANO_DESENVOLVIMENTO.md)
- Tarefas por semana: [TAREFAS_POR_SEMANA.md](TAREFAS_POR_SEMANA.md)
- Decisões de arquitetura: [docs/adr](docs/adr)
- Design system: [design system/readme.md](design%20system/readme.md)

**Regra do projeto:** a nuvem é a última etapa. A Fase A roda toda na máquina local, atrás de portas e adaptadores.

## Estrutura

```
backend/     Spring Boot 4.1 + Java 25, monolito modular (identity, clients, templates, requests,
             files, notifications, billing, platform) + shared
frontend/    Workspace Angular 22: office-app (painel do contador) e client-page (link do cliente final)
docker/      Inicialização do Postgres (papéis do RLS) e Nginx de desenvolvimento
docs/adr/    Decisões de arquitetura
```

## Pré-requisitos

JDK 25 (`JAVA_HOME`), Maven 3.9+, Node 24+, Docker Desktop (para Postgres, Mailpit e Nginx), `make`.

## Como rodar

```
cp .env.example .env     # opcional: os padrões já servem ao desenvolvimento local
make up                  # Postgres (5432), Mailpit (UI 8025, SMTP 1025) e gateway Nginx (8000)
make hooks               # ativa o pre-commit (usa gitleaks se instalado)
make check               # testes do backend (inclui ArchUnit) + build de producao dos dois fronts

# em terminais separados:
cd backend  && mvn spring-boot:run -Dspring-boot.run.profiles=local     # http://localhost:8080
cd frontend && npx ng serve office-app                                  # http://localhost:4200
cd frontend && npx ng serve client-page                                 # http://localhost:4201/r/
```

Tudo acessível na mesma origem por `http://localhost:8000` (`/` painel, `/r/` cliente final, `/api/` backend).

## Banco de dados e RLS (decisão 3)

`docker/postgres/init/01-roles.sh` cria três papéis: `coleta_owner` (migrações), `coleta_app` (requisições,
sem privilégio de dono, então o RLS vale) e `coleta_system` (jobs e painel do operador, ignora o RLS).
Senhas de desenvolvimento em `.env.example`. Para recriar o banco do zero: `make reset-db && make up`.

## Regras de arquitetura (ArchUnit)

Rodam em `make check`: `internal` privado por módulo, sem ciclos, `shared` independente dos módulos e repositórios
que exigem `EscritorioId` (ou `@SystemScope`). Cada regra tem um teste que prova que ela falha quando violada
(`backend/src/test/java/br/com/coleta/architecture`).

## Estado atual

Esqueleto da semana 0 e da semana 1 (tarefas 1.1 a 1.6, 1.11 parcial). Veja o que já foi feito e o que falta em
[TAREFAS_POR_SEMANA.md](TAREFAS_POR_SEMANA.md).
