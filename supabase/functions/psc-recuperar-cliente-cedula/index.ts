import { createClient } from "npm:@supabase/supabase-js@2";
const cors=(origin:string|null)=>{const ok=new Set(["https://srperdomo21.github.io","capacitor://localhost","http://localhost","https://localhost","http://127.0.0.1"]);return {"Access-Control-Allow-Origin":origin&&ok.has(origin)?origin:"https://srperdomo21.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};};
const json=(body:unknown,status:number,h:Record<string,string>)=>new Response(JSON.stringify(body),{status,headers:{...h,"Content-Type":"application/json"}});
const digits=(v:unknown)=>String(v??"").replace(/[^0-9]/g,"");
Deno.serve(async(req:Request)=>{
 const h=cors(req.headers.get("origin"));
 if(req.method==="OPTIONS")return new Response("ok",{headers:h});
 if(req.method!=="POST")return json({error:"Método no permitido."},405,h);
 try{
  const url=Deno.env.get("SUPABASE_URL"),sk=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("SUPABASE_SECRET_KEY"),pk=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if(!url||!sk||!pk)throw new Error("Configuración incompleta.");
  const admin=createClient(url,sk,{auth:{persistSession:false,autoRefreshToken:false}}),auth=createClient(url,pk,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json(),cedula=digits(body?.cedula);
  if(cedula.length<9||cedula.length>11)return json({message:"Si la cuenta está aprobada, enviaremos instrucciones al correo registrado."},200,h);
  const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("recuperar-cliente|"+cedula+"|"+ip));
  const key="recover:"+Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
  const rate=await admin.rpc("psc_check_login_allowed",{p_key:key});if(rate.error)throw rate.error;
  if(rate.data?.ok===false)return json({message:"Si la cuenta está aprobada, enviaremos instrucciones al correo registrado."},200,h);
  const lookup=await admin.rpc("psc_resolver_cliente_auth_por_cedula",{p_cedula:cedula});
  if(!lookup.error&&lookup.data){
   const found=await admin.auth.admin.getUserById(lookup.data);
   if(!found.error&&found.data?.user?.email){
    const origin=req.headers.get("origin");
    const redirect=origin&&["https://srperdomo21.github.io","capacitor://localhost","http://localhost","https://localhost"].includes(origin)?origin:"https://srperdomo21.github.io";
    await auth.auth.resetPasswordForEmail(found.data.user.email,{redirectTo:redirect+"/"});
   }
  }
  await admin.rpc("psc_clear_login_attempts",{p_key:key});
  return json({message:"Si la cuenta está aprobada, enviaremos instrucciones al correo registrado. Revisa también spam."},200,h);
 }catch(e){console.error("psc-recuperar-cliente-cedula",e);return json({message:"No se pudo procesar la solicitud. Intenta más tarde."},200,h);}
});
