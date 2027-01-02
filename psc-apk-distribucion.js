(function(){
'use strict';
const BUCKET='psc-apk-clientes', TTL=7*24*60*60;
function el(tag,attrs,txt){const n=document.createElement(tag);Object.keys(attrs||{}).forEach(k=>n.setAttribute(k,attrs[k]));if(txt!==undefined)n.textContent=txt;return n;}
async function start(){
 // No montar el acceso ni el panel mientras la pantalla de inicio de sesión esté visible.
 const login=document.getElementById('loginScreen');
 if(login){const cs=getComputedStyle(login);if(cs.display!=='none'&&cs.visibility!=='hidden'&&login.getAttribute('aria-hidden')!=='true'){setTimeout(start,900);return;}}
 const sb=window.pscSupabaseClient||window.supabase;
 if(!sb||!sb.auth||!sb.storage)return;
 const {data:{user}}=await sb.auth.getUser(); if(!user)return;
 const {data:admin,error}=await sb.from('psc_saas_admins').select('rol,activo').eq('auth_user_id',user.id).eq('activo',true).maybeSingle();
 if(error||!admin||!['propietario','soporte','superadmin','owner'].includes(String(admin.rol||'').toLowerCase()))return;
 // Reutilizar/eliminar cualquier botón anterior que haya quedado flotando por caché.
 const stale=document.getElementById('pscApkDistributionFab');
 if(stale)stale.remove();
 const staleFab=document.getElementById('pscApkDistributionFab');if(staleFab)staleFab.remove();
 const fab=el('button',{type:'button',id:'pscApkDistributionFab','aria-label':'Distribución de APK',class:'sidebar-btn'},'📦 Distribuir APK');
 fab.style.cssText='display:block!important;position:static!important;inset:auto!important;float:none!important;width:100%;box-sizing:border-box;margin:8px 0;background:#102b52;color:#fff;border:1px solid #d4af37;border-radius:10px;padding:12px 15px;font-weight:800;text-align:left;cursor:pointer;box-shadow:none';
 const distributionItems=document.getElementById('pscDistributionMenuItems');
 if(!distributionItems)return;
 distributionItems.appendChild(fab);
 const panel=el('section',{role:'dialog','aria-modal':'true','aria-label':'Distribución privada de aplicaciones'});
 panel.style.cssText='display:none;position:fixed;inset:5% 3%;z-index:99999;background:#fff;color:#172033;border:2px solid #c6a34a;border-radius:16px;padding:18px;overflow:auto;box-shadow:0 12px 50px #0008;font:14px Arial,sans-serif;max-width:620px;margin:auto;max-height:90vh';
 const title=el('h2',{},'Distribución privada de APK');title.style.cssText='margin:0 0 8px;font-size:21px';
 const close=el('button',{type:'button'},'Cerrar');close.style.cssText='float:right;padding:8px 12px';
 const info=el('p',{},'Sube el APK oficial y genera un enlace temporal para una financiera. El enlace caduca en 7 días.');
 const company=el('select',{});company.style.cssText='width:100%;padding:12px;margin:8px 0';
 const file=el('input',{type:'file',accept:'.apk,application/vnd.android.package-archive'});file.style.cssText='display:block;width:100%;padding:10px;margin:8px 0';
 const version=el('input',{type:'text',placeholder:'Versión (ej. 1.2.0)'});version.style.cssText='width:100%;padding:12px;margin:8px 0;box-sizing:border-box';
 const go=el('button',{type:'button'},'Subir APK y generar enlace');go.style.cssText='width:100%;padding:13px;background:#102b52;color:white;border:0;border-radius:9px;font-weight:bold;margin:8px 0';
 const status=el('p',{},'');status.setAttribute('aria-live','polite');
 const history=el('div',{});
 panel.append(close,title,info,el('label',{},'Financiera'),company,el('label',{},'Archivo APK'),file,version,go,status,el('hr',{}),el('h3',{},'Enlaces generados'),history);
 document.body.appendChild(panel);
 fab.onclick=()=>{panel.style.display='block';};close.onclick=()=>panel.style.display='none';
 const {data:companies,error:ce}=await sb.from('empresas').select('id,nombre').order('nombre');
 if(ce){status.textContent='No se pudieron cargar las financieras: '+ce.message;return;}
 (companies||[]).forEach(c=>company.appendChild(el('option',{value:String(c.id)},c.nombre+' (#'+c.id+')')));
 async function loadHistory(){
  history.replaceChildren();
  const {data,error}=await sb.from('psc_apk_distribuciones').select('id,empresa_id,nombre_archivo,version,enlace_expira_en,creado_en,activo').order('creado_en',{ascending:false}).limit(25);
  if(error){history.textContent='No se pudo cargar el historial: '+error.message;return;}
  (data||[]).forEach(row=>{const box=el('div',{});box.style.cssText='border:1px solid #ddd;border-radius:9px;padding:10px;margin:8px 0';
   const exp=new Date(row.enlace_expira_en);box.append(el('strong',{},(row.nombre_archivo||'APK')+' · '+(row.version||'sin versión')),el('p',{},'Empresa #'+row.empresa_id+' · vence '+exp.toLocaleString()));
   history.appendChild(box);
  });
  if(!data||!data.length)history.textContent='Todavía no hay enlaces generados.';
 }
 go.onclick=async()=>{
  const f=file.files&&file.files[0],cid=company.value;
  if(!cid){status.textContent='Selecciona una financiera.';return;}
  if(!f||!f.name.toLowerCase().endsWith('.apk')){status.textContent='Selecciona un archivo .apk válido.';return;}
  if(f.size>200*1024*1024){status.textContent='El APK supera el límite de 200 MB.';return;}
  go.disabled=true;status.textContent='Subiendo APK…';
  try{
   const safe=f.name.replace(/[^a-zA-Z0-9._-]/g,'_');
   const path='releases/'+cid+'/'+Date.now()+'-'+safe;
   const up=await sb.storage.from(BUCKET).upload(path,f,{contentType:'application/vnd.android.package-archive',upsert:false});
   if(up.error)throw up.error;
   const exp=new Date(Date.now()+TTL).toISOString();
   const ins=await sb.from('psc_apk_distribuciones').insert({empresa_id:Number(cid),nombre_archivo:f.name,storage_path:path,version:version.value.trim()||null,enlace_expira_en:exp}).select('id').single();
   if(ins.error){await sb.storage.from(BUCKET).remove([path]);throw ins.error;}
   const signed=await sb.storage.from(BUCKET).createSignedUrl(path,TTL,{download:f.name});
   if(signed.error)throw signed.error;
   const link=signed.data.signedUrl;
   status.replaceChildren(el('strong',{},'Enlace privado listo. Caduca el '+new Date(exp).toLocaleString()+'.'));
   const url=el('textarea',{});url.readOnly=true;url.value=link;url.style.cssText='width:100%;height:90px;margin:8px 0;box-sizing:border-box';status.appendChild(url);
   const copy=el('button',{type:'button'},'Copiar enlace');copy.onclick=async()=>{try{await navigator.clipboard.writeText(link);copy.textContent='Copiado';}catch(e){url.select();document.execCommand('copy');copy.textContent='Copiado';}};
   const wa=el('a',{href:'https://wa.me/?text='+encodeURIComponent('Aquí tienes el enlace privado para descargar e instalar la aplicación: '+link),target:'_blank',rel:'noopener'},'Compartir por WhatsApp');
   wa.style.cssText='display:inline-block;margin:8px;padding:10px;background:#128c4a;color:white;border-radius:8px;text-decoration:none';
   status.append(copy,wa);
   await loadHistory();
  }catch(e){status.textContent='Error: '+(e.message||String(e));}
  finally{go.disabled=false;}
 };
 await loadHistory();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(start,1500));else setTimeout(start,1500);
})();