-- Terremotos relevantes recebem um título da USGS no campo place, e a regra
-- original transformava o título em região:
--   "2025 Kamchatka Peninsula, Russia Earthquake"  ->  "Russia Earthquake"
--   "2012 Wharton Basin Earthquake"                ->  "2012 Wharton Basin Earthquake"
-- Agora o ano inicial e o sufixo "Earthquake/Aftershock (Sequence)" saem antes
-- das demais regras, e os eventos já carregados são remapeados.

CREATE OR REPLACE FUNCTION core.parse_region(place text)
RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    WITH last_part AS (
        SELECT btrim(split_part(coalesce(place, ''), ',', -1)) AS part
    ),
    untitled AS (
        SELECT btrim(
            regexp_replace(
            regexp_replace(part,
                '^\d{4}\s+', ''),                                              -- "2012 ..."
                '\s*\m(earthquake|aftershock)s?(\s+sequence)?$', '', 'i')      -- "... Earthquake Sequence"
        ) AS part
        FROM last_part
    ),
    cleaned AS (
        SELECT btrim(
            regexp_replace(
            regexp_replace(
            regexp_replace(
            regexp_replace(part,
                '^\d+(\.\d+)?\s*km\s+[NSEW]{1,3}\s+of\s+', ''),
                '^(near|off) the ([a-z]+ )?coast of\s+', ''),
                '^((north|south|east|west)(east|west)? of( the)?|central|northern|southern|eastern|western)\s+', ''),
                '\s+region$', '')
        ) AS name
        FROM untitled
    )
    SELECT coalesce(a.region_name, nullif(upper(left(c.name, 1)) || substr(c.name, 2), ''), 'Unknown')
    FROM cleaned c
    LEFT JOIN core.region_alias a ON a.alias = c.name
$$;

-- Remapeia o catálogo existente. Cada place distinto é avaliado uma vez só.
CREATE TEMP TABLE region_remap ON COMMIT DROP AS
SELECT place, core.parse_region(place) AS region_name
FROM (SELECT DISTINCT place FROM core.earthquake) p;

INSERT INTO core.region (name)
SELECT DISTINCT region_name FROM region_remap ORDER BY 1
ON CONFLICT (name) DO NOTHING;

UPDATE core.earthquake e
SET region_id = r.region_id
FROM region_remap m
JOIN core.region r ON r.name = m.region_name
WHERE e.place = m.place
  AND e.region_id <> r.region_id;

DELETE FROM core.region r
WHERE NOT EXISTS (SELECT 1 FROM core.earthquake e WHERE e.region_id = r.region_id);

REFRESH MATERIALIZED VIEW mart.region_catalog;
