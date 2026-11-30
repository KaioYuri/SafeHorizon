-- Camadas do warehouse:
--   raw   : dados como chegam da USGS, sem tipagem, para auditoria e reprocessamento
--   core  : modelo limpo e tipado, fonte única de verdade
--   mart  : funções e views servidas ao dashboard
--   ml    : execuções de treino, métricas de backtest e previsões
--   ops   : execuções do pipeline, watermark de ingestão e qualidade de dados

CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS mart;
CREATE SCHEMA IF NOT EXISTS ml;
CREATE SCHEMA IF NOT EXISTS ops;

-- Papel somente leitura usado pelo dashboard. O usuário de login é criado fora
-- das migrações (docker/postgres/init.sql ou console do provedor) e recebe este papel.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'safehorizon_reader') THEN
        CREATE ROLE safehorizon_reader NOLOGIN;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA core, mart, ml, ops TO safehorizon_reader;

-- Tudo o que for criado daqui em diante nesses schemas já nasce legível pelo dashboard.
ALTER DEFAULT PRIVILEGES IN SCHEMA core, mart, ml, ops
    GRANT SELECT ON TABLES TO safehorizon_reader;
