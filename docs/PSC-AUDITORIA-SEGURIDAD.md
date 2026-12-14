# Auditoría de seguridad y estado de datos — PSC

Fecha de revisión: 14 de diciembre de 2026. Revisión de solo lectura; no se ejecutaron cambios en producción.

## Estado de datos observado

- Usuarios internos: 2.
- Clientes: 8.
- Préstamos: 13.
- Cobros: 95.
- Cuentas de portal vinculadas: 0.
- Solicitudes de alta de cuenta de cliente: 0.
- Solicitudes de renovación: 0.

Los registros existentes se conservaron. La ausencia de solicitudes significa que aprobación y renovación todavía no tienen pruebas reales de extremo a extremo.

## Hallazgos críticos

### Tablas sin RLS

El asesor de seguridad de Supabase reportó 23 tablas públicas con RLS deshabilitado:

`zonas`, `seguimiento_gps`, `empresas`, `cobros`, `rutas`, `cobradores`, `empleados`, `notas`, `notificaciones`, `inversionistas`, `control_dia`, `config_2fa_empresa`, `ubicaciones_cobradores`, `recorridos_guardados`, `cuadres`, `gastos`, `auditoria`, `login_rate_limit`, `sesiones_app`, `app_clientes`, `app_prestamos`, `clientes` y `prestamos`.

Las tablas principales `clientes`, `prestamos`, `cobros`, `empresas`, `cobradores` y `empleados` conceden privilegios de lectura/escritura amplios a `anon` y `authenticated`. Sin RLS, la clave pública del frontend no limita las filas. Esto permite exposición o alteración de datos si la API está accesible.

### Tabla usuarios

`usuarios` tiene RLS habilitado, pero mantiene una política `ALL` para `public` con `USING true` y `WITH CHECK true`, además de lectura pública para `anon`. Por tanto, habilitar RLS por sí solo no la protege. Esta tabla contiene credenciales legacy y debe quedar inaccesible al cliente público; la autenticación debe pasar por la Edge Function y el acceso administrativo por funciones/policies específicas.

### Portal de clientes

Las tablas `cliente_portal_cuentas`, `psc_solicitudes_cuenta_cliente` y `solicitudes_renovacion_cliente` tienen políticas de acceso asociadas a `auth.uid()` y/o a personal autorizado por empresa. Las funciones de aprobación y resolución de renovaciones verifican empresa, estado pendiente y relación préstamo-cliente.

Sin embargo, `clientes`, `prestamos` y `cobros` siguen sin RLS. No se debe considerar privado el portal hasta añadir y probar políticas de lectura por cuenta vinculada que restrinjan al cliente a su propia ficha, préstamos y cobros.

## Secuencia recomendada de corrección

1. Respaldar y documentar operaciones actuales de oficina y cobradores.
2. Cerrar el acceso público a `usuarios` y retirar la política permisiva; mover la validación de login al servidor, después de comprobar el login único.
3. Crear helpers de autorización que validen `auth.uid()`, empresa, rol y zonas asignadas desde tablas confiables.
4. Añadir políticas separadas por tabla para oficina, cobradores y clientes. No usar una política global de `empresa_id` para todas las tablas.
5. Probar SELECT/INSERT/UPDATE/DELETE por rol, empresa y zona.
6. Activar RLS tabla por tabla, empezando por tablas de portal y después por módulos internos.
7. Verificar que guardar clientes, préstamos, cobros, recibos, rutas, GPS, cuadre y reportes sigue funcionando.
8. Ejecutar Supabase Security Advisors de nuevo y confirmar que no quedan tablas expuestas.

## No ejecutar a ciegas

No ejecutar el SQL genérico del asesor que solo habilita RLS en las 23 tablas: sin políticas compatibles bloquearía operaciones existentes. Tampoco mantener la política permisiva de `usuarios` como sustituto de autorización.

## Límite de esta auditoría

Este documento no es una migración y no modifica la base de datos. Las políticas concretas dependen de probar las rutas de acceso de cada rol y los filtros reales de zona del cobrador.
