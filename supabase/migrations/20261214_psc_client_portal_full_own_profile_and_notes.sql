-- Portal privado: ficha propia, préstamos, pagos, cobros y notas.
-- El vínculo se obtiene exclusivamente desde auth.uid(); el cliente no envía cliente_id.
create or replace function public.psc_portal_mis_datos()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $function$
declare
  v_cliente bigint;
  v_empresa bigint;
  v_result jsonb;
begin
  select cliente_id, empresa_id into v_cliente, v_empresa
  from public.cliente_portal_cuentas
  where auth_user_id = (select auth.uid()) and activo = true;

  if v_cliente is null or v_empresa is null then
    raise exception 'Cuenta no aprobada o no vinculada';
  end if;

  select jsonb_build_object(
    'cliente', (
      select jsonb_build_object(
        'id', c.id, 'empresa_id', c.empresa_id, 'nombre', c.nombre,
        'apodo', c.apodo, 'cedula', c.cedula, 'telefono', c.telefono,
        'provincia', c.provincia, 'ciudad', c.ciudad, 'sector', c.sector,
        'calle', c.calle, 'numCasa', c."numCasa", 'direccion', c.direccion,
        'zona', c.zona, 'foto', c.foto, 'firma', c.firma, 'estado', c.estado,
        'trabajo', c.trabajo, 'ingresos', c.ingresos
      )
      from public.clientes c
      where c.id = v_cliente and c.empresa_id = v_empresa
    ),
    'prestamos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'monto', p.monto, 'gastoCierre', p."gastoCierre",
        'montoNeto', p."montoNeto", 'tasa', p.tasa, 'plazo', p.plazo,
        'numCuotas', p."numCuotas", 'valorCuota', p."valorCuota",
        'totalPagar', p."totalPagar", 'balancePendiente', p."balancePendiente",
        'fechaInicio', p."fechaInicio", 'fechaTermino', p."fechaTermino",
        'estado', p.estado, 'firma', p.firma, 'fotoConfirmacion', p."fotoConfirmacion",
        'pagos', coalesce((
          select jsonb_agg(jsonb_build_object(
            'monto', pc.monto_pagado, 'fecha', pc.fecha_pago,
            'registradoPor', pc.registrado_por
          ) order by pc.fecha_pago desc)
          from public.pagos_cobros pc where pc.prestamo_id = p.id
        ), '[]'::jsonb),
        'movimientos', coalesce((
          select jsonb_agg(jsonb_build_object(
            'monto', co.monto, 'mora', co.mora, 'balance', co."balanceRestante",
            'fecha', co.fecha, 'tipo', co."tipoPago", 'nota', co.nota,
            'cobrador', co.cobrador
          ) order by co.timestamp desc)
          from public.cobros co
          where co."prestamoId" = p.id and co.empresa_id = v_empresa
        ), '[]'::jsonb),
        'notas', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', n.id, 'fecha', n.fecha, 'texto', n.texto
          ) order by n.id desc)
          from public.notas n
          where n."prestamoId" = p.id and n.empresa_id = v_empresa
        ), '[]'::jsonb)
      ) order by p.id desc)
      from public.prestamos p
      where p."clienteId" = v_cliente and p.empresa_id = v_empresa
    ), '[]'::jsonb)
  ) into v_result;

  return coalesce(v_result, jsonb_build_object('cliente', null, 'prestamos', '[]'::jsonb));
end;
$function$;

revoke all on function public.psc_portal_mis_datos() from public;
grant execute on function public.psc_portal_mis_datos() to authenticated;
