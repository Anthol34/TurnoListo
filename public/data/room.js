const base='https://zoggxswymreeeylhidss.supabase.co/rest/v1/rpc/';
const apikey='sb_publishable_b2-kEE3_sriW2PIq3LGtdw_-0qYfzAy';
async function rpc(method,payload){
 const response=await fetch(base+method,{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 const data=await response.json();
 if(!response.ok)throw Error(data.message||'No se pudo conectar con Supabase');
 return data;
}
let access;
export async function openRoom(){
 const link=new URLSearchParams(location.hash.slice(1));
 access=link.has('room')?{room:link.get('room'),token:link.get('key')}:JSON.parse(localStorage.getItem('tl.room')||'null');
 if(access){try{return await action('read')}catch(e){if(link.has('room')||!e.message.includes('caducado'))throw e}}
 const data=await rpc('tl_new',{});access={room:data.room,token:data.key};localStorage.setItem('tl.room',JSON.stringify(access));return data;
}
export const action=(op,args={})=>rpc(['employee','section'].includes(op)?'tl_manage':'tl_action',{...access,op,args});
export function workerLink(key){const url=new URL(location.href);url.hash=new URLSearchParams({room:access.room,key}).toString();return url.href}


export const classImage=(op,payload=null)=>rpc('tl_class_image',{...access,op,payload});
