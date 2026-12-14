# Validación previa a producción — PERDOMO SOVEREIGN CAPITAL

Este documento acompaña el PR de inicio de sesión único. No declara el sistema terminado: define las pruebas que deben pasar antes de integrar o desplegar cambios.

## Cambio incluido en esta rama

- Se versiona el código de la Edge Function `psc-login-personal`.
- Se difiere la creación/migración de registros de cobradores y empleados a `usuarios` hasta después de validar la contraseña legacy.
- Una contraseña incorrecta no debe crear una fila nueva de personal.
- No se despliega esta versión a Supabase desde este PR.

## Pruebas obligatorias de acceso

1. Super Admin existente: acceso correcto, rol y empresa correctos.
2. Administrador existente: acceso correcto y permisos limitados a su empresa.
3. Empleado: acceso correcto, rutas y cobradores asignados conservados.
4. Cobrador: acceso correcto, zona asignada y segundo factor de jornada obligatorio.
5. Contraseña incorrecta: rechazo, incremento del rate limit y cero filas nuevas en `usuarios`.
6. Usuario inexistente: rechazo genérico, sin revelar si existe.
7. Usuario duplicado entre empresas: rechazo seguro hasta resolver la unicidad.
8. Usuario desactivado y empresa bloqueada: acceso denegado.
9. Reingreso con sesión existente, cierre de sesión y recuperación de sesión.
10. Repetir pruebas desde GitHub Pages en Chrome Android y desde la APK Capacitor.

## Pruebas obligatorias del portal

- Registro Auth del cliente y confirmación de correo.
- Solicitud de vinculación a ficha por cédula.
- Búsqueda de coincidencias limitada a empresas autorizadas.
- Aprobación y rechazo por personal autorizado.
- Cliente solo consulta sus préstamos, cuotas, balances y cobros.
- Cliente no puede cambiar `cliente_id`, `empresa_id` ni `auth_user_id`.
- Solicitud de renovación y resolución por oficina.
- Cliente A no puede leer datos del cliente B ni de otra empresa.

## Seguridad RLS

No activar RLS masivamente sin políticas por tabla. El inventario actual reporta 23 tablas legacy sin RLS y permisos de API amplios. Las políticas deben basarse en empresa, rol y, para clientes, en la ficha vinculada a `auth.uid()`. La validación debe incluir SELECT, INSERT, UPDATE y DELETE con usuarios de cada rol.

## Condición de publicación

No integrar en `main`, desplegar Edge Functions ni activar nuevas políticas en producción hasta que:
- las pruebas anteriores pasen con cuentas reales;
- se confirme respaldo recuperable;
- cada política RLS tenga pruebas positivas y negativas;
- se compruebe que préstamos, cobros, recibos, GPS y asignaciones siguen funcionando.
