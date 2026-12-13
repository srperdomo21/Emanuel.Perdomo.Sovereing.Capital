-- Sovereign Capital: base segura y aditiva del portal de clientes.
-- Aplicada en Supabase como migration cliente_portal_accounts_and_renewals.
-- No modifica filas de clientes, préstamos ni cobros existentes.

create table if not exists public.cliente_portal_cuentas (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  cliente_id bigint not null references public.clientes(id) on delete restrict,
  empresa_id bigint not null references public.empresas(id) on delete restrict,
  usuario_login text not null unique,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (cliente_id, empresa_id)
);

create index if not exists idx_cliente_portal_cuentas_cliente_empresa
  on public.cliente_portal_cuentas (cliente_id, empresa_id);

create table if not exists public.solicitudes_renovacion_cliente (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references public.cliente_portal_cuentas(id) on delete restrict,
  cliente_id bigint not null references public.clientes(id) on delete restrict,
  empresa_id bigint not null references public.empresas(id) on delete restrict,
  prestamo_id bigint not null references public.prestamos(id) on delete restrict,
  modalidad_solicitada text not null check (modalidad_solicitada in ('efectivo','transferencia')),
  modalidad_aprobada text check (modalidad_aprobada in ('efectivo','transferencia')),
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobada','rechazada')),
  nota_cliente text,
  nota_resolucion text,
  resuelto_por uuid references auth.users(id) on delete set null,
  creado_en timestamptz not null default now(),
  resuelto_en timestamptz
);

create index if not exists idx_solicitudes_renovacion_empresa_estado
  on public.solicitudes_renovacion_cliente (empresa_id, estado, creado_en desc);
create index if not exists idx_solicitudes_renovacion_cliente
  on public.solicitudes_renovacion_cliente (cliente_id, creado_en desc);
create unique index if not exists uq_renovacion_pendiente_por_prestamo
  on public.solicitudes_renovacion_cliente (prestamo_id)
  where estado = 'pendiente';

alter table public.cliente_portal_cuentas enable row level security;
alter table public.solicitudes_renovacion_cliente enable row level security;
revoke all on public.cliente_portal_cuentas from anon, authenticated;
revoke all on public.solicitudes_renovacion_cliente from anon, authenticated;
grant select on public.cliente_portal_cuentas to authenticated;
grant select, insert on public.solicitudes_renovacion_cliente to authenticated;

create policy cliente_ve_su_cuenta
  on public.cliente_portal_cuentas for select to authenticated
  using (auth_user_id = (select auth.uid()) and activo = true);

create policy cliente_ve_sus_solicitudes_renovacion
  on public.solicitudes_renovacion_cliente for select to authenticated
  using (exists (
    select 1 from public.cliente_portal_cuentas cpc
    where cpc.id = solicitudes_renovacion_cliente.cuenta_id
      and cpc.auth_user_id = (select auth.uid()) and cpc.activo = true
  ));

create policy cliente_crea_solicitud_propia
  on public.solicitudes_renovacion_cliente for insert to authenticated
  with check (
    estado = 'pendiente' and modalidad_aprobada is null
    and resuelto_por is null and resuelto_en is null
    and exists (
      select 1 from public.cliente_portal_cuentas cpc
      where cpc.id = solicitudes_renovacion_cliente.cuenta_id
        and cpc.auth_user_id = (select auth.uid())
        and cpc.cliente_id = solicitudes_renovacion_cliente.cliente_id
        and cpc.empresa_id = solicitudes_renovacion_cliente.empresa_id
        and cpc.activo = true
    )
    and exists (
      select 1 from public.prestamos p
      where p.id = solicitudes_renovacion_cliente.prestamo_id
        and p."clienteId" = solicitudes_renovacion_cliente.cliente_id
        and p.empresa_id = solicitudes_renovacion_cliente.empresa_id
    )
  );

-- Sin UPDATE/DELETE para el cliente: solo la oficina podrá resolver mediante
-- una operación de servidor autenticada y auditada.
