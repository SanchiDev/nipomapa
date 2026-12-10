-- =============================================================================
-- NipoMapa · map_places_geojson con ciudad y dirección para el buscador
-- -----------------------------------------------------------------------------
-- Añade a cada feature:
--   'm' = municipio (regions) o, si no hay, addr:city de la etiqueta OSM original
--   'a' = calle (address_street)
-- El buscador del mapa filtra en cliente por nombre, ciudad, subcategoría y
-- dirección sin acentos ni mayúsculas. Idempotente: se puede ejecutar varias veces.
-- =============================================================================
begin;

create or replace function public.map_places_geojson(p_category_slugs text[] default null)
returns jsonb
language sql stable
set search_path = ''
as $$
  with recursive tree as (
    select c.id, c.slug, c.slug as root_slug from public.categories c where c.parent_id is null
    union all
    select c.id, c.slug, t.root_slug from public.categories c join tree t on c.parent_id = t.id
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'id', p.id,
        'geometry', jsonb_build_object(
          'type', 'Point',
          'coordinates', jsonb_build_array(
            round(extensions.st_x(p.location::extensions.geometry)::numeric, 6),
            round(extensions.st_y(p.location::extensions.geometry)::numeric, 6))),
        'properties', jsonb_strip_nulls(jsonb_build_object(
          's', p.slug,
          'n', p.name,
          'c', t.slug,
          'r', t.root_slug,
          'm', coalesce(
                 r.name,
                 (select nullif(btrim(ps.raw ->> 'addr:city'), '') from public.place_sources ps
                   where ps.place_id = p.id and ps.raw ? 'addr:city'
                   order by ps.last_seen_at desc limit 1)),
          'a', nullif(btrim(p.address_street), ''),
          'f', coalesce(
                 (select left(fp.featured_type::text, 1) from public.featured_placements fp
                   where fp.place_id = p.id and fp.slot = 'map_pin' and fp.active_period @> now()
                   order by fp.priority desc limit 1),
                 left(p.featured_type::text, 1)),
          'v', case when p.is_verified then 1 end,
          'x', case when p.operational_status <> 'open' then 1 end))
      ) order by p.id), '[]'::jsonb))
  from public.places p
  join tree t on t.id = p.primary_category_id
  left join public.regions r on r.id = p.municipality_id
  where p.status = 'published'
    and p.operational_status <> 'permanently_closed'
    and (p_category_slugs is null or t.slug = any (p_category_slugs) or t.root_slug = any (p_category_slugs));
$$;
grant execute on function public.map_places_geojson(text[]) to anon, authenticated;

commit;

-- Comprobación: cuántos lugares quedan con ciudad y con dirección
select count(*) as lugares,
       count(f -> 'properties' -> 'm') as con_ciudad,
       count(f -> 'properties' -> 'a') as con_direccion
from jsonb_array_elements(public.map_places_geojson() -> 'features') f;
