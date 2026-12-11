-- =============================================================================
-- NipoMapa · map_places_geojson con provincia y código postal (buscador)
-- -----------------------------------------------------------------------------
-- Añade a cada punto:
--   'p' provincia: la del municipio enlazado (regions) o addr:province/addr:state de OSM.
--   'z' código postal: el de la ficha o addr:postcode de OSM. El navegador deduce
--       la provincia de sus 2 primeras cifras cuando falta 'p'.
-- Así «avila», «salamanca» o «madrid» encuentran sitios aunque no tengan municipio.
-- Idempotente: se puede ejecutar varias veces.
-- =============================================================================
begin;

create or replace function public.map_places_geojson(p_category_slugs text[] default null)
returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  with recursive tree as (
    select c.id, c.slug, c.slug as root_slug from public.categories c where c.parent_id is null
    union all
    select c.id, c.slug, t.root_slug from public.categories c join tree t on c.parent_id = t.id
  ),
  -- Ciudad, provincia y código postal de las etiquetas OSM originales (una pasada).
  osm_city as (
    select distinct on (ps.place_id) ps.place_id,
           nullif(btrim(ps.raw ->> 'addr:city'), '') as city,
           nullif(btrim(coalesce(ps.raw ->> 'addr:province', ps.raw ->> 'addr:state')), '') as province,
           substring(ps.raw ->> 'addr:postcode' from '^\s*([0-5][0-9]{4})') as postcode
    from public.place_sources ps
    where ps.raw ?| array['addr:city', 'addr:province', 'addr:state', 'addr:postcode']
    order by ps.place_id, ps.last_seen_at desc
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
          'm', coalesce(r.name, oc.city),
          'a', nullif(btrim(p.address_street), ''),
          -- Provincia: la del municipio enlazado o la etiqueta OSM. Si falta, el
          -- cliente la deduce del código postal ('z': sus 2 primeras cifras = provincia INE).
          'p', coalesce(rp.name, oc.province),
          'z', coalesce(p.address_postcode, oc.postcode),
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
  left join public.regions rp on rp.id = r.parent_id and rp.level = 'provincia'
  left join osm_city oc on oc.place_id = p.id
  where p.status = 'published'
    and p.operational_status <> 'permanently_closed'
    and (p_category_slugs is null or t.slug = any (p_category_slugs) or t.root_slug = any (p_category_slugs));
$$;

revoke execute on function public.map_places_geojson(text[]) from public;
grant execute on function public.map_places_geojson(text[]) to anon, authenticated;

commit;

-- Comprobación con el mismo rol que usa la web (debe devolver filas, no un error)
set role anon;
select count(*) as lugares,
       count(f -> 'properties' -> 'm') as con_ciudad,
       count(f -> 'properties' -> 'p') as con_provincia,
       count(f -> 'properties' -> 'z') as con_cp
from jsonb_array_elements(public.map_places_geojson() -> 'features') f;
reset role;
