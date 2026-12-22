-- Habilita eventos Realtime para nuevas solicitudes de cuenta de cliente.
-- No modifica ni elimina registros existentes.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'psc_solicitudes_cuenta_cliente'
  ) then
    alter publication supabase_realtime add table public.psc_solicitudes_cuenta_cliente;
  end if;
end
$$;