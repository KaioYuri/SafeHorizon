.DEFAULT_GOAL := help
COMPOSE := docker compose
RUN := $(COMPOSE) run --rm --entrypoint safehorizon warehouse-migrate

.PHONY: help up down logs backfill update model test lint dashboard

help: ## Lista os comandos
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

up: ## Sobe Postgres, Airflow e dashboard
	@test -f .env || (cp .env.example .env && echo "Criado .env a partir de .env.example; revise as senhas.")
	$(COMPOSE) up -d --build

down: ## Para tudo (os dados ficam nos volumes)
	$(COMPOSE) down

logs: ## Acompanha os logs
	$(COMPOSE) logs -f --tail=100

backfill: ## Carga histórica completa (1974 até hoje), fora do Airflow
	$(RUN) backfill

update: ## Sync incremental + refresh + qualidade
	$(RUN) update

model: ## Declustering e treino dos modelos
	$(RUN) decluster
	$(RUN) train

test: ## Testes Python (integração precisa de SAFEHORIZON_TEST_DATABASE_URL)
	pytest -q

lint: ## Lint do Python e do dashboard
	ruff check src tests airflow
	cd dashboard && npm run lint && npm run typecheck

dashboard: ## Dashboard em modo de desenvolvimento
	cd dashboard && npm run dev
