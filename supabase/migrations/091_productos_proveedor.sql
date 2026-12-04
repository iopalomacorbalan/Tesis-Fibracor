-- 091_productos_proveedor.sql
-- Catálogo de productos de proveedores externos (ej. MASNET) sincronizado por API.
-- IMPORTANTE: es una tabla SEPARADA del inventario propio de FIBRACOR. Nunca se
-- mezcla con `inventario`. Acá vive el stock y el precio DEL PROVEEDOR.
-- Idempotente: se puede correr varias veces sin romper.

create table if not exists public.productos_proveedor (
  id                uuid primary key default gen_random_uuid(),
  -- Qué proveedor (texto libre por ahora; "MASNET"). Si más adelante se quiere
  -- enlazar a la tabla proveedores, se agrega un proveedor_id.
  proveedor         text not null,
  -- Código del producto EN EL PROVEEDOR (su SKU/código). Clave natural junto al proveedor.
  codigo_prov       text not null,
  descripcion       text not null,
  marca             text,
  categoria         text,
  -- Precio del proveedor y su moneda (puede venir en USD o ARS).
  precio            numeric,
  moneda            text default 'ARS',
  -- Stock informado por el proveedor (puede ser numérico o un indicador).
  stock_prov        numeric,
  -- Datos crudos extra que devuelva la API, por si hacen falta después.
  extra             jsonb,
  -- Control de sincronización.
  ultima_sync       timestamptz,
  activo            boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Un producto por proveedor+código.
  unique (proveedor, codigo_prov)
);

create index if not exists idx_prodprov_proveedor on public.productos_proveedor (proveedor);
create index if not exists idx_prodprov_desc on public.productos_proveedor using gin (to_tsvector('spanish', coalesce(descripcion,'')));
create index if not exists idx_prodprov_codigo on public.productos_proveedor (codigo_prov);

-- Registro de cada corrida de sincronización (para auditar y mostrar "última actualización").
create table if not exists public.sync_proveedor_log (
  id             uuid primary key default gen_random_uuid(),
  proveedor      text not null,
  inicio         timestamptz not null default now(),
  fin            timestamptz,
  ok             boolean,
  total_items    integer,
  nuevos         integer,
  actualizados   integer,
  mensaje        text
);

-- updated_at automático en productos_proveedor.
create or replace function public.touch_productos_proveedor()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_touch_productos_proveedor on public.productos_proveedor;
create trigger trg_touch_productos_proveedor
  before update on public.productos_proveedor
  for each row execute function public.touch_productos_proveedor();

-- ====== RLS ======
alter table public.productos_proveedor enable row level security;
alter table public.sync_proveedor_log  enable row level security;

-- Lectura: cualquier usuario autenticado puede ver el catálogo del proveedor.
drop policy if exists "Ver productos proveedor" on public.productos_proveedor;
create policy "Ver productos proveedor" on public.productos_proveedor
  for select using (auth.role() = 'authenticated');

drop policy if exists "Ver sync log" on public.sync_proveedor_log;
create policy "Ver sync log" on public.sync_proveedor_log
  for select using (auth.role() = 'authenticated');

-- La ESCRITURA la hace la Edge Function de sincronización con service_role,
-- que saltea RLS. No se abre escritura a usuarios normales (no deben editar
-- a mano el catálogo del proveedor).
