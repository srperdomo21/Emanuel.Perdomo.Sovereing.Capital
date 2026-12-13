-- Vincular la primera cuenta de oficina al usuario legacy Super Admin.
-- PASOS:
-- 1) Crear primero la cuenta Auth de oficina desde el botón "Crear acceso Auth de oficina" del sistema.
-- 2) Confirmar el correo desde el enlace recibido.
-- 3) Reemplazar el correo de ejemplo abajo por el correo confirmado y ejecutar en SQL Editor.
-- 4) Verificar que el INSERT agregó exactamente una fila. Nunca compartas la contraseña.
--
-- Este script no crea ni cambia contraseñas; solo enlaza la identidad Auth verificada
-- con el registro legacy Super Admin existente.

insert into public.psc_personal_auth(auth_user_id,legacy_usuario_id,empresa_id,rol,activo)
select au.id,u.id,u.empresa_id,'SuperAdmin',true
from auth.users au
join public.usuarios u on u.usuario='SR Perdomo' and u.rol='SuperAdmin' and u.activo=true
where lower(au.email)=lower('REEMPLAZAR_POR_CORREO_CONFIRMADO')
  and au.email_confirmed_at is not null
on conflict (auth_user_id) do update
set legacy_usuario_id=excluded.legacy_usuario_id,
    empresa_id=excluded.empresa_id,
    rol='SuperAdmin',
    activo=true;

-- Verificación:
select s.auth_user_id,au.email,s.legacy_usuario_id,u.usuario,s.empresa_id,s.rol,s.activo
from public.psc_personal_auth s
join auth.users au on au.id=s.auth_user_id
join public.usuarios u on u.id=s.legacy_usuario_id
where lower(au.email)=lower('REEMPLAZAR_POR_CORREO_CONFIRMADO');
