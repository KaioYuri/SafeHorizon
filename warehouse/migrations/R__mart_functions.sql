-- Funções servidas ao dashboard. Este arquivo é reaplicado sempre que muda,
-- por isso começa removendo todas as funções do schema mart (exceto refresh).
--
-- Todas recebem o mesmo filtro em jsonb:
--   {
--     "from": "2010-01-01", "to": "2020-12-31",      datas UTC, "to" inclusivo
--     "minMag": 5.0, "maxMag": 9.5,
--     "regions": [12, 40], "depth": ["shallow", "deep"],
--     "mainshocksOnly": true, "reviewedOnly": false
--   }
-- Chaves ausentes ou nulas não filtram nada.

DO $$
DECLARE
    fn regprocedure;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'mart' AND p.prokind = 'f' AND p.proname <> 'refresh'
    LOOP
        EXECUTE format('DROP FUNCTION %s', fn);
    END LOOP;
END
$$;

-- SQL puro, STABLE e com um único SELECT: o planner expande a função inline e
-- os filtros chegam aos índices de core.earthquake.
CREATE FUNCTION mart.filtered_events(p_filter jsonb)
RETURNS SETOF core.earthquake
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT e.*
    FROM core.earthquake e
    -- Filtro que não é objeto (NULL, string, array) não devolve nada: um erro
    -- de serialização no cliente nunca pode virar "catálogo inteiro".
    WHERE jsonb_typeof(p_filter) = 'object'
      AND (p_filter->>'from' IS NULL
           OR e.event_time >= (p_filter->>'from')::date::timestamp AT TIME ZONE 'UTC')
      AND (p_filter->>'to' IS NULL
           OR e.event_time < ((p_filter->>'to')::date + 1)::timestamp AT TIME ZONE 'UTC')
      AND (p_filter->>'minMag' IS NULL OR e.magnitude >= (p_filter->>'minMag')::double precision)
      AND (p_filter->>'maxMag' IS NULL OR e.magnitude <= (p_filter->>'maxMag')::double precision)
      AND (coalesce(jsonb_array_length(p_filter->'regions'), 0) = 0
           OR e.region_id IN (SELECT jsonb_array_elements_text(p_filter->'regions')::integer))
      AND (coalesce(jsonb_array_length(p_filter->'depth'), 0) = 0
           OR e.depth_class IN (SELECT jsonb_array_elements_text(p_filter->'depth')))
      AND (NOT coalesce((p_filter->>'mainshocksOnly')::boolean, false) OR e.is_mainshock IS NOT FALSE)
      AND (NOT coalesce((p_filter->>'reviewedOnly')::boolean, false) OR e.review_status = 'reviewed')
$$;

-- Período efetivo do filtro: as datas pedidas ou, na falta delas, o próprio catálogo.
CREATE FUNCTION mart.filter_window(p_filter jsonb)
RETURNS TABLE (period_start timestamptz, period_end timestamptz, years double precision)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH w AS (
        SELECT
            coalesce((p_filter->>'from')::date::timestamp AT TIME ZONE 'UTC', s.first_event) AS period_start,
            coalesce(((p_filter->>'to')::date + 1)::timestamp AT TIME ZONE 'UTC',
                     least(s.last_event, now()))                                             AS period_end
        FROM mart.catalog_summary s
    )
    SELECT period_start, period_end,
           extract(epoch FROM period_end - period_start) / (365.25 * 86400)
    FROM w
$$;

-- Mesmo filtro deslocado para o período imediatamente anterior, de mesma duração.
-- NULL quando o filtro não tem início e fim.
CREATE FUNCTION mart.previous_period(p_filter jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
    SELECT CASE
        WHEN p_filter->>'from' IS NOT NULL AND p_filter->>'to' IS NOT NULL THEN
            p_filter || jsonb_build_object(
                'from', ((p_filter->>'from')::date - ((p_filter->>'to')::date - (p_filter->>'from')::date + 1))::text,
                'to',   ((p_filter->>'from')::date - 1)::text)
    END
$$;

CREATE FUNCTION mart.overview_kpis(p_filter jsonb)
RETURNS TABLE (
    events          bigint,
    m6_plus         bigint,
    m7_plus         bigint,
    energy_joules   double precision,
    median_depth_km double precision,
    mainshock_pct   double precision,
    max_event_id    text,
    max_magnitude   double precision,
    max_place       text,
    max_time        timestamptz,
    prev_events     bigint,
    prev_m6_plus    bigint
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    -- Cada CTE chama filtered_events de novo de propósito: uma CTE usada duas
    -- vezes seria materializada com as linhas inteiras, e o maior evento deixaria
    -- de sair direto do índice de magnitude.
    WITH agg AS (
        SELECT
            count(*)                                                          AS events,
            count(*) FILTER (WHERE magnitude >= 6)                            AS m6_plus,
            count(*) FILTER (WHERE magnitude >= 7)                            AS m7_plus,
            sum(energy_joules)                                                AS energy_joules,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY depth_km)             AS median_depth_km,
            100.0 * count(*) FILTER (WHERE is_mainshock)
                  / nullif(count(*) FILTER (WHERE is_mainshock IS NOT NULL), 0) AS mainshock_pct
        FROM mart.filtered_events(p_filter)
    ),
    strongest AS (
        SELECT event_id, magnitude, place, event_time
        FROM mart.filtered_events(p_filter)
        ORDER BY magnitude DESC, event_time DESC
        LIMIT 1
    ),
    previous AS (
        SELECT count(*) AS events, count(*) FILTER (WHERE magnitude >= 6) AS m6_plus
        FROM mart.filtered_events(mart.previous_period(p_filter))
        WHERE mart.previous_period(p_filter) IS NOT NULL
    )
    SELECT
        a.events, a.m6_plus, a.m7_plus, coalesce(a.energy_joules, 0), a.median_depth_km,
        a.mainshock_pct::double precision,
        s.event_id, s.magnitude, s.place, s.event_time,
        CASE WHEN mart.previous_period(p_filter) IS NOT NULL THEN p.events END,
        CASE WHEN mart.previous_period(p_filter) IS NOT NULL THEN p.m6_plus END
    FROM agg a
    LEFT JOIN strongest s ON true
    CROSS JOIN previous p
$$;

-- Série temporal com períodos vazios preenchidos, média móvel e variação.
-- p_grain: day | week | month | quarter | year
CREATE FUNCTION mart.activity_series(p_filter jsonb, p_grain text DEFAULT 'month')
RETURNS TABLE (
    period        date,
    events        bigint,
    m5_plus       bigint,
    m6_plus       bigint,
    m7_plus       bigint,
    max_magnitude double precision,
    energy_joules double precision,
    rolling_avg   double precision,
    change_pct    double precision
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH f AS (
        SELECT date_trunc(p_grain, event_time AT TIME ZONE 'UTC') AS period, magnitude, energy_joules
        FROM mart.filtered_events(p_filter)
    ),
    grouped AS (
        SELECT
            period,
            count(*)                                AS events,
            count(*) FILTER (WHERE magnitude >= 5)  AS m5_plus,
            count(*) FILTER (WHERE magnitude >= 6)  AS m6_plus,
            count(*) FILTER (WHERE magnitude >= 7)  AS m7_plus,
            max(magnitude)                          AS max_magnitude,
            sum(energy_joules)                      AS energy_joules
        FROM f
        GROUP BY period
    ),
    bounds AS (
        SELECT
            date_trunc(p_grain, coalesce((p_filter->>'from')::date::timestamp, min(period))) AS first_period,
            date_trunc(p_grain, coalesce((p_filter->>'to')::date::timestamp,
                                         least(max(period), (now() AT TIME ZONE 'UTC'))))      AS last_period
        FROM grouped
    ),
    filled AS (
        SELECT
            s.period::date                    AS period,
            coalesce(g.events, 0)             AS events,
            coalesce(g.m5_plus, 0)            AS m5_plus,
            coalesce(g.m6_plus, 0)            AS m6_plus,
            coalesce(g.m7_plus, 0)            AS m7_plus,
            g.max_magnitude,
            coalesce(g.energy_joules, 0)      AS energy_joules
        FROM bounds b
        CROSS JOIN LATERAL generate_series(
            b.first_period, b.last_period,
            CASE p_grain WHEN 'quarter' THEN interval '3 months' ELSE ('1 ' || p_grain)::interval END
        ) AS s(period)
        LEFT JOIN grouped g ON g.period = s.period
    )
    SELECT
        period, events, m5_plus, m6_plus, m7_plus, max_magnitude, energy_joules,
        avg(events) OVER (ORDER BY period ROWS BETWEEN 11 PRECEDING AND CURRENT ROW)::double precision,
        (100.0 * (events - lag(events) OVER (ORDER BY period))
               / nullif(lag(events) OVER (ORDER BY period), 0))::double precision
    FROM filled
    ORDER BY period
$$;

-- Matriz ano x mês (mapa de calor).
CREATE FUNCTION mart.calendar_matrix(p_filter jsonb)
RETURNS TABLE (year integer, month integer, events bigint, max_magnitude double precision)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT
        extract(year  FROM event_time AT TIME ZONE 'UTC')::integer,
        extract(month FROM event_time AT TIME ZONE 'UTC')::integer,
        count(*),
        max(magnitude)
    FROM mart.filtered_events(p_filter)
    GROUP BY 1, 2
    ORDER BY 1, 2
$$;

-- Frequência por magnitude (bins de 0,1) e acumulada N(>=M), base da curva G-R.
CREATE FUNCTION mart.magnitude_distribution(p_filter jsonb)
RETURNS TABLE (magnitude double precision, events bigint, cumulative bigint)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT
        magnitude_bin,
        count(*),
        sum(count(*)) OVER (ORDER BY magnitude_bin DESC)::bigint
    FROM mart.filtered_events(p_filter)
    GROUP BY magnitude_bin
    ORDER BY magnitude_bin
$$;

-- Lei de Gutenberg–Richter, log10 N(>=M) = a - bM.
--   Mc : curvatura máxima (moda dos bins de 0,1) + 0,2
--   b  : máxima verossimilhança de Aki (1965) com correção de bin de Utsu (1966)
--   σb : Shi & Bolt (1982)
CREATE FUNCTION mart.gutenberg_richter(p_filter jsonb)
RETURNS TABLE (
    mc          double precision,
    b_value     double precision,
    b_std       double precision,
    a_value     double precision,
    n_events    bigint,
    n_above_mc  bigint
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH completeness AS (
        -- Arredondar de volta para o bin garante igualdade exata com magnitude_bin.
        SELECT round((mode() WITHIN GROUP (ORDER BY magnitude_bin) + 0.2)::numeric, 1)::double precision AS mc,
               count(*) AS n_events
        FROM mart.filtered_events(p_filter)
    ),
    above AS (
        SELECT
            c.mc, c.n_events,
            count(e.magnitude_bin)     AS n,
            avg(e.magnitude_bin)       AS mean_m,
            var_samp(e.magnitude_bin)  AS var_m
        FROM completeness c
        LEFT JOIN mart.filtered_events(p_filter) e ON e.magnitude_bin >= c.mc
        GROUP BY c.mc, c.n_events
    ),
    fit AS (
        SELECT *,
               CASE WHEN n >= 2 AND mean_m > mc - 0.05
                    THEN log(exp(1.0))::double precision / (mean_m - (mc - 0.05))
               END AS b
        FROM above
    )
    SELECT mc, b, 2.3 * b ^ 2 * sqrt(var_m / n), log(n::double precision) + b * mc, n_events, n
    FROM fit
$$;

-- Valor b por ano com o Mc do conjunto filtrado. Anos com menos de 50 eventos
-- acima de Mc ficam de fora: a estimativa seria ruído.
CREATE FUNCTION mart.b_value_series(p_filter jsonb)
RETURNS TABLE (year integer, n_events bigint, b_value double precision, b_std double precision)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH gr AS (
        SELECT mc FROM mart.gutenberg_richter(p_filter)
    ),
    yearly AS (
        SELECT
            extract(year FROM e.event_time AT TIME ZONE 'UTC')::integer AS year,
            gr.mc,
            count(*)                  AS n,
            avg(e.magnitude_bin)      AS mean_m,
            var_samp(e.magnitude_bin) AS var_m
        FROM mart.filtered_events(p_filter) e
        CROSS JOIN gr
        WHERE e.magnitude_bin >= gr.mc
        GROUP BY 1, gr.mc
        HAVING count(*) >= 50
    )
    SELECT year, n, b, 2.3 * b ^ 2 * sqrt(var_m / n)
    FROM yearly
    CROSS JOIN LATERAL (
        SELECT log(exp(1.0))::double precision / nullif(mean_m - (mc - 0.05), 0) AS b
    ) fit
    ORDER BY year
$$;

-- Histograma de profundidade em faixas de 20 km até 700 km.
CREATE FUNCTION mart.depth_profile(p_filter jsonb)
RETURNS TABLE (depth_from integer, depth_to integer, depth_class text, events bigint, avg_magnitude double precision)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH binned AS (
        SELECT least(greatest(width_bucket(depth_km, 0, 700, 35), 1), 35) AS bucket, magnitude
        FROM mart.filtered_events(p_filter)
        WHERE depth_km IS NOT NULL
    )
    SELECT
        (bucket - 1) * 20,
        bucket * 20,
        CASE WHEN bucket * 20 <= 70 THEN 'shallow' WHEN bucket * 20 <= 300 THEN 'intermediate' ELSE 'deep' END,
        count(*),
        avg(magnitude)
    FROM binned
    GROUP BY bucket
    ORDER BY bucket
$$;

CREATE FUNCTION mart.depth_class_breakdown(p_filter jsonb)
RETURNS TABLE (depth_class text, events bigint, pct double precision, avg_magnitude double precision)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT
        depth_class,
        count(*),
        100.0 * count(*) / sum(count(*)) OVER (),
        avg(magnitude)
    FROM mart.filtered_events(p_filter)
    WHERE depth_class IS NOT NULL
    GROUP BY depth_class
    ORDER BY min(depth_km)
$$;

CREATE FUNCTION mart.top_regions(p_filter jsonb, p_limit integer DEFAULT 15)
RETURNS TABLE (
    region_id     integer,
    name          text,
    events        bigint,
    m6_plus       bigint,
    max_magnitude double precision,
    energy_pct    double precision,
    rank          bigint
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH by_region AS (
        SELECT
            e.region_id,
            count(*)                                 AS events,
            count(*) FILTER (WHERE e.magnitude >= 6) AS m6_plus,
            max(e.magnitude)                         AS max_magnitude,
            sum(e.energy_joules)                     AS energy
        FROM mart.filtered_events(p_filter) e
        GROUP BY e.region_id
    ),
    ranked AS (
        SELECT
            b.*,
            100 * b.energy / nullif(sum(b.energy) OVER (), 0) AS energy_pct,
            rank() OVER (ORDER BY b.events DESC, b.max_magnitude DESC) AS rank
        FROM by_region b
    )
    SELECT k.region_id, r.name, k.events, k.m6_plus, k.max_magnitude, k.energy_pct, k.rank
    FROM ranked k
    JOIN core.region r USING (region_id)
    WHERE k.rank <= p_limit
    ORDER BY k.rank, r.name
$$;

-- Eventos mais fortes para o mapa (o catálogo inteiro não cabe no navegador).
CREATE FUNCTION mart.map_events(p_filter jsonb, p_limit integer DEFAULT 3000)
RETURNS TABLE (
    event_id     text,
    event_time   timestamptz,
    latitude     double precision,
    longitude    double precision,
    depth_km     double precision,
    magnitude    double precision,
    place        text,
    region       text,
    is_mainshock boolean
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT e.event_id, e.event_time, e.latitude, e.longitude, e.depth_km, e.magnitude,
           e.place, r.name, e.is_mainshock
    FROM mart.filtered_events(p_filter) e
    JOIN core.region r USING (region_id)
    ORDER BY e.magnitude DESC, e.event_time DESC
    LIMIT least(greatest(p_limit, 1), 20000)
$$;

-- Densidade em grade regular de p_cell graus (centro da célula).
CREATE FUNCTION mart.density_grid(p_filter jsonb, p_cell double precision DEFAULT 2)
RETURNS TABLE (latitude double precision, longitude double precision, events bigint, max_magnitude double precision)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT
        floor(e.latitude  / p_cell) * p_cell + p_cell / 2,
        floor(e.longitude / p_cell) * p_cell + p_cell / 2,
        count(*),
        max(e.magnitude)
    FROM mart.filtered_events(p_filter) e
    GROUP BY 1, 2
$$;

-- Taxa anual, período de retorno e probabilidade de Poisson P = 1 - exp(-λt)
-- de pelo menos um evento >= M. maxMag é ignorado (truncaria a contagem) e
-- só entram limiares acima de minMag.
CREATE FUNCTION mart.exceedance(p_filter jsonb)
RETURNS TABLE (
    magnitude           numeric,
    events              bigint,
    annual_rate         double precision,
    return_period_years double precision,
    p_1y                double precision,
    p_10y               double precision,
    p_50y               double precision
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH thresholds AS (
        SELECT t AS magnitude
        FROM unnest(ARRAY[4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5]::numeric[]) AS t
        WHERE t >= coalesce((p_filter->>'minMag')::numeric, 0)
    ),
    -- Agrupa por magnitude antes do join: centenas de valores distintos em vez
    -- de centenas de milhares de eventos.
    by_magnitude AS (
        SELECT magnitude, count(*) AS events
        FROM mart.filtered_events(p_filter - 'maxMag')
        GROUP BY magnitude
    ),
    counts AS (
        SELECT t.magnitude, coalesce(sum(b.events), 0)::bigint AS events
        FROM thresholds t
        LEFT JOIN by_magnitude b ON b.magnitude >= t.magnitude
        GROUP BY t.magnitude
    ),
    rates AS (
        SELECT c.*, c.events / nullif(w.years, 0) AS rate
        FROM counts c
        CROSS JOIN mart.filter_window(p_filter) w
    )
    SELECT
        magnitude, events, rate,
        1 / nullif(rate, 0),
        -- exp() de um expoente muito negativo dá underflow no Postgres
        -- em vez de zero (M4.5+ passa de 5.000 eventos por ano).
        1 - exp(-least(rate * 1, 700)),
        1 - exp(-least(rate * 10, 700)),
        1 - exp(-least(rate * 50, 700))
    FROM rates
    ORDER BY magnitude
$$;

-- Página da tabela de eventos. A ordenação é dinâmica, então a coluna passa por
-- uma lista fechada antes de entrar no SQL.
CREATE FUNCTION mart.events_page(
    p_filter jsonb,
    p_sort   text    DEFAULT 'event_time',
    p_desc   boolean DEFAULT true,
    p_limit  integer DEFAULT 50,
    p_offset integer DEFAULT 0
)
RETURNS TABLE (
    event_id      text,
    event_time    timestamptz,
    latitude      double precision,
    longitude     double precision,
    depth_km      double precision,
    magnitude     double precision,
    mag_type      text,
    place         text,
    region        text,
    depth_class   text,
    review_status text,
    is_mainshock  boolean,
    total_count   bigint
)
LANGUAGE plpgsql STABLE
AS $$
DECLARE
    v_order text;
    v_total bigint;
BEGIN
    v_order := CASE p_sort
        WHEN 'event_time' THEN 'e.event_time'
        WHEN 'magnitude'  THEN 'e.magnitude'
        WHEN 'depth_km'   THEN 'e.depth_km'
        WHEN 'region'     THEN 'r.name'
        WHEN 'place'      THEN 'e.place'
    END;
    IF v_order IS NULL THEN
        RAISE EXCEPTION 'Ordenação inválida: %', p_sort USING ERRCODE = 'invalid_parameter_value';
    END IF;

    -- Total contado à parte: count(*) OVER () obrigaria a materializar o
    -- conjunto inteiro e impediria a paginação de sair direto do índice.
    SELECT count(*) INTO v_total FROM mart.filtered_events(p_filter);

    RETURN QUERY EXECUTE format($sql$
        SELECT e.event_id, e.event_time, e.latitude, e.longitude, e.depth_km, e.magnitude,
               e.mag_type, e.place, r.name, e.depth_class, e.review_status, e.is_mainshock,
               $4
        FROM mart.filtered_events($1) e
        JOIN core.region r USING (region_id)
        ORDER BY %s %s NULLS LAST, e.event_id
        LIMIT $2 OFFSET $3
    $sql$, v_order, CASE WHEN p_desc THEN 'DESC' ELSE 'ASC' END)
    USING p_filter, least(greatest(p_limit, 1), 50000), greatest(p_offset, 0), v_total;
END
$$;
