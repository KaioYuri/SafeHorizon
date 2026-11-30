-- Lista do filtro de regiões do dashboard, já ordenável por atividade.
CREATE MATERIALIZED VIEW mart.region_catalog AS
SELECT
    r.region_id,
    r.name,
    count(*)                                  AS events,
    count(*) FILTER (WHERE e.magnitude >= 6)  AS m6_plus,
    max(e.magnitude)                          AS max_magnitude,
    max(e.event_time)                         AS last_event
FROM core.region r
JOIN core.earthquake e USING (region_id)
GROUP BY r.region_id, r.name;

CREATE UNIQUE INDEX region_catalog_pk ON mart.region_catalog (region_id);

CREATE MATERIALIZED VIEW mart.catalog_summary AS
SELECT
    1                                           AS id,
    count(*)                                    AS events,
    min(event_time)                             AS first_event,
    max(event_time)                             AS last_event,
    max(updated_at)                             AS last_revision,
    min(magnitude)                              AS min_magnitude,
    max(magnitude)                              AS max_magnitude,
    count(DISTINCT region_id)                   AS regions,
    count(*) FILTER (WHERE is_mainshock IS NOT NULL) AS declustered_events,
    count(*) FILTER (WHERE is_mainshock)        AS mainshocks,
    now()                                       AS refreshed_at
FROM core.earthquake;

CREATE UNIQUE INDEX catalog_summary_pk ON mart.catalog_summary (id);

CREATE FUNCTION mart.refresh()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY mart.region_catalog;
    REFRESH MATERIALIZED VIEW CONCURRENTLY mart.catalog_summary;
END
$$;
