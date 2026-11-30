-- Cada carga (uma janela de tempo consultada na API) vira um lote.
CREATE TABLE raw.load_batch (
    batch_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id       bigint      REFERENCES ops.pipeline_run ON DELETE SET NULL,
    window_start timestamptz,
    window_end   timestamptz,
    updated_after timestamptz,
    row_count    integer     NOT NULL DEFAULT 0,
    loaded_at    timestamptz NOT NULL DEFAULT now()
);

-- Espelho exato do CSV da API FDSN (mesma ordem de colunas), tudo como texto.
-- A tipagem acontece no merge, para que uma linha ruim não derrube a carga inteira.
CREATE TABLE raw.usgs_event (
    batch_id          bigint NOT NULL REFERENCES raw.load_batch ON DELETE CASCADE,
    time              text,
    latitude          text,
    longitude         text,
    depth             text,
    mag               text,
    mag_type          text,
    nst               text,
    gap               text,
    dmin              text,
    rms               text,
    net               text,
    id                text,
    updated           text,
    place             text,
    type              text,
    horizontal_error  text,
    depth_error       text,
    mag_error         text,
    mag_nst           text,
    status            text,
    location_source   text,
    mag_source        text
);

CREATE INDEX usgs_event_batch_idx ON raw.usgs_event (batch_id);

-- Conversão tolerante: texto que não é número vira NULL em vez de erro.
CREATE FUNCTION raw.to_float(value text)
RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
    SELECT CASE
        WHEN value ~ '^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$' THEN value::double precision
    END
$$;

CREATE FUNCTION raw.to_timestamptz(value text)
RETURNS timestamptz
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT CASE
        WHEN value ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' THEN value::timestamptz
    END
$$;
