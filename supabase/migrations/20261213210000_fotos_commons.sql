-- =============================================================================
-- Fotos libres de Wikimedia Commons (scripts/fetch-commons-images.ts)
--
-- Tabla aparte de media/place_media a propósito: media guarda claves de R2
-- (r2_key not null, sin URLs) y la portada de las fichas sale de cover_media_id.
-- Estas fotos no se copian a R2: se enlaza la miniatura de upload.wikimedia.org
-- (800 px) con su autor y su licencia, que hay que mostrar junto a la imagen.
-- Una fila por lugar (la mejor foto encontrada). El script la crea, la actualiza
-- o la borra si el archivo deja de existir o de tener licencia libre.
-- Las fichas todavía no la leen.
-- =============================================================================

create table public.place_commons_images (
  place_id        uuid primary key references public.places (id) on delete cascade,
  file_title      text not null check (file_title ~ '^File:'),
  thumb_url       text not null check (thumb_url ~ '^https://upload\.wikimedia\.org/'),
  width           integer check (width > 0),
  height          integer check (height > 0),
  author          text,                                   -- texto limpio, sin HTML
  license         text not null check (license ~ '^(CC0|Dominio público|CC BY( [0-9.]+)?|CC BY-SA( [0-9.]+)?)$'),
  license_url     text check (license_url is null or license_url ~ '^https?://'),
  description_url text not null check (description_url ~ '^https://commons\.wikimedia\.org/'),
  via             text not null check (via in ('wikimedia_commons', 'image', 'wikidata')),
  fetched_at      timestamptz not null default now(),
  -- CC BY y CC BY-SA obligan a citar al autor.
  check (author is not null or license in ('CC0', 'Dominio público'))
);
comment on table public.place_commons_images is
  'Foto libre de Wikimedia Commons por lugar (CC0, dominio público, CC BY, CC BY-SA). Mostrar siempre autor + licencia + enlace a description_url.';

alter table public.place_commons_images enable row level security;

create policy place_commons_images_read on public.place_commons_images for select to anon, authenticated
  using ((select public.is_staff()) or public.place_is_public(place_id));
create policy place_commons_images_write on public.place_commons_images for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
