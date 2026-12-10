-- =============================================================================
-- NipoMapa · Paleta de alto contraste sobre el mapa claro (Positron)
-- Idempotente. El color vive sólo en las 5 ramas principales; las
-- subcategorías heredan el de su rama (color = null).
-- =============================================================================
begin;

update public.categories c
set color = v.color
from (values
  ('gastronomia',   '#D92D20'),  -- rojo bermellón
  ('tiendas',       '#0284C7'),  -- azul cobalto
  ('cultura',       '#7C3AED'),  -- violeta intenso
  ('naturaleza',    '#16A34A'),  -- verde esmeralda
  ('instituciones', '#D97706')   -- naranja ámbar
) as v(slug, color)
where c.slug = v.slug and c.color is distinct from v.color;

update public.categories set color = null
where parent_id is not null and color is not null;

commit;

select slug, name_es, color from public.categories where parent_id is null order by sort_order;
