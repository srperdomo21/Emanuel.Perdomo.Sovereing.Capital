(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const client = () => window.pscSupabaseClient || window.supabase;

  function installUnifiedLogin() {
    const company = $('loginEmpresaSelect');
    const role = $('loginRolSelect');
    const person = $('loginNombreSelect');
    const zone = $('loginZonaSelect');
    const password = $('loginPassword');
    if (!password || !password.form) return;

    [company, role, person, zone].forEach((el) => {
      if (!el) return;
      const group = el.closest('.form-group') || el.parentElement;
      if (group) group.style.display = 'none';
      el.required = false;
    });

    const form = password.form;
    const passwordGroup = password.closest('.form-group') || password.parentElement;
    let username = $('pscPersonalUsername');
    if (!username) {
      const group = document.createElement('div');
      group.className = 'form-group';
      group.innerHTML = '<label for="pscPersonalUsername">Usuario</label><input id="pscPersonalUsername" name="username" type="text" required minlength="2" maxlength="80" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Escribe tu usuario" style="width:100%;box-sizing:border-box;margin:0;padding:12px 14px;border:1.5px solid #e2e8f0;border-radius:12px;font-size:.95rem;background:#f8fafc;color:#0f172a;">';
      if (passwordGroup) form.insertBefore(group, passwordGroup);
      else form.prepend(group);
      username = $('pscPersonalUsername');
    }

    const subtitle = document.querySelector('#loginScreen .login-subtitle');
    if (subtitle) subtitle.textContent = 'Acceso seguro · Escribe tu usuario y contraseña';
    const submit = $('btnEntrarLogin');
    if (submit) submit.textContent = 'Entrar al sistema';
  }

  function addOfficeShortcut() {
    document.querySelectorAll('nav').forEach((nav) => {
      if (nav.querySelector('.pscBtnAbrirOficina')) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pscBtnAbrirOficina solo-admin-emp';
      btn.textContent = '🔐 Aprobaciones y renovaciones';
      btn.style.cssText = 'display:none;width:100%;text-align:left;padding:10px;border:0;border-radius:8px;background:#172f50;color:#fff;margin-top:8px;cursor:pointer;';
      btn.onclick = () => window.pscAbrirAccesoOficina && window.pscAbrirAccesoOficina();
      nav.appendChild(btn);
    });
  }

  window.realizarLogin = async function (event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    const sb = client();
    const username = ($('pscPersonalUsername')?.value || '').trim();
    const pass = passwordValue();
    const legal = $('loginAceptaLegal');
    const button = $('btnEntrarLogin');

    if (!sb || !sb.auth || !sb.functions) {
      alert('La conexión segura no está disponible. Recarga el sistema e inténtalo de nuevo.');
      return;
    }
    if (legal && !legal.checked) {
      alert('Debes aceptar los Términos de Uso y el Aviso de Privacidad para continuar.');
      return;
    }
    if (!username || !pass) {
      alert('Escribe tu usuario y contraseña.');
      return;
    }

    if (button) { button.disabled = true; button.textContent = 'Verificando acceso…'; }

    try {
      const result = await sb.functions.invoke('psc-login-personal', {
        body: { username, password: pass }
      });
      if (result.error) {
        let detail = result.error.message || 'No se pudo verificar el acceso.';
        try {
          if (result.error.context && typeof result.error.context.json === 'function') {
            const payload = await result.error.context.json();
            detail = payload.error || detail;
          }
        } catch (_) {}
        throw new Error(detail);
      }
      const payload = result.data || {};
      if (!payload.access_token || !payload.refresh_token || !payload.profile) {
        throw new Error(payload.error || 'El servidor no devolvió una sesión válida.');
      }

      const sessionResult = await sb.auth.setSession({
        access_token: payload.access_token,
        refresh_token: payload.refresh_token
      });
      if (sessionResult.error) throw sessionResult.error;

      const p = payload.profile;
      const roleRaw = String(p.rol || '').toLowerCase();
      const role = roleRaw === 'superadmin' ? 'SuperAdmin' :
        roleRaw === 'administrador' ? 'admin' :
        roleRaw === 'empleado' ? 'empleado' :
        roleRaw === 'cobrador' ? 'cobrador' : '';

      if (!role) throw new Error('Tu cuenta no tiene un rol válido. Contacta al administrador.');

      window.empresaActual = p.empresa_nombre;
      window.empresaIdActual = p.empresa_id;
      window.rolUsuarioActual = role;
      window.nombreUsuarioActual = p.nombre || p.username;
      const zones = Array.isArray(p.zonas) ? p.zonas : [];
      window.zonaUsuarioActual = role === 'SuperAdmin' ? 'Todas las Zonas (Global)' :
        role === 'admin' ? 'Todas las Zonas (Oficina)' : (zones[0] || '');

      const company = {
        id: p.empresa_id, nombre: p.empresa_nombre, estado: p.estado,
        colorPrimario: p.color, color_primario: p.color, plan: p.plan
      };
      window.empresasGlobalesDB = Array.isArray(window.empresasGlobalesDB) ? window.empresasGlobalesDB : [];
      if (!window.empresasGlobalesDB.some(x => String(x.id) === String(company.id))) {
        window.empresasGlobalesDB.push(company);
      }
      if (typeof window.aplicarTemaEmpresa === 'function') window.aplicarTemaEmpresa(company);

      const localSession = {
        empresa_id: p.empresa_id, empresa_nombre: p.empresa_nombre,
        usuario: p.username, nombre: p.nombre, rol: role,
        usuario_id: p.usuario_id, zonas: zones, color: p.color, plan: p.plan
      };
      localStorage.setItem('psc_sesion', JSON.stringify(localSession));
      localStorage.setItem('psc_empresa_activa', p.empresa_nombre);
      localStorage.setItem('psc_sesion_activa', 'true');
      localStorage.setItem('psc_rol_activo', role);
      localStorage.setItem('psc_nombre_usuario', p.nombre || p.username);
      localStorage.setItem('psc_zona_usuario', window.zonaUsuarioActual);

      if (role === 'cobrador') {
        if (!zones.length) throw new Error('Tu cuenta no tiene una zona asignada. La oficina debe asignarte una zona antes de entrar.');
        window.loginPendiente2FA = {
          empresa: company, rol: 'cobrador', nombre: p.nombre || p.username, zona: zones[0]
        };
        if ($('lbl2FACobrador')) $('lbl2FACobrador').textContent = p.nombre || p.username;
        if ($('lbl2FAZona')) $('lbl2FAZona').textContent = zones[0];
        if (typeof window.solicitarCodigoJornada !== 'function') {
          throw new Error('No está disponible la verificación de jornada del cobrador.');
        }
        await window.solicitarCodigoJornada(p.nombre || p.username, zones[0]);
        if ($('loginScreen')) $('loginScreen').style.display = 'none';
        if ($('modal2FAJornada')) $('modal2FAJornada').style.display = 'flex';
      } else {
        if (typeof window.guardarSesionLocal === 'function') window.guardarSesionLocal();
        else {
          if ($('loginScreen')) $('loginScreen').style.display = 'none';
          if (typeof window.actualizarInterfazPorRol === 'function') window.actualizarInterfazPorRol();
          if (typeof window.sincronizarConNube === 'function') await window.sincronizarConNube();
        }
      }
      addOfficeShortcut();
      if (typeof window.actualizarInterfazPorRol === 'function') window.actualizarInterfazPorRol();
    } catch (error) {
      console.error('Inicio de sesión único PSC:', error);
      alert(error.message || 'No se pudo iniciar sesión.');
    } finally {
      if (button) { button.disabled = false; button.textContent = 'Entrar al sistema'; }
    }
  };

  function passwordValue() {
    return $('loginPassword')?.value || '';
  }

  // El panel reutiliza la sesión autenticada del usuario; no pide un segundo login.
  window.pscIngresarOficina = async function () {
    const sb = client();
    const message = $('pscOficinaMensaje');
    const show = (text) => { if (message) message.textContent = text; };
    try {
      if (!sb?.auth) throw new Error('No hay una sesión iniciada.');
      const user = await sb.auth.getUser();
      if (user.error || !user.data?.user) throw new Error('Inicia sesión primero con tu usuario de oficina.');
      const check = await sb.rpc('psc_personal_es_autorizado');
      if (check.error) throw check.error;
      if (check.data !== true) throw new Error('Tu cuenta no tiene permisos para aprobar cuentas ni renovaciones.');
      if ($('pscOficinaLogin')) $('pscOficinaLogin').style.display = 'none';
      if ($('pscOficinaContenido')) $('pscOficinaContenido').style.display = 'block';
      show('Sesión de oficina verificada.');
      await window.pscCargarSolicitudesCuenta();
      await window.pscCargarRenovaciones();
    } catch (error) {
      show(error.message || 'No se pudo validar el acceso de oficina.');
    }
  };

  window.abrirModalCambiarPassword = async function () {
    const next = prompt('Escribe tu nueva contraseña (mínimo 8 caracteres):');
    if (next === null) return;
    if (next.length < 8) { alert('La contraseña debe tener al menos 8 caracteres.'); return; }
    try {
      const sb = client();
      if (!sb?.auth) throw new Error('No hay conexión de autenticación.');
      const result = await sb.auth.updateUser({ password: next });
      if (result.error) throw result.error;
      alert('Contraseña actualizada correctamente. Usa la nueva contraseña en tu próximo acceso.');
    } catch (error) {
      alert(error.message || 'No se pudo actualizar la contraseña.');
    }
  };

  const originalOpenOffice = window.pscAbrirAccesoOficina;
  window.pscAbrirAccesoOficina = function () {
    if (typeof originalOpenOffice === 'function') originalOpenOffice();
    window.pscIngresarOficina();
  };

  function boot() {
    installUnifiedLogin();
    addOfficeShortcut();
    const officeLogin = $('pscOficinaLogin');
    if (officeLogin) {
      const intro = officeLogin.querySelector('p');
      if (intro) intro.textContent = 'Este panel utiliza la sesión segura que abriste en el inicio principal. Cierra este panel si necesitas cambiar de usuario.';
      ['pscOficinaEmail', 'pscOficinaPassword'].forEach((id) => {
        const input = $(id);
        if (input) {
          const label = input.previousElementSibling;
          if (label && label.tagName === 'LABEL') label.style.display = 'none';
          input.style.display = 'none';
        }
      });
      const buttons = officeLogin.querySelectorAll('button');
      if (buttons[1]) buttons[1].style.display = 'none';
      const register = $('pscOficinaRegistro');
      if (register) register.style.display = 'none';
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('load', boot);
})();