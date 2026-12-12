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
let access,currentWeek=localStorage.getItem('tl.week')||'2026-12-07';
export const weekStart=()=>currentWeek;
export async function openRoom(w=currentWeek){
 const prevWeek=currentWeek;
 currentWeek=w;
 const link=new URLSearchParams(location.hash.slice(1));
 access=link.has('room')?{room:link.get('room'),token:link.get('key')}:JSON.parse(localStorage.getItem('tl.room.nomina1')||'null');
 try{
  if(access){
   try{const res=await action('read');localStorage.setItem('tl.week',currentWeek);return res}
   catch(e){if(link.has('room')||!e.message.includes('caducado'))throw e}
  }
  const data=await rpc('tl_new',{});
  access={room:data.room,token:data.key};localStorage.setItem('tl.room.nomina1',JSON.stringify(access));
  localStorage.setItem('tl.week',currentWeek);
  return currentWeek==='2026-12-07'?data:await action('read');
 }catch(e){currentWeek=prevWeek;throw e}
}
export const action=(op,args={})=>op==='plan'?rpc('tl_apply_plan',{...access,...args,week_start:currentWeek}):rpc(['employee','section'].includes(op)?'tl_manage':'tl_action',{...access,op,args,week_start:currentWeek});
export const classImage=(op,payload=null,person=null)=>rpc('tl_class_image',{...access,op,payload,person});
