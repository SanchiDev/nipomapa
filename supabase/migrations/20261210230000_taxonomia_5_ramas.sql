-- =============================================================================
-- NipoMapa · Taxonomía definitiva en 5 ramas + reclasificación de lugares
-- Idempotente: se puede ejecutar varias veces. Ejecutar en el SQL editor de
-- Supabase (o `supabase db push`). Al final muestra un resumen por rama.
--
--   1. Gastronomía           (gastronomia)
--   2. Tiendas y Ocio        (tiendas)
--   3. Cultura y Tradición   (cultura)      ← incluye dojos y asociaciones
--   4. Jardines y Naturaleza (naturaleza)
--   5. Instituciones         (instituciones) ← sólo embajada y consulados
-- =============================================================================
begin;

-- 1. Ramas principales ---------------------------------------------------------
-- 'oficial' pasa a llamarse 'instituciones' (conserva id y lugares).
update public.categories set slug = 'instituciones'
where slug = 'oficial' and not exists (select 1 from public.categories where slug = 'instituciones');

insert into public.categories (slug, name_es, name_ja, color, icon, sort_order, parent_id, is_active)
values
  ('gastronomia',   'Gastronomía',           '食',   '#C8102E', 'gastronomia',   10, null, true),
  ('tiendas',       'Tiendas y Ocio',        '店',   '#1F4E79', 'tiendas',       20, null, true),
  ('cultura',       'Cultura y Tradición',   '文化', '#6B4C9A', 'cultura',       30, null, true),
  ('naturaleza',    'Jardines y Naturaleza', '庭園', '#3A7D44', 'naturaleza',    40, null, true),
  ('instituciones', 'Instituciones',         '公館', '#4A4A4A', 'instituciones', 50, null, true)
on conflict (slug) do update
  set name_es = excluded.name_es, name_ja = excluded.name_ja, color = excluded.color,
      icon = excluded.icon, sort_order = excluded.sort_order, parent_id = null, is_active = true;

-- 2. Renombrados de subcategorías (conservan id y lugares) ---------------------
update public.categories set slug = 'ceramica-papeleria'
where slug = 'artesania-japonesa' and not exists (select 1 from public.categories where slug = 'ceramica-papeleria');
update public.categories set slug = 'asociaciones'
where slug = 'organismos' and not exists (select 1 from public.categories where slug = 'asociaciones');

-- 3. Subcategorías con su rama correcta ----------------------------------------
insert into public.categories (slug, name_es, name_ja, sort_order, parent_id, is_active)
select v.slug, v.name_es, v.name_ja, v.sort_order, p.id, true
from (values
  ('gastronomia',   'restaurantes-japoneses',  'Restaurantes japoneses',       '日本料理',   1),
  ('gastronomia',   'ramen',                   'Ramen y fideos',               'ラーメン',   2),
  ('gastronomia',   'sushi',                   'Sushi',                        '寿司',       3),
  ('gastronomia',   'izakayas',                'Izakayas',                     '居酒屋',     4),
  ('gastronomia',   'cafeterias-matcha',       'Cafeterías y matcha',          'カフェ',     5),
  ('gastronomia',   'pastelerias-japonesas',   'Pastelerías japonesas',        '和菓子',     6),
  ('tiendas',       'manga-anime',             'Manga y anime',                '漫画・アニメ', 1),
  ('tiendas',       'supermercados-asiaticos', 'Supermercados asiáticos',      'アジア食品', 2),
  ('tiendas',       'librerias',               'Librerías',                    '書店',       3),
  ('tiendas',       'ceramica-papeleria',      'Cerámica, papelería y regalos', '工芸品',    4),
  ('cultura',       'museos',                  'Museos y colecciones',         '博物館',     1),
  ('cultura',       'centros-culturales',      'Centros culturales',           '文化センター', 2),
  ('cultura',       'asociaciones',            'Asociaciones y fundaciones',   '協会',       3),
  ('cultura',       'artes-marciales',         'Dojos y artes marciales',      '道場',       4),
  ('naturaleza',    'jardines-japoneses',      'Jardines japoneses',           '日本庭園',   1),
  ('naturaleza',    'parques',                 'Parques',                      '公園',       2),
  ('instituciones', 'embajada-consulados',     'Embajada y consulados',        '大使館・領事館', 1)
) as v(root, slug, name_es, name_ja, sort_order)
join public.categories p on p.slug = v.root
on conflict (slug) do update
  set name_es = excluded.name_es, name_ja = excluded.name_ja,
      sort_order = excluded.sort_order, parent_id = excluded.parent_id, is_active = true;

-- 4. Clasificador OSM (ESPEJO de categoryFor() en scripts/import-osm.ts) --------
create or replace function public.osm_category_slug(tags jsonb)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when tags->>'office' = 'diplomatic' then 'embajada-consulados'
    when tags->>'leisure' = 'garden' then 'jardines-japoneses'
    when tags->>'leisure' = 'park' then 'parques'
    when tags ? 'sport' or tags->>'leisure' in ('dojo', 'sports_centre') or tags->>'amenity' = 'dojo' then 'artes-marciales'
    when tags->>'tourism' in ('museum', 'gallery') then 'museos'
    when tags->>'amenity' in ('arts_centre', 'community_centre', 'cultural_centre') then 'centros-culturales'
    when tags ? 'club' or tags->>'office' in ('association', 'ngo', 'foundation') then 'asociaciones'
    when tags->>'shop' = 'anime' then 'manga-anime'
    when tags->>'shop' = 'books' and coalesce(tags->>'books', '') ~* '(comic|manga)' then 'manga-anime'
    when tags->>'shop' = 'books' then 'librerias'
    when tags->>'shop' in ('supermarket', 'convenience', 'grocery', 'food') then 'supermercados-asiaticos'
    when tags->>'shop' in ('pottery', 'stationery', 'craft', 'gift', 'art', 'houseware') then 'ceramica-papeleria'
    when tags->>'amenity' in ('restaurant', 'fast_food', 'cafe', 'ice_cream') or tags->>'shop' in ('confectionery', 'pastry', 'bakery', 'tea') then
      case
        when tags->>'shop' in ('confectionery', 'pastry', 'bakery') then 'pastelerias-japonesas'
        when tags->>'amenity' = 'cafe' or tags->>'shop' = 'tea' then 'cafeterias-matcha'
        when coalesce(tags->>'cuisine', '') ~* '(ramen|udon|soba|noodle)' then 'ramen'
        when coalesce(tags->>'cuisine', '') ~* 'sushi' then 'sushi'
        when coalesce(tags->>'cuisine', '') ~* '(izakaya|yakitori)' then 'izakayas'
        else 'restaurantes-japoneses'
      end
    else null
  end
$$;
comment on function public.osm_category_slug(jsonb) is 'Clasifica etiquetas OSM en una subcategoría de NipoMapa. Mantener en sincronía con scripts/import-osm.ts.';

-- 5. Reclasifica los lugares importados de OSM según sus etiquetas -------------
--    Los lugares sin etiquetas OSM (manuales) conservan su categoría.
with classified as (
  select distinct on (s.place_id) s.place_id, c.id as category_id
  from public.place_sources s
  join public.categories c on c.slug = public.osm_category_slug(s.raw)
  where s.source = 'osm' and s.raw is not null
  order by s.place_id, s.last_seen_at desc
)
update public.places p
set primary_category_id = cl.category_id
from classified cl
where p.id = cl.place_id and p.primary_category_id is distinct from cl.category_id;

-- Lugares que apuntan a una categoría raíz o desaparecida: se dejan en su raíz.
-- (No hay categorías huérfanas tras los pasos 1–3; esto es sólo por seguridad.)

-- 6. place_categories = categoría principal de cada lugar ----------------------
delete from public.place_categories pc
using public.places p
where pc.place_id = p.id and pc.category_id <> p.primary_category_id;
insert into public.place_categories (place_id, category_id)
select id, primary_category_id from public.places
on conflict do nothing;

-- 7. Desactiva categorías fuera de la taxonomía (no se borran: pueden tener lugares)
update public.categories set is_active = false
where slug not in (
  'gastronomia', 'tiendas', 'cultura', 'naturaleza', 'instituciones',
  'restaurantes-japoneses', 'ramen', 'sushi', 'izakayas', 'cafeterias-matcha', 'pastelerias-japonesas',
  'manga-anime', 'supermercados-asiaticos', 'librerias', 'ceramica-papeleria',
  'museos', 'centros-culturales', 'asociaciones', 'artes-marciales',
  'jardines-japoneses', 'parques', 'embajada-consulados'
);

-- 8. GeoJSON del mapa con la rama raíz ('r') calculada en la base -------------
--    El filtro del cliente usa 'r' directamente: no depende de reconstruir la
--    jerarquía en el navegador.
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
  where p.status = 'published'
    and p.operational_status <> 'permanently_closed'
    and (p_category_slugs is null or t.slug = any (p_category_slugs) or t.root_slug = any (p_category_slugs));
$$;
grant execute on function public.map_places_geojson(text[]) to anon, authenticated;

commit;

-- 9. Resumen (debe sumar el total de lugares publicados) ----------------------
with recursive tree as (
  select c.id, c.slug, c.name_es as rama from public.categories c where c.parent_id is null
  union all
  select c.id, c.slug, t.rama from public.categories c join tree t on c.parent_id = t.id
)
select t.rama, count(p.id) as lugares_publicados
from tree t
left join public.places p on p.primary_category_id = t.id and p.status = 'published'
group by t.rama
order by t.rama;
