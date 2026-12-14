-- PSC: limitar paneles de oficina y vincular solicitudes al único negocio activo.
ALTER TABLE public.psc_personal_auth ADD COLUMN IF NOT EXISTS auth_password_synced_at timestamptz;
-- No modifica datos históricos ni activa RLS en las tablas legacy.

CREATE OR REPLACE FUNCTION public.psc_es_personal_oficina(p_empresa_id bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.psc_personal_auth s
    WHERE s.auth_user_id = (SELECT auth.uid())
      AND s.empresa_id = p_empresa_id AND s.activo = true
      AND s.rol IN ('SuperAdmin', 'Administrador', 'empleado')
  );
$$;
REVOKE ALL ON FUNCTION public.psc_es_personal_oficina(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.psc_es_personal_oficina(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.psc_personal_es_autorizado()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.psc_personal_auth
    WHERE auth_user_id = (SELECT auth.uid()) AND activo = true
      AND rol IN ('SuperAdmin', 'Administrador', 'empleado')
  );
$$;
REVOKE ALL ON FUNCTION public.psc_personal_es_autorizado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.psc_personal_es_autorizado() TO authenticated;

-- En este momento existe una sola empresa activa. Si se crean más,
-- el registro de cliente se detendrá hasta añadir selección explícita de empresa.
CREATE OR REPLACE FUNCTION public.psc_registrar_solicitud_portal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  m jsonb;
  v_cedula text;
  v_usuario text;
  v_empresa_id bigint;
  v_empresa_count integer;
BEGIN
  m := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
  IF m->>'portal_tipo' = 'cliente' THEN
    v_cedula := regexp_replace(coalesce(m->>'cedula_solicitada', ''), '[^0-9]', '', 'g');
    v_usuario := left(trim(coalesce(m->>'usuario_login', '')), 40);
    IF length(v_cedula) < 9 OR length(v_usuario) < 4 THEN
      RAISE EXCEPTION 'Datos de registro de cliente incompletos';
    END IF;

    SELECT count(*), min(id) INTO v_empresa_count, v_empresa_id
    FROM public.empresas
    WHERE coalesce(activa, true) = true AND coalesce(estado, 'activa') <> 'bloqueada';

    IF v_empresa_count <> 1 THEN
      RAISE EXCEPTION 'No se pudo identificar una única empresa. Contacta a la oficina.';
    END IF;

    INSERT INTO public.psc_solicitudes_cuenta_cliente(
      auth_user_id, email, usuario_login, cedula_solicitada, empresa_id
    )
    VALUES (NEW.id, lower(NEW.email), v_usuario, v_cedula, v_empresa_id)
    ON CONFLICT (auth_user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.psc_oficina_buscar_clientes(p_solicitud_id uuid)
RETURNS TABLE(cliente_id bigint, empresa_id bigint, nombre text, apodo text, cedula text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE r public.psc_solicitudes_cuenta_cliente%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.psc_solicitudes_cuenta_cliente
  WHERE id = p_solicitud_id AND estado = 'pendiente';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no disponible'; END IF;
  IF r.empresa_id IS NULL OR NOT public.psc_es_personal_oficina(r.empresa_id) THEN
    RAISE EXCEPTION 'No tienes permiso para revisar esta solicitud';
  END IF;

  RETURN QUERY
  SELECT c.id, c.empresa_id, c.nombre, c.apodo, c.cedula
  FROM public.clientes c
  WHERE c.empresa_id = r.empresa_id
    AND regexp_replace(coalesce(c.cedula, ''), '[^0-9]', '', 'g') = r.cedula_solicitada
  ORDER BY c.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.psc_aprobar_cuenta_cliente(
  p_solicitud_id uuid, p_cliente_id bigint, p_nota text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  r public.psc_solicitudes_cuenta_cliente%ROWTYPE;
  c public.clientes%ROWTYPE;
  v_confirmed timestamptz;
  v_email text;
BEGIN
  SELECT * INTO r FROM public.psc_solicitudes_cuenta_cliente
  WHERE id = p_solicitud_id AND estado = 'pendiente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe o ya fue resuelta'; END IF;

  SELECT email_confirmed_at INTO v_confirmed FROM auth.users WHERE id = r.auth_user_id;
  IF v_confirmed IS NULL THEN RAISE EXCEPTION 'El cliente debe confirmar su correo antes de la aprobación'; END IF;

  SELECT * INTO c FROM public.clientes WHERE id = p_cliente_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ficha de cliente no encontrada'; END IF;
  IF r.empresa_id IS NULL OR c.empresa_id <> r.empresa_id THEN
    RAISE EXCEPTION 'La ficha no pertenece a la empresa de la solicitud';
  END IF;
  IF NOT public.psc_es_personal_oficina(c.empresa_id) THEN RAISE EXCEPTION 'No tienes permiso para esta empresa'; END IF;
  IF regexp_replace(coalesce(c.cedula, ''), '[^0-9]', '', 'g') <> r.cedula_solicitada THEN
    RAISE EXCEPTION 'La cédula no coincide con la ficha seleccionada';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cliente_portal_cuentas x WHERE x.cliente_id = c.id AND x.empresa_id = c.empresa_id) THEN
    RAISE EXCEPTION 'Esta ficha ya está vinculada a una cuenta';
  END IF;

  INSERT INTO public.cliente_portal_cuentas(auth_user_id, cliente_id, empresa_id, usuario_login, activo)
  VALUES (r.auth_user_id, c.id, c.empresa_id, r.usuario_login, true);

  UPDATE public.psc_solicitudes_cuenta_cliente
  SET estado = 'aprobada', cliente_id = c.id, empresa_id = c.empresa_id,
      revisado_por = (SELECT auth.uid()), nota_oficina = left(p_nota, 500), revisado_en = now()
  WHERE id = r.id;

  SELECT email INTO v_email FROM auth.users WHERE id = (SELECT auth.uid());
  INSERT INTO public.auditoria_logs(empresa_id, usuario, accion, tabla, detalles)
  VALUES (c.empresa_id, coalesce(v_email, 'personal Auth'), 'APROBAR_CUENTA_CLIENTE',
          'cliente_portal_cuentas', 'Solicitud=' || r.id::text || '; cliente_id=' || c.id::text);
  RETURN jsonb_build_object('ok', true, 'cliente_id', c.id, 'empresa_id', c.empresa_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.psc_rechazar_cuenta_cliente(
  p_solicitud_id uuid, p_nota text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE r public.psc_solicitudes_cuenta_cliente%ROWTYPE; v_email text;
BEGIN
  SELECT * INTO r FROM public.psc_solicitudes_cuenta_cliente
  WHERE id = p_solicitud_id AND estado = 'pendiente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe o ya fue resuelta'; END IF;
  IF r.empresa_id IS NULL OR NOT public.psc_es_personal_oficina(r.empresa_id) THEN
    RAISE EXCEPTION 'No tienes permiso para revisar esta solicitud';
  END IF;

  UPDATE public.psc_solicitudes_cuenta_cliente
  SET estado = 'rechazada', revisado_por = (SELECT auth.uid()),
      nota_oficina = left(p_nota, 500), revisado_en = now()
  WHERE id = r.id;

  SELECT email INTO v_email FROM auth.users WHERE id = (SELECT auth.uid());
  INSERT INTO public.auditoria_logs(empresa_id, usuario, accion, tabla, detalles)
  VALUES (r.empresa_id, coalesce(v_email, 'personal Auth'), 'RECHAZAR_CUENTA_CLIENTE',
          'psc_solicitudes_cuenta_cliente', 'Solicitud=' || r.id::text);
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.psc_resolver_renovacion_cliente(
  p_solicitud_id uuid, p_aprobar boolean,
  p_modalidad text DEFAULT NULL, p_nota text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE r public.solicitudes_renovacion_cliente%ROWTYPE; v_email text;
BEGIN
  SELECT * INTO r FROM public.solicitudes_renovacion_cliente
  WHERE id = p_solicitud_id AND estado = 'pendiente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe o ya fue resuelta'; END IF;
  IF NOT public.psc_es_personal_oficina(r.empresa_id) THEN RAISE EXCEPTION 'No tienes permiso para esta empresa'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.prestamos p
    WHERE p.id = r.prestamo_id AND p."clienteId" = r.cliente_id AND p.empresa_id = r.empresa_id
  ) THEN RAISE EXCEPTION 'El préstamo ya no coincide con el cliente y la empresa de la solicitud'; END IF;
  IF p_aprobar AND (p_modalidad IS NULL OR p_modalidad NOT IN ('efectivo', 'transferencia')) THEN
    RAISE EXCEPTION 'Selecciona efectivo o transferencia para aprobar';
  END IF;

  UPDATE public.solicitudes_renovacion_cliente
  SET estado = CASE WHEN p_aprobar THEN 'aprobada' ELSE 'rechazada' END,
      modalidad_aprobada = CASE WHEN p_aprobar THEN p_modalidad ELSE NULL END,
      nota_resolucion = left(p_nota, 500), resuelto_por = (SELECT auth.uid()), resuelto_en = now()
  WHERE id = r.id;

  SELECT email INTO v_email FROM auth.users WHERE id = (SELECT auth.uid());
  INSERT INTO public.auditoria_logs(empresa_id, usuario, accion, tabla, detalles)
  VALUES (r.empresa_id, coalesce(v_email, 'personal Auth'),
          CASE WHEN p_aprobar THEN 'APROBAR_RENOVACION' ELSE 'RECHAZAR_RENOVACION' END,
          'solicitudes_renovacion_cliente', 'Solicitud=' || r.id::text || '; prestamo_id=' || r.prestamo_id::text);
  RETURN jsonb_build_object('ok', true, 'estado', CASE WHEN p_aprobar THEN 'aprobada' ELSE 'rechazada' END);
END;
$$;

REVOKE ALL ON FUNCTION public.psc_oficina_buscar_clientes(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.psc_aprobar_cuenta_cliente(uuid, bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.psc_rechazar_cuenta_cliente(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.psc_resolver_renovacion_cliente(uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.psc_oficina_buscar_clientes(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.psc_aprobar_cuenta_cliente(uuid, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.psc_rechazar_cuenta_cliente(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.psc_resolver_renovacion_cliente(uuid, boolean, text, text) TO authenticated;

DROP POLICY IF EXISTS psc_oficina_ve_cuentas_clientes ON public.cliente_portal_cuentas;
CREATE POLICY psc_oficina_ve_cuentas_clientes ON public.cliente_portal_cuentas
FOR SELECT TO authenticated USING (public.psc_es_personal_oficina(empresa_id));

DROP POLICY IF EXISTS psc_oficina_ve_solicitudes_cuenta ON public.psc_solicitudes_cuenta_cliente;
CREATE POLICY psc_oficina_ve_solicitudes_cuenta ON public.psc_solicitudes_cuenta_cliente
FOR SELECT TO authenticated
USING (auth_user_id = (SELECT auth.uid()) OR public.psc_es_personal_oficina(empresa_id));

DROP POLICY IF EXISTS psc_oficina_ve_renovaciones_empresa ON public.solicitudes_renovacion_cliente;
CREATE POLICY psc_oficina_ve_renovaciones_empresa ON public.solicitudes_renovacion_cliente
FOR SELECT TO authenticated USING (public.psc_es_personal_oficina(empresa_id));
