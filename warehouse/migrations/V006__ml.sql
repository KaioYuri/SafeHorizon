CREATE TABLE ml.training_run (
    training_run_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pipeline_run_id  bigint REFERENCES ops.pipeline_run ON DELETE SET NULL,
    trained_at       timestamptz      NOT NULL DEFAULT now(),
    min_magnitude    double precision NOT NULL,
    mainshocks_only  boolean          NOT NULL,
    series_start     date             NOT NULL,
    series_end       date             NOT NULL,
    horizon_months   integer          NOT NULL CHECK (horizon_months > 0),
    cv_folds         integer          NOT NULL CHECK (cv_folds > 0),
    cv_horizon       integer          NOT NULL CHECK (cv_horizon > 0),
    interval_level   double precision NOT NULL CHECK (interval_level > 0 AND interval_level < 1),
    champion         text             NOT NULL,
    CHECK (series_end > series_start)
);

CREATE TABLE ml.model_score (
    training_run_id bigint  NOT NULL REFERENCES ml.training_run ON DELETE CASCADE,
    model           text    NOT NULL,
    rank            integer NOT NULL,
    mae             double precision NOT NULL,
    rmse            double precision NOT NULL,
    mase            double precision,
    coverage        double precision,
    interval_score  double precision,
    fit_seconds     double precision,
    params          jsonb   NOT NULL DEFAULT '{}',
    PRIMARY KEY (training_run_id, model)
);

CREATE TABLE ml.training_series (
    training_run_id bigint NOT NULL REFERENCES ml.training_run ON DELETE CASCADE,
    month           date   NOT NULL,
    actual          integer NOT NULL,
    PRIMARY KEY (training_run_id, month)
);

CREATE TABLE ml.backtest_prediction (
    training_run_id bigint   NOT NULL REFERENCES ml.training_run ON DELETE CASCADE,
    model           text     NOT NULL,
    fold            smallint NOT NULL,
    month           date     NOT NULL,
    actual          double precision NOT NULL,
    predicted       double precision NOT NULL,
    lower           double precision,
    upper           double precision,
    PRIMARY KEY (training_run_id, model, fold, month)
);

CREATE TABLE ml.forecast (
    training_run_id bigint NOT NULL REFERENCES ml.training_run ON DELETE CASCADE,
    model           text   NOT NULL,
    month           date   NOT NULL,
    predicted       double precision NOT NULL,
    lower           double precision,
    upper           double precision,
    PRIMARY KEY (training_run_id, model, month),
    CHECK (lower IS NULL OR upper IS NULL OR lower <= upper)
);

CREATE VIEW ml.latest_run AS
SELECT *
FROM ml.training_run
ORDER BY trained_at DESC, training_run_id DESC
LIMIT 1;

-- Série mensal usada no treino. Começa no primeiro mês com dados (ou em p_since)
-- e termina no último mês completo antes do evento mais recente do catálogo.
CREATE FUNCTION ml.monthly_counts(
    p_min_magnitude   double precision,
    p_since           date,
    p_mainshocks_only boolean
)
RETURNS TABLE (month date, events integer)
LANGUAGE sql STABLE
AS $$
    WITH bounds AS (
        SELECT
            date_trunc('month', greatest(p_since::timestamp, min(event_time AT TIME ZONE 'UTC'))) AS first_month,
            date_trunc('month', max(event_time AT TIME ZONE 'UTC')) - interval '1 month'          AS last_month
        FROM core.earthquake
    ),
    counts AS (
        SELECT date_trunc('month', e.event_time AT TIME ZONE 'UTC') AS month, count(*) AS events
        FROM core.earthquake e
        WHERE e.magnitude >= p_min_magnitude
          AND e.event_time >= p_since::timestamp AT TIME ZONE 'UTC'
          AND (NOT p_mainshocks_only OR e.is_mainshock IS NOT FALSE)
        GROUP BY 1
    )
    SELECT m.month::date, coalesce(c.events, 0)::integer
    FROM bounds b
    CROSS JOIN LATERAL generate_series(b.first_month, b.last_month, interval '1 month') AS m(month)
    LEFT JOIN counts c ON c.month = m.month
    ORDER BY m.month
$$;
