-- Municipio de cada lugar a partir de los límites municipales del IGN.
--
-- Hasta ahora 'm' (municipio) del GeoJSON del mapa salía de regions (vacía) o de la
-- etiqueta addr:city de OSM, que falta en unos 2 de cada 3 sitios: el buscador no
-- encontraba municipios como Coria del Río o Alcobendas. Con la tabla regions cargada
-- (npm run import:municipios, datos IGN vía es-atlas) el trigger asigna el municipio
-- por geometría y map_places_geojson lo devuelve en 'm' y su provincia en 'p'.
--
-- Los polígonos vienen simplificados (~200 m): un sitio en la costa o junto a un
-- límite puede caer fuera de todos. Entonces se toma el municipio más cercano a
-- menos de ~3 km.

create or replace function public.municipality_at(p_location extensions.geography)
returns integer
language sql
stable
set search_path = ''
as $$
  select r.id
  from public.regions r
  where r.level = 'municipio'
    and r.geom is not null
    and extensions.st_dwithin(r.geom, p_location::extensions.geometry, 0.03)
  order by extensions.st_distance(r.geom, p_location::extensions.geometry)
  limit 1;
$$;

create or replace function public.tg_assign_municipality()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.location is not null and (tg_op = 'INSERT' or new.location is distinct from old.location or new.municipality_id is null) then
    new.municipality_id := coalesce(public.municipality_at(new.location), case when tg_op = 'UPDATE' then old.municipality_id end);
  end if;
  return new;
end $$;

-- Tras cargar o actualizar regions: centroide y caja de cada región, municipio de
-- todos los lugares y eventos, y recuentos. Solo service_role (scripts de importación).
create or replace function public.assign_municipalities()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.regions
     set centroid = extensions.st_pointonsurface(geom)::extensions.geography,
         bbox = extensions.box2d(geom)
   where geom is not null;

  update public.places p
     set municipality_id = m.id
    from (select pl.id as place_id, public.municipality_at(pl.location) as id
            from public.places pl where pl.location is not null) m
   where m.place_id = p.id and m.id is not null and p.municipality_id is distinct from m.id;
  get diagnostics v_count = row_count;

  update public.events e
     set municipality_id = public.municipality_at(e.location)
   where e.location is not null and e.municipality_id is distinct from public.municipality_at(e.location);

  perform public.refresh_region_counts();
  return v_count;
end $$;

revoke execute on function public.assign_municipalities() from public, anon, authenticated;
