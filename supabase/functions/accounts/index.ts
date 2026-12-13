const base=Deno.env.get('SUPABASE_URL')!;
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type','Content-Type':'application/json'};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
async function backend(path:string,method='GET',body?:unknown,token=secret){
 const response=await fetch(base+path,{method,headers:{apikey:secret,Authorization:'Bearer '+token,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=response.status===204?null:await response.json();
 if(!response.ok)throw new Error(response.status===422?'El usuario ya existe o los datos no son válidos.':'No se pudo completar la operación.');
 return data;
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers});
 if(req.method!=='POST')return reply({message:'Método no permitido'},405);
 try{
 const token=req.headers.get('Authorization')?.replace(/^Bearer /i,'');
 if(!token)return reply({message:'Inicia sesión.'},401);
 const user=await backend('/auth/v1/user','GET',undefined,token);
 const own=(await backend('/rest/v1/tl_accounts?id=eq.'+user.id+'&select=id,role,active'))[0];
 if(!own?.active||own.role!=='admin')return reply({message:'Solo el administrador puede gestionar usuarios.'},403);
 const {op,args={}}=await req.json();
 if(op==='list')return reply(await backend('/rest/v1/tl_accounts?select=id,username,role,active,created_at&order=created_at'));
 if(op==='create'){
 const username=String(args.username||'').trim().toLowerCase(),password=String(args.password||''),role=args.role==='admin'?'admin':'manager';
 if(!/^[a-z0-9_]{3,24}$/.test(username)||password.length<10||password.length>72)return reply({message:'Usa un usuario de 3–24 letras, números o guion bajo y una contraseña de 10–72 caracteres.'},400);
 const created=await backend('/auth/v1/admin/users','POST',{email:username+'@users.turnolisto.invalid',password,email_confirm:true,user_metadata:{username}});
 try{await backend('/rest/v1/tl_accounts','POST',{id:created.id,username,role})}catch(e){await backend('/auth/v1/admin/users/'+created.id,'DELETE');throw e}
 return reply({ok:true});
 }
 if(!/^[0-9a-f-]{36}$/i.test(args.id||''))return reply({message:'Usuario inválido.'},400);
 if(args.id===user.id)return reply({message:'Gestiona tu propia contraseña desde Mi cuenta.'},400);
 const target=(await backend('/rest/v1/tl_accounts?id=eq.'+args.id+'&select=id'))[0];
 if(!target)return reply({message:'Usuario no encontrado.'},404);
 if(op==='active'){
 if(typeof args.active!=='boolean')return reply({message:'Estado inválido.'},400);
 await backend('/rest/v1/tl_accounts?id=eq.'+args.id,'PATCH',{active:args.active});
 return reply({ok:true});
 }
 if(op==='reset'){
 if(typeof args.password!=='string'||args.password.length<10||args.password.length>72)return reply({message:'La contraseña debe tener entre 10 y 72 caracteres.'},400);
 await backend('/auth/v1/admin/users/'+args.id,'PUT',{password:args.password});
 return reply({ok:true});
 }
 return reply({message:'Acción desconocida.'},400);
 }catch{return reply({message:'No se pudo completar la operación. Revisa los datos y si el usuario ya existe.'},400)}
});
