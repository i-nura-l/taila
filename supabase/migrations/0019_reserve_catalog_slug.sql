-- New site pages /catalog/ and /reset/ must not be taken as shop short links.
create or replace function private.reserved_slug(p text)
returns boolean language sql immutable set search_path to '' as $$
  select p in ('shop','shops','item','seller','admin','api','taila','login','search','about','help',
    'demo','www','app','my','reservations','privacy','wardrobe','looks','events','blog','profile',
    'favorites','favourites','signin','signup','account','settings','stats','_astro','assets','static',
    'catalog','catalogue','katalog','reset','invest','investors','manifest');
$$;
