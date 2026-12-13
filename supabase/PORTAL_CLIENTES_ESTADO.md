# Portal privado de clientes — estado de implementación

## Código y base de datos
- `index.html`: registro de clientes, acceso Auth persistente, recuperación de contraseña, panel financiero del cliente, solicitud de renovación y panel de oficina.
- `psc_personal_auth`: vincula usuarios Supabase Auth con usuarios legacy autorizados.
- `psc_solicitudes_cuenta_cliente`: cola de solicitudes de registro; se crea automáticamente desde el trigger de `auth.users`.
- `psc_aprobar_cuenta_cliente`: la oficina solo puede aprobar si el correo está confirmado, el personal está autorizado, la cédula coincide exactamente con la ficha de la empresa y esa ficha no está ya vinculada.
- `psc_rechazar_cuenta_cliente`: rechazo auditado y limitado a solicitudes cuya cédula coincide con una ficha de una empresa autorizada.
- `psc_portal_mis_datos`: entrega préstamos, balances, cuotas, pagos y movimientos solo de la ficha enlazada al usuario Auth actual.
- `psc_resolver_renovacion_cliente`: aprobación/rechazo de renovaciones con modalidad y auditoría.
- Funciones RPC sensibles: ejecución revocada a `anon`; solo `authenticated`.

## Activación obligatoria antes de producción
La base consultada tenía 0 usuarios en `auth.users`, 0 vínculos de personal en `psc_personal_auth`, 0 cuentas de clientes y 0 solicitudes. Por tanto, las pantallas y funciones ya están preparadas, pero aún no existe una identidad Auth de oficina con la que probar el panel.

1. Desde el sistema, abrir **Portal / Aprobaciones** y crear el acceso Auth de oficina con el correo de la persona que administrará el sistema.
2. Confirmar ese correo.
3. Enlazarlo al usuario legacy Super Admin mediante `supabase/sql/psc_link_first_office_user.sql`, sustituyendo el correo de ejemplo. No se comparte ni se copia la contraseña.
4. Entrar al panel de oficina y comprobar que `psc_personal_es_autorizado` devuelve true.
5. Registrar una cuenta de cliente de prueba, confirmar su email, comprobar que la oficina ve la solicitud, buscar la ficha por cédula y aprobarla.
6. Verificar que el cliente solo ve sus propios préstamos y movimientos y puede enviar una renovación; la oficina la resuelve y queda auditada.

## Corte de seguridad de tablas antiguas
`supabase/sql/psc_legacy_rls_cutover.sql` contiene las políticas RLS y revocaciones para las tablas antiguas. **No se ejecuta todavía** porque el login de oficina heredado consulta tablas con la clave pública y no hay usuarios Auth de personal. Ejecutarlo antes de enlazar y migrar el acceso de oficina bloquearía el login antiguo y la operativa de cartera. El script tiene una barrera que exige al menos un usuario en `psc_personal_auth`.

No fusionar a `main` ni publicar el corte RLS hasta completar la prueba de acceso de oficina y verificar la compatibilidad de las operaciones de clientes, préstamos, cobros, GPS, caja, rutas y usuarios.
