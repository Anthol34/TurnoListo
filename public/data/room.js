const base='https://zoggxswymreeeylhidss.supabase.co/rest/v1/rpc/';
const apikey='sb_publishable_b2-kEE3_sriW2PIq3LGtdw_-0qYfzAy';
async function rpc(method,payload){
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),30000);
 try{const response=await fetch(base+method,{method:'POST',signal:controller.signal,headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 const data=await response.json();
 if(!response.ok)throw Error(data.message||'No se pudo conectar con Supabase');
 return data;
 }catch(e){if(controller.signal.aborted)throw Error('La conexión tardó demasiado. Actualiza para comprobar el resultado.');throw e}finally{clearTimeout(timeout)}
}
let access,currentWeek='current';
export const weekMode=()=>currentWeek;
export async function openRoom(week='current'){
 const link=new URLSearchParams(location.hash.slice(1));
 const storageKey=week==='next'?'tl.room.next1':'tl.room.nomina1';
 const prevAccess=access,prevWeek=currentWeek;
 let nextAccess=link.has('room')?{room:link.get('room'),token:link.get('key')}:JSON.parse(localStorage.getItem(storageKey)||'null');
 try{
  if(nextAccess){
   access=nextAccess;currentWeek=week;
   try{return await action('read')}catch(e){if(link.has('room')||!e.message.includes('caducado'))throw e}
  }
  let data;
  if(week==='next'){
   const baseAccess=JSON.parse(localStorage.getItem('tl.room.nomina1')||'null');
   if(!baseAccess)throw Error('Abre primero la semana actual.');
   data=await rpc('tl_next_week',baseAccess);
  }else{
   data=await rpc('tl_new',{});
  }
  access={room:data.room,token:data.key};currentWeek=week;localStorage.setItem(storageKey,JSON.stringify(access));
  return data;
 }catch(e){
  access=prevAccess;currentWeek=prevWeek;throw e;
 }
}
export const action=(op,args={})=>op==='plan'?rpc('tl_apply_plan',{...access,...args}):rpc(['employee','section'].includes(op)?'tl_manage':'tl_action',{...access,op,args});
export function workerLink(key){const url=new URL(location.href);url.hash=new URLSearchParams({room:access.room,key}).toString();return url.href}
export const classImage=(op,payload=null)=>rpc('tl_class_image',{...access,op,payload});
