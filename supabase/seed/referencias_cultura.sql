-- =============================================================================
-- NipoMapa · Espacios culturales y jardines japoneses de referencia
-- -----------------------------------------------------------------------------
-- Para pegar en el SQL Editor de Supabase (después de la migración
-- 20261211150000_cultura_dos_subcategorias.sql).
--
-- COORDENADAS APROXIMADAS (11/12/2026): OSM, Nominatim y Wikidata no estaban
-- disponibles, así que lat/lng son una estimación a partir de la dirección (no de
-- Google), con un margen de ~50-300 m según la fila (ver comentario «precisión»).
-- Por eso estos sitios entran con is_verified = false: corrígelos arrastrando el
-- punto en /admin o con OSM (clic derecho → «Mostrar dirección» → lat, lng) y
-- márcalos como verificados.
-- Una fila con lat/lng a NULL se salta.
--
-- Idempotente: se puede ejecutar varias veces.
--  · Si el sitio ya existe (por su clave, su slug o un lugar cercano con el mismo
--    nombre, p. ej. importado de OSM), lo completa en vez de duplicarlo y conserva
--    su ubicación.
--  · Respeta locked_fields (ediciones manuales) y fija la categoría curada.
--  · Quedan publicados; verificados sólo si la columna verificado es true.
-- Nombres, direcciones y webs: webs oficiales (ver columna fuente).
-- =============================================================================
do $$
declare
  r   record;
  pid uuid;
  cid smallint;
  pt  extensions.geography;
begin
  for r in
    select * from (values
      -- key, nombre, nombre_ja, subcategoría, dirección, CP, web, resumen, lat, lng, verificado, fuente
      -- Palacio de Cañete, tramo final de la calle Mayor hacia Bailén. Precisión media (~100 m).
      ('fundacion-japon-madrid', 'Fundación Japón Madrid', '国際交流基金マドリード日本文化センター', 'centros-culturales',
       'Calle Mayor 69 (Palacio de Cañete), 2.ª planta', '28013', 'https://www.fundacionjapon.es',
       'Centro de la Japan Foundation en España: biblioteca, cursos de japonés, cine, conferencias y exposiciones.',
       40.4153::float8, -3.7127::float8, false, 'https://www.jpf.go.jp/e/about/jfic/lib/link/madrid.html'),
      -- Mismo edificio que la Fundación Japón. Precisión media (~100 m).
      ('casa-asia-madrid', 'Casa Asia Madrid', null, 'centros-culturales',
       'Calle Mayor 69 (Palacio de Cañete)', '28013', 'https://www.casaasia.es',
       'Sede madrileña de Casa Asia, con programación cultural, educativa y de cine sobre Japón y Asia.',
       40.4153, -3.7127, false, 'https://www.casaasia.eu/donde-estamos/'),
      -- Raval, junto a la plaza de Joan Coromines (MACBA/CCCB). Precisión media (~100 m).
      ('casa-asia-barcelona', 'Casa Asia Barcelona', null, 'centros-culturales',
       'Carrer d''Elisabets 24 (Capella dels Infants Orfes)', '08001', 'https://www.casaasia.es',
       'Sede central de Casa Asia: exposiciones, ciclos, cursos y actividades sobre Japón y el resto de Asia.',
       41.3833, 2.1676, false, 'https://www.casaasia.eu/donde-estamos/'),
      -- Plaza de San Boal, al noroeste de la Plaza Mayor. Precisión media-baja (~150 m).
      ('centro-hispano-japones-salamanca', 'Centro Cultural Hispano Japonés (Universidad de Salamanca)', null, 'centros-culturales',
       'Plaza de San Boal 11-13 (Palacio de San Boal)', '37002', 'https://www.centrojapones.es',
       'Centro de la Universidad de Salamanca dedicado a Japón: cursos de lengua, biblioteca, exposiciones y su Semana Cultural.',
       40.9666, -5.6658, false, 'https://www.centrojapones.es'),
      -- Sin dirección oficial confirmada. Precisión BAJA (~300 m): revísalo primero.
      ('jardin-japones-alcobendas', 'Jardín Japonés de Alcobendas', null, 'jardines-japoneses',
       null, null, null,
       'Jardín de estilo japonés con estanques, puentes y pabellones.',
       40.5398, -3.6365, false, 'OpenStreetMap'),
      -- Junto al Planetario, avenida de Barañáin. Precisión media (~150 m).
      ('parque-yamaguchi-pamplona', 'Parque de Yamaguchi', null, 'jardines-japoneses',
       'Avenida de Barañáin 23', '31008', 'https://www.pamplona.es/turismo/parqueyamaguchi',
       'Parque de estilo japonés dedicado a la ciudad hermana de Yamaguchi, junto al Planetario y su Jardín de la Galaxia.',
       42.8069, -1.6609, false, 'https://www.pamplona.es/en/turismo/parqueyamaguchi')
    ) as v(key, name, name_ja, cat, address, postcode, website, summary, lat, lng, verificado, fuente)
  loop
    if r.lat is null or r.lng is null then
      raise notice 'Sin coordenadas, se salta: %', r.key;
      continue;
    end if;
    if r.lat not between 27 and 44.5 or r.lng not between -18.5 and 4.6 then
      raise exception 'Coordenadas fuera de España en %: ¿lat y lng al revés?', r.key;
    end if;

    cid := (select id from public.categories where slug = r.cat);
    if cid is null then
      raise exception 'Falta la categoría % (ejecuta antes las migraciones)', r.cat;
    end if;
    pt := extensions.st_setsrid(extensions.st_makepoint(r.lng, r.lat), 4326)::extensions.geography;

    -- ¿Ya existe? Por su clave, por su slug o por nombre cerca (60 m; 400 m si las coordenadas son aproximadas).
    pid := (select place_id from public.place_sources where source = 'manual' and external_id = 'referencia/' || r.key);
    if pid is null then
      pid := (select id from public.places where slug = r.key);
    end if;
    if pid is null then
      pid := (
        select p.id from public.places p
        where extensions.st_dwithin(p.location, pt, case when r.verificado then 60 else 400 end)
          and (public.normalize_text(p.name) like '%' || public.normalize_text(r.name) || '%'
               or public.normalize_text(r.name) like '%' || public.normalize_text(p.name) || '%')
        order by extensions.st_distance(p.location, pt)
        limit 1
      );
    end if;

    if pid is null then
      insert into public.places (slug, name, name_ja, summary_es, primary_category_id, location,
                                 address_street, address_postcode, website, status, operational_status,
                                 is_verified, locked_fields)
      values (r.key, r.name, r.name_ja, r.summary, cid, pt, r.address, r.postcode, r.website,
              'published', 'open', r.verificado, array['primary_category_id'])
      returning id into pid;
      raise notice 'Nuevo: %', r.key;
    else
      update public.places p set
        name                = case when 'name' = any (p.locked_fields) then p.name else r.name end,
        name_ja             = case when 'name_ja' = any (p.locked_fields) or r.name_ja is null then p.name_ja else r.name_ja end,
        summary_es          = coalesce(p.summary_es, r.summary),
        primary_category_id = case when 'primary_category_id' = any (p.locked_fields) then p.primary_category_id else cid end,
        -- Unas coordenadas aproximadas nunca sustituyen a las que ya tenía el lugar.
        location            = case when 'location' = any (p.locked_fields) or not r.verificado then p.location else pt end,
        address_street      = case when 'address_street' = any (p.locked_fields) or r.address is null then p.address_street else r.address end,
        address_postcode    = case when 'address_postcode' = any (p.locked_fields) or r.postcode is null then p.address_postcode else r.postcode end,
        website             = case when 'website' = any (p.locked_fields) or r.website is null then p.website else r.website end,
        status              = 'published',
        is_verified         = p.is_verified or r.verificado,
        locked_fields       = array(select distinct unnest(p.locked_fields || array['primary_category_id']))
      where p.id = pid;
      raise notice 'Actualizado: %', r.key;
    end if;

    -- Categoría efectiva (la fijada a mano manda).
    delete from public.place_categories pc
    using public.places p
    where pc.place_id = pid and p.id = pid and pc.category_id <> p.primary_category_id;
    insert into public.place_categories (place_id, category_id)
    select id, primary_category_id from public.places where id = pid
    on conflict do nothing;

    insert into public.place_sources (place_id, source, external_id, license, attribution, source_url, fields, raw, last_seen_at)
    values (pid, 'manual', 'referencia/' || r.key, 'propia', 'NipoMapa', coalesce(r.website, r.fuente),
            array['name', 'summary_es', 'primary_category_id', 'location', 'address_street', 'address_postcode', 'website'],
            jsonb_build_object('fuente', r.fuente, 'coordenadas', case when r.verificado then 'verificadas' else 'aproximadas' end), now())
    on conflict (source, external_id) do update
      set place_id = excluded.place_id, source_url = excluded.source_url, raw = excluded.raw, last_seen_at = now();
  end loop;
end $$;

-- Comprobación
select p.slug, p.name, c.slug as categoria, p.is_verified,
       round(extensions.st_y(p.location::extensions.geometry)::numeric, 5) as lat,
       round(extensions.st_x(p.location::extensions.geometry)::numeric, 5) as lng
from public.place_sources s
join public.places p on p.id = s.place_id
join public.categories c on c.id = p.primary_category_id
where s.source = 'manual' and s.external_id like 'referencia/%'
order by p.slug;
