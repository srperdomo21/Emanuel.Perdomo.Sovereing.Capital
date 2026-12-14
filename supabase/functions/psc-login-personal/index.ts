import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = (origin: string | null) => {
  const allowed = new Set([
    "https://srperdomo21.github.io",
    "capacitor://localhost",
    "http://localhost",
    "https://localhost",
    "http://127.0.0.1",
  ]);
  const chosen = origin && allowed.has(origin) ? origin : "https://srperdomo21.github.io";
  return {
    "Access-Control-Allow-Origin": chosen,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};

const normalize = (v: unknown) => String(v ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const slug = (v: string) => normalize(v).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

async function matchesPassword(plain: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  if (stored.startsWith("$2")) {
    try { return await bcrypt.compare(plain, stored); } catch { return false; }
  }
  // Compatibilidad con el verificador legacy: los valores que no son bcrypt
  // se comparaban literalmente. La validación ocurre únicamente en servidor.
  return stored === plain;
}

async function deriveAuthPassword(secret: string, username: string, role: string, empresaId: number, plain: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const message = new TextEncoder().encode(String(empresaId) + "|" + role + "|" + normalize(username) + "|" + plain);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const hex = Array.from(signature).map(x => x.toString(16).padStart(2, "0")).join("");
  return "PSC-" + hex;
}

Deno.serve(async (req: Request) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405, headers);

  const loginStarted = performance.now();
  const timings: Record<string, number> = {};
  const mark = (stage: string, started: number) => { timings[stage] = Math.round(performance.now() - started); };
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    if (!url || !serviceKey || !publicKey) throw new Error("Configuración de autenticación incompleta.");

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const publicAuth = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const body = await req.json();
    const username = String(body?.username ?? "").trim();
    const password = String(body?.password ?? "");
    if (username.length < 2 || username.length > 80 || password.length < 1 || password.length > 256) {
      return json({ error: "Usuario o contraseña incorrectos." }, 400, headers);
    }

    const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rateBytes = new TextEncoder().encode(normalize(username) + "|" + ip);
    const rateDigest = await crypto.subtle.digest("SHA-256", rateBytes);
    const rateKey = "personal:" + Array.from(new Uint8Array(rateDigest)).map(x => x.toString(16).padStart(2, "0")).join("");
    const rateStarted = performance.now();
    const check = await admin.rpc("psc_check_login_allowed", { p_key: rateKey });
    mark("rate_limit_check_ms", rateStarted);
    if (check.error) throw check.error;
    if (check.data?.ok === false) return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429, headers);

    let legacy: any = null;
    let pendingLegacy: any = null;

    // Búsqueda acotada por igualdad: nunca descargar tablas completas de personal.
    // Se consulta por usuario y nombre en paralelo y se conservan las reglas de prioridad.
    const lookupStarted = performance.now();
    // ilike con comodines escapados conserva la búsqueda sin distinguir mayúsculas,
    // pero obliga a que el valor completo coincida (no permite búsquedas parciales).
    const exactUsername = username.replace(/[\\%_]/g, "\\    const lookupStarted = performance.now();
    const [byUsername, byName] = await Promise.all([
      admin.from("usuarios")
        .select("id,nombre,usuario,password_hash,rol,zonas,cobradores_a_cargo,activo,empresa_id")
        .eq("activo", true).eq("usuario", username).limit(2),
      admin.from("usuarios")
        .select("id,nombre,usuario,password_hash,rol,zonas,cobradores_a_cargo,activo,empresa_id")
        .eq("activo", true).eq("nombre", username).limit(2),
    ]);");
    const [byUsername, byName] = await Promise.all([
      admin.from("usuarios")
        .select("id,nombre,usuario,password_hash,rol,zonas,cobradores_a_cargo,activo,empresa_id")
        .eq("activo", true).ilike("usuario", exactUsername).limit(2),
      admin.from("usuarios")
        .select("id,nombre,usuario,password_hash,rol,zonas,cobradores_a_cargo,activo,empresa_id")
        .eq("activo", true).ilike("nombre", exactUsername).limit(2),
    ]);
    if (byUsername.error) throw byUsername.error;
    if (byName.error) throw byName.error;
    const usersById = new Map<string, any>();
    for (const row of [...(byUsername.data || []), ...(byName.data || [])]) usersById.set(String(row.id), row);
    const userMatches = Array.from(usersById.values()).filter((x: any) =>
      normalize(x.usuario || x.nombre) === normalize(username) ||
      (normalize(x.nombre) === normalize(username) && ["superadmin", "administrador"].includes(normalize(x.rol)))
    );
    mark("lookup_usuarios_ms", lookupStarted);

    if (userMatches.length > 1) return json({ error: "El usuario no es único. Contacta al Super Admin." }, 409, headers);
    if (userMatches.length === 1) legacy = userMatches[0];

    if (!legacy) {
      const collectorsStarted = performance.now();
      const { data: collectors, error: collectorsErr } = await admin.from("cobradores")
        .select("id,nombre,password_hash,zonas,empresa_id")
        .ilike("nombre", exactUsername).limit(2);
      if (collectorsErr) throw collectorsErr;
      const matches = (collectors || []).filter((x: any) => normalize(x.nombre) === normalize(username));
      mark("lookup_cobradores_ms", collectorsStarted);
      if (matches.length > 1) return json({ error: "El usuario no es único. Contacta al Super Admin." }, 409, headers);
      if (matches.length === 1) {
        const c = matches[0];
        const zones = Array.isArray(c.zonas) ? c.zonas.map((z: unknown) => String(z)) : [];
        pendingLegacy = {
          nombre: c.nombre, usuario: c.nombre, password_hash: c.password_hash,
          rol: "cobrador", empresa_id: c.empresa_id, activo: true, zonas,
        };
        legacy = { ...pendingLegacy, id: null, cobradores_a_cargo: [] };
      }
    }

    if (!legacy) {
      const employeesStarted = performance.now();
      const { data: employees, error: employeesErr } = await admin.from("empleados")
        .select("id,nombre,password_hash,cobradoresAsignados,rutasAsignadas,empresa_id")
        .eq("nombre", username).limit(2);
      if (employeesErr) throw employeesErr;
      const matches = (employees || []).filter((x: any) => normalize(x.nombre) === normalize(username));
      mark("lookup_empleados_ms", employeesStarted);
      if (matches.length > 1) return json({ error: "El usuario no es único. Contacta al Super Admin." }, 409, headers);
      if (matches.length === 1) {
        const e = matches[0];
        const zones = Array.isArray(e.rutasAsignadas) ? e.rutasAsignadas.map((z: unknown) => String(z)) : [];
        const assigned = Array.isArray(e.cobradoresAsignados) ? e.cobradoresAsignados.map((z: unknown) => String(z)) : [];
        pendingLegacy = {
          nombre: e.nombre, usuario: e.nombre, password_hash: e.password_hash,
          rol: "empleado", empresa_id: e.empresa_id, activo: true,
          zonas, cobradores_a_cargo: assigned,
        };
        legacy = { ...pendingLegacy, id: null };
      }
    }

    if (!legacy || !legacy.empresa_id) {
      await admin.rpc("psc_register_failed_login", { p_key: rateKey });
      return json({ error: "Usuario o contraseña incorrectos." }, 401, headers);
    }

    const companyStarted = performance.now();
    const { data: company, error: companyErr } = await admin.from("empresas")
      .select("id,nombre,estado,colorPrimario,color_primario,plan,passwordAdmin,passwordSuperAdmin,password_hash")
      .eq("id", legacy.empresa_id).single();
    mark("company_lookup_ms", companyStarted);
    if (companyErr || !company) throw companyErr || new Error("Empresa no encontrada.");
    if (normalize(company.estado) === "bloqueada") return json({ error: "La empresa está bloqueada. Contacta a la oficina." }, 403, headers);

    const role = String(legacy.rol);
    const isSuper = role.toLowerCase() === "superadmin";
    const isAdmin = role.toLowerCase() === "administrador";
    const isCollector = role.toLowerCase() === "cobrador";
    const isEmployee = role.toLowerCase() === "empleado";
    if (!isSuper && !isAdmin && !isCollector && !isEmployee) {
      return json({ error: "Este usuario no tiene un rol válido." }, 403, headers);
    }

    const candidates = [legacy.password_hash];
    if (isSuper) candidates.push(company.passwordSuperAdmin, company.password_hash);
    if (isAdmin) candidates.push(company.passwordAdmin, company.password_hash);
    const passwordStarted = performance.now();
    let legacyPasswordOk = false;
    for (const candidate of candidates) {
      if (await matchesPassword(password, candidate)) { legacyPasswordOk = true; break; }
    }
    mark("password_verify_ms", passwordStarted);

    if (pendingLegacy) {
      // Nunca crear/migrar registros de personal antes de comprobar la contraseña legacy.
      if (!legacyPasswordOk) {
        await admin.rpc("psc_register_failed_login", { p_key: rateKey });
        return json({ error: "Usuario o contraseña incorrectos." }, 401, headers);
      }
      const { data: migrated, error: migrationError } = await admin.from("usuarios")
        .insert(pendingLegacy)
        .select("id,nombre,usuario,password_hash,rol,zonas,cobradores_a_cargo,activo,empresa_id")
        .single();
      if (migrationError) throw migrationError;
      legacy = migrated;
    }

    const mappingStarted = performance.now();
    const { data: mapping, error: mappingErr } = await admin.from("psc_personal_auth")
      .select("auth_user_id,legacy_usuario_id,empresa_id,rol,activo,auth_password_synced_at")
      .eq("legacy_usuario_id", legacy.id).maybeSingle();
    mark("auth_mapping_lookup_ms", mappingStarted);
    if (mappingErr) throw mappingErr;
    if (!mapping && !legacyPasswordOk) {
      await admin.rpc("psc_register_failed_login", { p_key: rateKey });
      return json({ error: "Usuario o contraseña incorrectos." }, 401, headers);
    }
    if (mapping && !mapping.activo) return json({ error: "Esta cuenta está desactivada." }, 403, headers);

    let authEmail = "";
    let authUserId = mapping?.auth_user_id || null;
    const derivedPassword = await deriveAuthPassword(serviceKey, username, role, legacy.empresa_id, password);
    let authPasswordForSignIn = password;

    if (mapping) {
      const { data: authData, error: authErr } = await admin.auth.admin.getUserById(authUserId);
      if (authErr || !authData?.user?.email) throw authErr || new Error("No se encontró la identidad de acceso.");
      authEmail = authData.user.email;
    } else {
      authEmail = "psc-" + legacy.empresa_id + "-" + role.toLowerCase() + "-" + slug(username) + "@login.perdomo.invalid";
      authPasswordForSignIn = derivedPassword;
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: authEmail, password: derivedPassword, email_confirm: true,
        user_metadata: { account_kind: "psc_personal" },
      });
      if (createErr) throw createErr;
      authUserId = created.user.id;
      const { error: linkErr } = await admin.from("psc_personal_auth").insert({
        auth_user_id: authUserId, legacy_usuario_id: legacy.id,
        empresa_id: legacy.empresa_id, rol: role, activo: true, auth_password_synced_at: new Date().toISOString(),
      });
      if (linkErr) {
        await admin.auth.admin.deleteUser(authUserId);
        throw linkErr;
      }
    }

    const authStarted = performance.now();
    let signed = await publicAuth.auth.signInWithPassword({ email: authEmail, password: authPasswordForSignIn });
    const needsOneTimePasswordSync = Boolean(mapping && !mapping.auth_password_synced_at);
    if (signed.error && needsOneTimePasswordSync && legacyPasswordOk) {
      const { error: resetErr } = await admin.auth.admin.updateUserById(authUserId, { password: derivedPassword });
      if (!resetErr) {
        authPasswordForSignIn = derivedPassword;
        await admin.from("psc_personal_auth").update({ auth_password_synced_at: new Date().toISOString() }).eq("auth_user_id", authUserId);
        signed = await publicAuth.auth.signInWithPassword({ email: authEmail, password: authPasswordForSignIn });
      }
    } else if (signed.error && mapping && mapping.auth_password_synced_at) {
      // Las claves legacy ya no pueden restablecer una contraseña moderna.
      // Se intenta el secreto derivado solo para cuentas migradas que aún no la cambiaron.
      authPasswordForSignIn = derivedPassword;
      signed = await publicAuth.auth.signInWithPassword({ email: authEmail, password: authPasswordForSignIn });
    } else if (!signed.error && needsOneTimePasswordSync) {
      await admin.from("psc_personal_auth").update({ auth_password_synced_at: new Date().toISOString() }).eq("auth_user_id", authUserId);
    }
    if (signed.error || !signed.data.session) {
      await admin.rpc("psc_register_failed_login", { p_key: rateKey });
      return json({ error: "No se pudo validar el acceso. Comprueba tu contraseña o contacta al Super Admin." }, 401, headers);
    }

    await admin.rpc("psc_clear_login_attempts", { p_key: rateKey });
    const zones = Array.isArray(legacy.zonas) ? legacy.zonas.map((z: unknown) => String(z)) : [];
    mark("supabase_auth_signin_total_ms", authStarted);
    const profile = {
      auth_user_id: authUserId, usuario_id: legacy.id, username: legacy.usuario || legacy.nombre,
      nombre: legacy.nombre, rol: role, empresa_id: company.id, empresa_nombre: company.nombre,
      estado: company.estado, color: company.colorPrimario || company.color_primario || "#1e3a8a",
      plan: company.plan || "premium", zonas: zones,
    };
    console.info("psc_login_timing", JSON.stringify({
      stages_ms: timings, total_ms: Math.round(performance.now() - loginStarted),
    }));
    return json({
      access_token: signed.data.session.access_token,
      refresh_token: signed.data.session.refresh_token,
      profile,
    }, 200, headers);
  } catch (error) {
    console.error("psc-login-personal:", JSON.stringify({
      stages_ms: timings, total_ms: Math.round(performance.now() - loginStarted),
      message: error instanceof Error ? error.message : "unknown",
    }));
    return json({ error: "No se pudo completar el inicio de sesión. Intenta nuevamente." }, 500, headers);
  }
});
