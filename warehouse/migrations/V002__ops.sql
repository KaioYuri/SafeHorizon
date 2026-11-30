CREATE TABLE ops.pipeline_run (
    run_id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pipeline            text        NOT NULL,
    status              text        NOT NULL DEFAULT 'running'
                                    CHECK (status IN ('running', 'success', 'failed')),
    started_at          timestamptz NOT NULL DEFAULT now(),
    finished_at         timestamptz,
    params              jsonb       NOT NULL DEFAULT '{}',
    stats               jsonb       NOT NULL DEFAULT '{}',
    error               text,
    orchestrator_run_id text,
    CHECK (finished_at IS NULL OR finished_at >= started_at),
    CHECK ((status = 'running') = (finished_at IS NULL))
);

CREATE INDEX pipeline_run_pipeline_started_idx ON ops.pipeline_run (pipeline, started_at DESC);

-- Até onde a fonte já foi lida, pelo campo `updated` da USGS.
CREATE TABLE ops.source_watermark (
    source     text PRIMARY KEY,
    watermark  timestamptz NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ops.quality_result (
    result_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id     bigint      REFERENCES ops.pipeline_run ON DELETE CASCADE,
    check_name text        NOT NULL,
    severity   text        NOT NULL CHECK (severity IN ('error', 'warn')),
    passed     boolean     NOT NULL,
    observed   double precision,
    threshold  double precision,
    details    text,
    checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX quality_result_check_idx ON ops.quality_result (check_name, checked_at DESC);
