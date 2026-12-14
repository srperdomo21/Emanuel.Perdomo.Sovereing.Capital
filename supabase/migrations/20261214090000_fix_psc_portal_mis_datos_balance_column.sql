CREATE OR REPLACE FUNCTION public.psc_portal_mis_datos()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare v_cliente bigint; v_empresa bigint;
declare v_result jsonb;
begin
 select cliente_id,empresa_id into v_cliente,v_empresa
 from public.cliente_portal_cuentas
 where auth_user_id=(select auth.uid()) and activo=true;
 if v_cliente is null then raise exception 'Cuenta no aprobada o no vinculada'; end if;
 select jsonb_build_object(
   'prestamos',coalesce((
     select jsonb_agg(jsonb_build_object(
       'id',p.id,'monto',p.monto,'montoNeto',p."montoNeto",'tasa',p.tasa,
       'plazo',p.plazo,'numCuotas',p."numCuotas",'valorCuota',p."valorCuota",
       'totalPagar',p."totalPagar",'balancePendiente',p."balancePendiente",
       'fechaInicio',p."fechaInicio",'fechaTermino',p."fechaTermino",'estado',p.estado,
       'pagos',coalesce((select jsonb_agg(jsonb_build_object('monto',pc.monto_pagado,'fecha',pc.fecha_pago,'registradoPor',pc.registrado_por) order by pc.fecha_pago desc)
         from public.pagos_cobros pc where pc.prestamo_id=p.id),'[]'::jsonb),
       'movimientos',coalesce((select jsonb_agg(jsonb_build_object('monto',co.monto,'mora',co.mora,'balance',co."balanceRestante",'fecha',co.fecha,'tipo',co."tipoPago",'nota',co.nota) order by co.timestamp desc)
         from public.cobros co where co."prestamoId"=p.id and co.empresa_id=v_empresa),'[]'::jsonb)
     ) order by p.id desc)
     from public.prestamos p where p."clienteId"=v_cliente and p.empresa_id=v_empresa
   ),'[]'::jsonb)
 ) into v_result;
 return v_result;
end;
$function$;
