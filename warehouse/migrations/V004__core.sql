CREATE TABLE core.region (
    region_id  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       text        NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Grafias diferentes da USGS para o mesmo lugar.
CREATE TABLE core.region_alias (
    alias       text PRIMARY KEY,
    region_name text NOT NULL
);

INSERT INTO core.region_alias (alias, region_name) VALUES
    ('AK', 'Alaska'), ('AZ', 'Arizona'), ('CA', 'California'), ('CO', 'Colorado'),
    ('HI', 'Hawaii'), ('ID', 'Idaho'), ('MT', 'Montana'), ('NM', 'New Mexico'),
    ('NV', 'Nevada'), ('OK', 'Oklahoma'), ('OR', 'Oregon'), ('TX', 'Texas'),
    ('UT', 'Utah'), ('WA', 'Washington'), ('WY', 'Wyoming'),
    ('MX', 'Mexico'), ('B.C.', 'Mexico'),
    ('Burma (Myanmar)', 'Myanmar'), ('Burma', 'Myanmar'),
    ('Fiji Islands', 'Fiji'), ('Philippine Islands', 'Philippines'),
    ('Timor Leste', 'Timor-Leste'), ('East Timor', 'Timor-Leste'),
    ('Taiwan region', 'Taiwan'), ('Xizang', 'Tibet'), ('Tibetan Plateau', 'Tibet');

-- "199 km SSE of Vilyuchinsk, Russia"       -> Russia
-- "south of the Fiji Islands"               -> Fiji
-- "southern Mid-Atlantic Ridge"             -> Mid-Atlantic Ridge
-- "Japan region"                            -> Japan
CREATE FUNCTION core.parse_region(place text)
RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH last_part AS (
        SELECT btrim(split_part(coalesce(place, ''), ',', -1)) AS part
    ),
    cleaned AS (
        SELECT btrim(
            regexp_replace(
            regexp_replace(
            regexp_replace(
            regexp_replace(part,
                '^\d+(\.\d+)?\s*km\s+[NSEW]{1,3}\s+of\s+', ''),               -- distância e azimute
                '^(near|off) the ([a-z]+ )?coast of\s+', ''),                 -- "off the east coast of"
                '^((north|south|east|west)(east|west)? of( the)?|central|northern|southern|eastern|western)\s+', ''),
                '\s+region$', '')
        ) AS name
        FROM last_part
    )
    SELECT coalesce(a.region_name, nullif(upper(left(c.name, 1)) || substr(c.name, 2), ''), 'Unknown')
    FROM cleaned c
    LEFT JOIN core.region_alias a ON a.alias = c.name
$$;

CREATE TABLE core.earthquake (
    event_id            text             PRIMARY KEY,
    event_time          timestamptz      NOT NULL,
    updated_at          timestamptz      NOT NULL,
    latitude            double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude           double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    depth_km            double precision CHECK (depth_km BETWEEN -10 AND 800),
    magnitude           double precision NOT NULL CHECK (magnitude BETWEEN -2 AND 10),
    mag_type            text,
    place               text             NOT NULL DEFAULT '',
    region_id           integer          NOT NULL REFERENCES core.region,
    network             text,
    review_status       text,
    station_count       integer,
    azimuthal_gap       double precision,
    rms                 double precision,
    horizontal_error_km double precision,
    depth_error_km      double precision,
    magnitude_error     double precision,

    depth_class text GENERATED ALWAYS AS (
        CASE
            WHEN depth_km IS NULL THEN NULL
            WHEN depth_km < 70  THEN 'shallow'
            WHEN depth_km < 300 THEN 'intermediate'
            ELSE 'deep'
        END
    ) STORED,
    -- Gutenberg & Richter (1956): log10 E = 1,5 M + 4,8, com E em joules
    energy_joules double precision GENERATED ALWAYS AS (
        power(10::double precision, 1.5 * magnitude + 4.8)
    ) STORED,
    -- Bin de 0,1 usado em toda a estatística de magnitude (Mc, valor b, curva G-R).
    -- Calculado uma vez na escrita em vez de a cada consulta.
    magnitude_bin double precision GENERATED ALWAYS AS (
        round(magnitude::numeric, 1)::double precision
    ) STORED,

    -- Preenchidos pelo declustering (Gardner–Knopoff). NULL = ainda não processado.
    -- mainshock_id aponta para o choque principal do agrupamento (o próprio evento, se for ele).
    mainshock_id    text,
    is_mainshock    boolean,

    first_loaded_at timestamptz NOT NULL DEFAULT now(),
    last_loaded_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX earthquake_time_idx       ON core.earthquake (event_time);
CREATE INDEX earthquake_magnitude_idx  ON core.earthquake (magnitude DESC, event_time DESC);
CREATE INDEX earthquake_region_idx     ON core.earthquake (region_id, event_time);
CREATE INDEX earthquake_updated_idx    ON core.earthquake (updated_at);
CREATE INDEX earthquake_mainshock_idx  ON core.earthquake (mainshock_id) WHERE NOT is_mainshock;

COMMENT ON TABLE  core.earthquake IS 'Catálogo sísmico limpo (somente type = earthquake), um registro por evento da USGS.';
COMMENT ON COLUMN core.earthquake.updated_at IS 'Última revisão do evento na USGS; usado no merge para ignorar versões antigas.';
COMMENT ON COLUMN core.earthquake.is_mainshock IS 'FALSE para réplicas e precursores; NULL antes do primeiro declustering.';
