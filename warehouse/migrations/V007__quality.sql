-- Verificações de qualidade executadas ao fim de cada carga. Falhas com
-- severity = 'error' interrompem o pipeline; 'warn' só ficam registradas.
CREATE FUNCTION ops.run_quality_checks(p_run_id bigint)
RETURNS SETOF ops.quality_result
LANGUAGE sql
AS $$
    WITH catalog AS (
        SELECT
            count(*)                                                              AS total,
            min(e.event_time)                                                     AS first_event,
            max(e.event_time)                                                     AS last_event,
            count(*) FILTER (WHERE e.event_time > now() + interval '1 hour')      AS future_events,
            count(*) FILTER (WHERE r.name = 'Unknown')                            AS unknown_region,
            count(*) FILTER (WHERE e.depth_km IS NULL)                            AS missing_depth,
            count(*) FILTER (WHERE e.event_time < now() - interval '90 days')     AS old_events,
            count(*) FILTER (WHERE e.event_time < now() - interval '90 days'
                               AND e.review_status = 'automatic')                 AS old_automatic
        FROM core.earthquake e
        JOIN core.region r USING (region_id)
    ),
    -- Com o catálogo global a partir de M4.5, um mês sem nenhum evento indica
    -- falha de coleta, não calmaria. É 'warn' porque coletas com magnitude
    -- mínima alta podem ter meses vazios de verdade.
    empty_months AS (
        SELECT count(*) AS months
        FROM catalog c
        CROSS JOIN LATERAL generate_series(
            date_trunc('month', c.first_event AT TIME ZONE 'UTC'),
            date_trunc('month', c.last_event  AT TIME ZONE 'UTC'),
            interval '1 month'
        ) AS m(month)
        WHERE NOT EXISTS (
            SELECT 1
            FROM core.earthquake e
            WHERE e.event_time >= m.month AT TIME ZONE 'UTC'
              AND e.event_time <  (m.month + interval '1 month') AT TIME ZONE 'UTC'
        )
    ),
    daily AS (
        SELECT d.day::date AS day, count(e.event_id) AS events
        FROM generate_series(
            (now() AT TIME ZONE 'UTC')::date - 91,
            (now() AT TIME ZONE 'UTC')::date - 1,
            interval '1 day'
        ) AS d(day)
        LEFT JOIN core.earthquake e
               ON e.event_time >= d.day AT TIME ZONE 'UTC'
              AND e.event_time <  (d.day + interval '1 day') AT TIME ZONE 'UTC'
        GROUP BY d.day
    ),
    volume AS (
        SELECT
            max(events) FILTER (WHERE day = (now() AT TIME ZONE 'UTC')::date - 1) AS last_day,
            avg(events) FILTER (WHERE day < (now() AT TIME ZONE 'UTC')::date - 1) AS mean,
            stddev_samp(events) FILTER (WHERE day < (now() AT TIME ZONE 'UTC')::date - 1) AS sd
        FROM daily
    ),
    batches AS (
        SELECT
            coalesce(sum((merge_stats->>'received')::integer), 0) AS received,
            coalesce(sum((merge_stats->>'rejected')::integer), 0) AS rejected
        FROM raw.load_batch
        WHERE loaded_at > now() - interval '24 hours'
    ),
    checks (check_name, severity, observed, threshold, passed, details) AS (
        SELECT 'catalog_not_empty', 'error', total::double precision, 1::double precision,
               total >= 1,
               'Eventos em core.earthquake'
        FROM catalog
        UNION ALL
        SELECT 'no_future_events', 'error', future_events, 0,
               future_events = 0,
               'Eventos com data mais de 1 h no futuro'
        FROM catalog
        UNION ALL
        SELECT 'no_empty_months', 'warn', months, 0,
               months = 0,
               'Meses sem nenhum evento entre o primeiro e o último mês do catálogo'
        FROM empty_months
        UNION ALL
        SELECT 'freshness_hours', 'warn',
               round((extract(epoch FROM now() - last_event) / 3600)::numeric, 2), 24,
               coalesce(now() - last_event <= interval '24 hours', false),
               'Horas desde o evento mais recente'
        FROM catalog
        UNION ALL
        SELECT 'rejected_rows_pct_24h', 'error',
               round(100.0 * rejected / nullif(received, 0), 3), 1,
               coalesce(100.0 * rejected / nullif(received, 0) <= 1, true),
               format('%s de %s linhas recebidas nas últimas 24 h', rejected, received)
        FROM batches
        UNION ALL
        SELECT 'unknown_region_pct', 'warn',
               round(100.0 * unknown_region / nullif(total, 0), 3), 1,
               coalesce(100.0 * unknown_region / nullif(total, 0) <= 1, true),
               'Eventos sem região identificada a partir de place'
        FROM catalog
        UNION ALL
        SELECT 'missing_depth_pct', 'warn',
               round(100.0 * missing_depth / nullif(total, 0), 3), 1,
               coalesce(100.0 * missing_depth / nullif(total, 0) <= 1, true),
               'Eventos sem profundidade'
        FROM catalog
        UNION ALL
        SELECT 'stale_automatic_pct', 'warn',
               round(100.0 * old_automatic / nullif(old_events, 0), 3), 5,
               coalesce(100.0 * old_automatic / nullif(old_events, 0) <= 5, true),
               'Eventos com mais de 90 dias ainda sem revisão manual'
        FROM catalog
        UNION ALL
        SELECT 'daily_volume_zscore', 'warn',
               round(((last_day - mean) / nullif(sd, 0))::numeric, 2), 4,
               coalesce(abs((last_day - mean) / nullif(sd, 0)) <= 4, true),
               format('Ontem: %s eventos; média dos 90 dias anteriores: %s', last_day, round(mean, 1))
        FROM volume
    )
    INSERT INTO ops.quality_result (run_id, check_name, severity, passed, observed, threshold, details)
    SELECT p_run_id, check_name, severity, passed, observed, threshold, details
    FROM checks
    RETURNING *
$$;

CREATE VIEW ops.latest_quality AS
SELECT DISTINCT ON (check_name) *
FROM ops.quality_result
ORDER BY check_name, checked_at DESC, result_id DESC;

-- O dashboard não lê o schema raw; esta view expõe só o resumo das cargas.
CREATE VIEW ops.load_activity AS
SELECT
    (b.loaded_at AT TIME ZONE 'UTC')::date                        AS day,
    count(*)                                                      AS batches,
    sum(b.row_count)                                              AS rows_received,
    sum(coalesce((b.merge_stats->>'inserted')::integer, 0))       AS rows_inserted,
    sum(coalesce((b.merge_stats->>'updated')::integer, 0))        AS rows_updated,
    sum(coalesce((b.merge_stats->>'rejected')::integer, 0))       AS rows_rejected
FROM raw.load_batch b
GROUP BY 1;
