-- =============================================================================
-- NipoMapa · Clasificador OSM: términos de nombre como palabras completas
-- -----------------------------------------------------------------------------
-- «castella» coló «Café Castellano»: cada término de nombre, cocina o books sólo
-- cuenta como palabra entera, con plural opcional (manga ≠ mangar, soba ≠ sobado).
-- Mismo patrón POSIX que Overpass y que words() en scripts/lib/osm-rules.ts.
-- ESPEJO de categoryFor() en scripts/lib/osm-rules.ts: mismo orden de reglas.
-- No reclasifica nada. Requiere las migraciones anteriores. Idempotente.
-- =============================================================================
begin;

create or replace function public.osm_category_slug(tags jsonb)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when tags->>'office' = 'diplomatic' or tags->>'diplomatic' in ('embassy', 'consulate') then 'embajada-consulados'
    when tags->>'leisure' = 'garden' or tags->>'garden:type' = 'japanese' or tags->>'garden:style' = 'japanese' then 'jardines-japoneses'
    when tags->>'leisure' = 'park' then 'parques'
    when tags ? 'sport' or tags->>'leisure' in ('dojo', 'sports_centre') or tags->>'amenity' = 'dojo' then 'artes-marciales'
    -- «Centros y cultura»: museos, centros culturales, asociaciones y fundaciones.
    when tags->>'tourism' in ('museum', 'gallery')
      or tags->>'amenity' in ('arts_centre', 'community_centre', 'cultural_centre')
      or tags ? 'club' or tags->>'office' in ('association', 'ngo', 'foundation') then 'centros-culturales'
    when tags->>'shop' in ('anime', 'comics') then 'manga-anime'
    when tags->>'shop' in ('books', 'gift', 'stationery', 'art', 'craft') and coalesce(tags->>'name', '') ~* '(^|[^[:alnum:]])(manga|anime|otaku)(e?s)?([^[:alnum:]]|$)' then 'manga-anime'
    when tags->>'shop' = 'books' and coalesce(tags->>'books', '') ~* '(^|[^[:alnum:]])(comic|manga)(e?s)?([^[:alnum:]]|$)' then 'manga-anime'
    when tags->>'shop' = 'books' then 'librerias'
    -- shop=oriental|japanese (tienda de productos asiáticos/japoneses): con los supermercados.
    when tags->>'shop' in ('supermarket', 'convenience', 'grocery', 'food', 'oriental', 'japanese') then 'supermercados-asiaticos'
    when tags->>'shop' in ('pottery', 'stationery', 'craft', 'gift', 'art', 'houseware') then 'ceramica-papeleria'
    when tags->>'amenity' = 'karaoke_box' or tags->>'leisure' = 'karaoke_box'
      or (tags->>'amenity' in ('bar', 'pub', 'nightclub') and coalesce(tags->>'karaoke', '') ~ '^(yes|only)$') then 'karaoke'
    when tags->>'amenity' in ('restaurant', 'fast_food', 'cafe', 'ice_cream') or tags->>'shop' in ('confectionery', 'pastry', 'bakery', 'tea') then
      case
        -- «Matcha y dulces»: cafeterías, tés, pastelerías y heladerías japonesas.
        when tags->>'shop' in ('confectionery', 'pastry', 'bakery', 'tea') or tags->>'amenity' in ('cafe', 'ice_cream') then 'cafeterias-matcha'
        -- Cocina + nombre: «Ramen Kagura» sin cuisine=ramen también es ramen.
        when (coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', '')) ~* '(^|[^[:alnum:]])(ramen|udon|soba|noodle)(e?s)?([^[:alnum:]]|$)' then 'ramen'
        when (coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', '')) ~* '(^|[^[:alnum:]])(sushi)(e?s)?([^[:alnum:]]|$)' then 'sushi'
        when (coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', '')) ~* '(^|[^[:alnum:]])(izakaya|yakitori)(e?s)?([^[:alnum:]]|$)' then 'izakayas'
        else 'restaurantes-japoneses'
      end
    else null
  end
$$;
comment on function public.osm_category_slug(jsonb) is 'Clasifica etiquetas OSM en una subcategoría de NipoMapa. Mantener en sincronía con scripts/lib/osm-rules.ts.';

commit;
