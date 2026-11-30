ALTER TABLE raw.load_batch
    ADD COLUMN merged_at timestamptz,
    ADD COLUMN merge_stats jsonb;

-- Lote tipado e deduplicado (fica a versão mais recente de cada evento), com o
-- motivo de rejeição de cada linha inválida.
CREATE FUNCTION raw.typed_batch(p_batch_id bigint)
RETURNS TABLE (
    event_id            text,
    event_type          text,
    event_time          timestamptz,
    updated_at          timestamptz,
    latitude            double precision,
    longitude           double precision,
    depth_km            double precision,
    magnitude           double precision,
    mag_type            text,
    place               text,
    region_name         text,
    network             text,
    review_status       text,
    station_count       integer,
    azimuthal_gap       double precision,
    rms                 double precision,
    horizontal_error_km double precision,
    depth_error_km      double precision,
    magnitude_error     double precision,
    reject_reason       text
)
LANGUAGE sql STABLE
AS $$
    WITH typed AS (
        SELECT
            nullif(btrim(r.id), '')                   AS event_id,
            lower(nullif(btrim(r.type), ''))          AS event_type,
            raw.to_timestamptz(r.time)                AS event_time,
            raw.to_timestamptz(r.updated)             AS updated_at,
            raw.to_float(r.latitude)                  AS latitude,
            raw.to_float(r.longitude)                 AS longitude,
            raw.to_float(r.depth)                     AS depth_km,
            raw.to_float(r.mag)                       AS magnitude,
            lower(nullif(btrim(r.mag_type), ''))      AS mag_type,
            coalesce(btrim(r.place), '')              AS place,
            nullif(btrim(r.net), '')                  AS network,
            lower(nullif(btrim(r.status), ''))        AS review_status,
            raw.to_float(r.nst)::integer              AS station_count,
            raw.to_float(r.gap)                       AS azimuthal_gap,
            raw.to_float(r.rms)                       AS rms,
            raw.to_float(r.horizontal_error)          AS horizontal_error_km,
            raw.to_float(r.depth_error)               AS depth_error_km,
            raw.to_float(r.mag_error)                 AS magnitude_error
        FROM raw.usgs_event r
        WHERE r.batch_id = p_batch_id
    ),
    latest AS (
        SELECT DISTINCT ON (t.event_id) t.*
        FROM typed t
        ORDER BY t.event_id, t.updated_at DESC NULLS LAST
    )
    SELECT
        l.event_id, l.event_type, l.event_time, l.updated_at, l.latitude, l.longitude,
        l.depth_km, l.magnitude, l.mag_type, l.place, core.parse_region(l.place),
        l.network, l.review_status, l.station_count, l.azimuthal_gap, l.rms,
        l.horizontal_error_km, l.depth_error_km, l.magnitude_error,
        CASE
            WHEN l.event_id   IS NULL THEN 'missing_id'
            WHEN l.event_type IS NULL THEN 'missing_type'
            WHEN l.event_time IS NULL THEN 'invalid_time'
            WHEN l.updated_at IS NULL THEN 'invalid_updated'
            WHEN l.latitude  IS NULL OR l.latitude  NOT BETWEEN -90 AND 90    THEN 'invalid_latitude'
            WHEN l.longitude IS NULL OR l.longitude NOT BETWEEN -180 AND 180  THEN 'invalid_longitude'
            WHEN l.magnitude IS NULL OR l.magnitude NOT BETWEEN -2 AND 10     THEN 'invalid_magnitude'
            WHEN l.depth_km NOT BETWEEN -10 AND 800                           THEN 'invalid_depth'
        END
    FROM latest l
$$;

CREATE FUNCTION core.merge_usgs_batch(p_batch_id bigint)
RETURNS TABLE (
    rows_received  integer,
    rows_inserted  integer,
    rows_updated   integer,
    rows_unchanged integer,
    rows_removed   integer,
    rows_ignored   integer,
    rows_rejected  integer
)
LANGUAGE plpgsql
AS $$
#variable_conflict use_column
DECLARE
    v_valid_quakes integer;
    v_reasons      jsonb;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM raw.load_batch WHERE batch_id = p_batch_id) THEN
        RAISE EXCEPTION 'Lote % não existe', p_batch_id;
    END IF;

    DROP TABLE IF EXISTS pg_temp.merge_batch;
    CREATE TEMP TABLE merge_batch AS SELECT * FROM raw.typed_batch(p_batch_id);
    ANALYZE merge_batch;

    SELECT
        count(*),
        count(*) FILTER (WHERE reject_reason IS NOT NULL),
        count(*) FILTER (WHERE reject_reason IS NULL AND event_type = 'earthquake'),
        count(*) FILTER (WHERE reject_reason IS NULL AND event_type <> 'earthquake')
    INTO rows_received, rows_rejected, v_valid_quakes, rows_ignored
    FROM merge_batch;

    -- ORDER BY fixa a ordem dos locks: cargas paralelas (backfill no Airflow)
    -- que criam as mesmas regiões não entram em deadlock.
    INSERT INTO core.region (name)
    SELECT DISTINCT b.region_name
    FROM merge_batch b
    WHERE b.reject_reason IS NULL AND b.event_type = 'earthquake'
    ORDER BY b.region_name
    ON CONFLICT (name) DO NOTHING;

    WITH upserted AS (
        INSERT INTO core.earthquake AS e (
            event_id, event_time, updated_at, latitude, longitude, depth_km, magnitude,
            mag_type, place, region_id, network, review_status, station_count,
            azimuthal_gap, rms, horizontal_error_km, depth_error_km, magnitude_error
        )
        SELECT
            b.event_id, b.event_time, b.updated_at, b.latitude, b.longitude, b.depth_km,
            b.magnitude, b.mag_type, b.place, r.region_id, b.network, b.review_status,
            b.station_count, b.azimuthal_gap, b.rms, b.horizontal_error_km,
            b.depth_error_km, b.magnitude_error
        FROM merge_batch b
        JOIN core.region r ON r.name = b.region_name
        WHERE b.reject_reason IS NULL AND b.event_type = 'earthquake'
        ON CONFLICT (event_id) DO UPDATE SET
            event_time          = EXCLUDED.event_time,
            updated_at          = EXCLUDED.updated_at,
            latitude            = EXCLUDED.latitude,
            longitude           = EXCLUDED.longitude,
            depth_km            = EXCLUDED.depth_km,
            magnitude           = EXCLUDED.magnitude,
            mag_type            = EXCLUDED.mag_type,
            place               = EXCLUDED.place,
            region_id           = EXCLUDED.region_id,
            network             = EXCLUDED.network,
            review_status       = EXCLUDED.review_status,
            station_count       = EXCLUDED.station_count,
            azimuthal_gap       = EXCLUDED.azimuthal_gap,
            rms                 = EXCLUDED.rms,
            horizontal_error_km = EXCLUDED.horizontal_error_km,
            depth_error_km      = EXCLUDED.depth_error_km,
            magnitude_error     = EXCLUDED.magnitude_error,
            last_loaded_at      = now(),
            -- Se origem ou magnitude mudaram, o agrupamento anterior não vale mais.
            mainshock_id = CASE WHEN (e.event_time, e.latitude, e.longitude, e.magnitude)
                                     IS NOT DISTINCT FROM
                                     (EXCLUDED.event_time, EXCLUDED.latitude, EXCLUDED.longitude, EXCLUDED.magnitude)
                                THEN e.mainshock_id END,
            is_mainshock = CASE WHEN (e.event_time, e.latitude, e.longitude, e.magnitude)
                                     IS NOT DISTINCT FROM
                                     (EXCLUDED.event_time, EXCLUDED.latitude, EXCLUDED.longitude, EXCLUDED.magnitude)
                                THEN e.is_mainshock END
        WHERE e.updated_at < EXCLUDED.updated_at
        RETURNING (xmax = 0) AS was_inserted
    )
    SELECT count(*) FILTER (WHERE was_inserted), count(*) FILTER (WHERE NOT was_inserted)
    INTO rows_inserted, rows_updated
    FROM upserted;

    rows_unchanged := v_valid_quakes - rows_inserted - rows_updated;

    -- Evento reclassificado pela USGS (ex.: virou explosão de pedreira) sai do catálogo.
    DELETE FROM core.earthquake e
    USING merge_batch b
    WHERE e.event_id = b.event_id
      AND b.reject_reason IS NULL
      AND b.event_type <> 'earthquake'
      AND b.updated_at >= e.updated_at;
    GET DIAGNOSTICS rows_removed = ROW_COUNT;

    SELECT coalesce(jsonb_object_agg(reject_reason, n), '{}')
    INTO v_reasons
    FROM (
        SELECT reject_reason, count(*) AS n
        FROM merge_batch
        WHERE reject_reason IS NOT NULL
        GROUP BY reject_reason
    ) s;

    UPDATE raw.load_batch
    SET merged_at = now(),
        merge_stats = jsonb_build_object(
            'received', rows_received, 'inserted', rows_inserted, 'updated', rows_updated,
            'unchanged', rows_unchanged, 'removed', rows_removed, 'ignored', rows_ignored,
            'rejected', rows_rejected, 'reject_reasons', v_reasons)
    WHERE batch_id = p_batch_id;

    DROP TABLE merge_batch;
    RETURN NEXT;
END
$$;

-- O raw serve para auditoria e reprocessamento recente; lotes antigos podem sair.
CREATE FUNCTION raw.purge_batches(p_keep interval DEFAULT interval '30 days')
RETURNS integer
LANGUAGE sql
AS $$
    WITH deleted AS (
        DELETE FROM raw.load_batch
        WHERE loaded_at < now() - p_keep AND merged_at IS NOT NULL
        RETURNING 1
    )
    SELECT count(*)::integer FROM deleted
$$;

CREATE FUNCTION ops.advance_watermark(p_source text, p_watermark timestamptz)
RETURNS timestamptz
LANGUAGE sql
AS $$
    INSERT INTO ops.source_watermark AS w (source, watermark)
    VALUES (p_source, p_watermark)
    ON CONFLICT (source) DO UPDATE
        SET watermark  = greatest(w.watermark, EXCLUDED.watermark),
            updated_at = now()
    RETURNING watermark
$$;
