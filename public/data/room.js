const base='https://zoggxswymreeeylhidss.supabase.co';
const apikey='sb_publishable_b2-kEE3_sriW2PIq3LGtdw_-0qYfzAy';
let session=JSON.parse(localStorage.getItem('tl.auth')||'null'),account=null,refreshing;
let currentWeek=localStorage.getItem('tl.week')||'2026-12-07';
export const weekStart=()=>currentWeek;
export const currentAccount=()=>account;
export const hasSession=()=>Boolean(session);
function persist(value){if(value&&!value.expires_at)value.expires_at=Math.floor(Date.now()/1000)+(value.expires_in||3600);session=value;if(value)localStorage.setItem('tl.auth',JSON.stringify(value));else localStorage.removeItem('tl.auth')}
export async function request(path,body,token,method='POST'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
 try{
 const r=await fetch(base+path,{method,signal:controller.signal,headers:{apikey,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:method==='GET'?undefined:JSON.stringify(body)});
 const data=r.status===204?null:await r.json();
 if(!r.ok)throw Error(r.status===429?'Demasiados intentos. Espera unos minutos.':data?.message||data?.error_description||'No se pudo completar la operación.');
 return data;
 }catch(e){if(controller.signal.aborted)throw Error('La conexión tardó demasiado. Vuelve a intentarlo.');throw e}finally{clearTimeout(timer)}
}
async function accessToken(){
 if(!session)throw Error('Inicia sesión para continuar.');
 if(session.expires_at>Date.now()/1000+60)return session.access_token;
 if(!refreshing)refreshing=request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token}).then(s=>{persist(s);return s.access_token}).catch(e=>{clearSession();throw e}).finally(()=>refreshing=null);
 return refreshing;
}
export function clearSession(){persist(null);account=null;window.dispatchEvent(new Event('tl-signed-out'))}
export async function signIn(username,password){
 const name=username.trim().toLowerCase();if(!/^[a-z0-9_]{3,24}$/.test(name))throw Error('Revisa tu usuario y contraseña.');
 let s;try{s=await request('/auth/v1/token?grant_type=password',{email:name+'@users.turnolisto.invalid',password})}catch(e){throw Error(e.message.includes('Demasiados')?e.message:'No se pudo iniciar sesión. Revisa tu usuario y contraseña.')}
 persist(s);sessionStorage.removeItem('tl.worker');
 try{account=await action('account');return account}catch(e){persist(null);throw e}
}
export async function signOut(){
 try{await request('/auth/v1/logout',{},await accessToken())}finally{clearSession()}
}
export async function openRoom(w=currentWeek){
 const previous=currentWeek;currentWeek=w;
 try{account=await action('account');const data=await action('read');localStorage.setItem('tl.week',w);return data}catch(e){currentWeek=previous;throw e}
}
export async function action(op,args={}){
 try{return await request('/rest/v1/rpc/tl_access',{op,args,week_start:currentWeek},await accessToken())}catch(e){if(e.message.includes('Cuenta sin acceso'))clearSession();throw e}
}
export const classImage=(op,payload=null,person=null)=>action('image',{op,payload,person});
export const manageUsers=async(op,args={})=>request('/functions/v1/accounts',{op,args},await accessToken());
export async function changePassword(oldPassword,password){
 if(password.length<10||password.length>72)throw Error('La contraseña debe tener entre 10 y 72 caracteres.');
 try{await request('/auth/v1/token?grant_type=password',{email:account.username+'@users.turnolisto.invalid',password:oldPassword})}catch{throw Error('La contraseña actual no coincide.')}
 await request('/auth/v1/user',{password},await accessToken(),'PUT');
 await signOut();
}
window.addEventListener('storage',e=>{if(e.key==='tl.auth'&&!e.newValue)clearSession()});