import {workerDirectory,loginWorker,showWorker} from './worker.js';
import {signIn,signOut,currentAccount,manageUsers,changePassword,action} from '../data/room.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function showLogin(onSuccess){
 document.body.classList.add('signed-out');document.body.classList.remove('worker-view');
 const app=document.querySelector('#app');
 document.querySelector('#identity').replaceChildren();
 app.innerHTML='<section class="login-panel panel"><img src="/icon.svg" width="46" height="46" alt=""><h1>Bienvenido a TurnoListo</h1><p>Elige cómo quieres entrar.</p><div class="login-switch" role="tablist" aria-label="Tipo de acceso"><button type="button" role="tab" id="manager-tab" aria-controls="manager-panel" aria-selected="true">Encargado</button><button type="button" role="tab" id="worker-tab" aria-controls="worker-panel" aria-selected="false" tabindex="-1">Empleado</button></div><section id="manager-panel" role="tabpanel" aria-labelledby="manager-tab"><form id="login"><label>Usuario<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="24"></label><label>Contraseña<input name="password" type="password" autocomplete="current-password" required maxlength="72"></label><button type="button" id="login-reveal" class="soft" aria-pressed="false">Mostrar contraseña</button><p id="login-status" role="status" aria-live="polite"></p><button type="submit">Iniciar sesión</button></form></section><section id="worker-panel" role="tabpanel" aria-labelledby="worker-tab" hidden><form id="worker-login"><label>Tu nombre<select name="person" required><option value="">Cargando empleados…</option></select></label><label>PIN de seis dígitos<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="off" required></label><p id="worker-login-status" role="status" aria-live="polite"></p><button type="submit">Entrar con PIN</button></form><p class="muted">Pide tu PIN al encargado.</p></section></section>';
 const form=app.querySelector('form'),status=app.querySelector('#login-status'),submit=form.querySelector('[type=submit]');
 form.querySelector('#login-reveal').onclick=e=>{const visible=form.password.type==='password';form.password.type=visible?'text':'password';e.currentTarget.textContent=visible?'Ocultar contraseña':'Mostrar contraseña';e.currentTarget.setAttribute('aria-pressed',String(visible))};
 form.onsubmit=async e=>{
 e.preventDefault();e.stopPropagation();if(submit.disabled)return;
 submit.disabled=true;submit.textContent='Ingresando…';status.textContent='Comprobando tus datos…';status.className='pending';
 try{await signIn(form.username.value,form.password.value);await onSuccess()}catch(e){status.textContent=e.message;form.password.value='';form.password.focus()}finally{submit.disabled=false;submit.textContent='Iniciar sesión';status.classList.remove('pending')}
 };
 const managerTab=app.querySelector('#manager-tab'),workerTab=app.querySelector('#worker-tab');
 const workerForm=app.querySelector('#worker-login'),workerStatus=app.querySelector('#worker-login-status');
 let loaded=false,loading=false;
 async function choose(worker){
 managerTab.setAttribute('aria-selected',String(!worker));workerTab.setAttribute('aria-selected',String(worker));
 managerTab.tabIndex=worker?-1:0;workerTab.tabIndex=worker?0:-1;
 app.querySelector('#manager-panel').hidden=worker;app.querySelector('#worker-panel').hidden=!worker;
 if(!worker||loaded||loading)return;
 loading=true;const submit=workerForm.querySelector('button');submit.disabled=true;workerStatus.textContent='Cargando empleados…';workerStatus.className='pending';
 try{const people=await workerDirectory();workerForm.person.innerHTML='<option value="">Selecciona tu nombre</option>'+people.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');loaded=true;workerStatus.textContent=people.length?'':'No hay accesos habilitados. Consulta al encargado.'}
 catch(e){workerStatus.textContent=e.message;const retry=document.createElement('button');retry.type='button';retry.textContent='Reintentar';retry.onclick=()=>{retry.remove();choose(true)};workerStatus.append(retry)}
 finally{loading=false;submit.disabled=false;workerStatus.classList.remove('pending')}
 }
 managerTab.onclick=()=>choose(false);workerTab.onclick=()=>choose(true);
 app.querySelector('.login-switch').onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const worker=e.key==='ArrowRight';choose(worker);(worker?workerTab:managerTab).focus()};
 workerForm.onsubmit=async e=>{
 e.preventDefault();e.stopPropagation();const submit=workerForm.querySelector('button');if(submit.disabled)return;
 submit.disabled=true;workerStatus.textContent='Comprobando PIN…';workerStatus.className='pending';
 try{await loginWorker(workerForm.person.value,workerForm.pin.value);await showWorker(()=>showLogin(onSuccess))}
 catch(e){workerStatus.textContent=e.message;workerForm.pin.value='';workerForm.pin.focus()}
 finally{submit.disabled=false;workerStatus.classList.remove('pending')}
 };
 form.username.focus();
}
const dialog=document.createElement('dialog');
dialog.id='account-modal';dialog.setAttribute('aria-labelledby','account-title');
document.body.append(dialog);
let working=false,accountOpener;
export function renderAccountButton(onUpdate){
 const user=currentAccount(),container=document.querySelector('#identity');
 if(!user)return container.replaceChildren();
 const button=document.createElement('button');button.type='button';button.className='soft account-trigger';
 button.textContent=user.username+' ▾';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','account-modal');button.setAttribute('aria-label','Gestionar cuenta de '+user.username);
 button.onclick=()=>openAccount(onUpdate);container.replaceChildren(button);
}
dialog.addEventListener('cancel',e=>{if(working)e.preventDefault()});
dialog.addEventListener('close',()=>{(accountOpener?.isConnected?accountOpener:document.querySelector('.account-trigger'))?.focus()});
dialog.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const list=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'));
 if(!list.length){e.preventDefault();dialog.querySelector('h2').focus();return}
 if(e.shiftKey&&document.activeElement===list[0]){e.preventDefault();list.at(-1).focus()}
 else if(!e.shiftKey&&document.activeElement===list.at(-1)){e.preventDefault();list[0].focus()}
});
export function openUserManagement(onUpdate){if(currentAccount()?.role==='admin')return openAccount(onUpdate,true)}
async function openAccount(onUpdate,usersOnly=false){
 const user=currentAccount();if(!user)return;accountOpener=document.activeElement;
 const passwordPanel='<section><h3>Mi contraseña</h3><form id="password-form"><label>Contraseña actual<input name="current" type="password" autocomplete="current-password" required></label><label>Nueva contraseña<input name="password" type="password" minlength="10" maxlength="72" autocomplete="new-password" required></label><label>Repetir nueva contraseña<input name="repeat" type="password" minlength="10" maxlength="72" autocomplete="new-password" required></label><button>Cambiar contraseña</button></form></section>';
 const usersPanel='<section class="account-users"><h3>Usuarios del local</h3><p>Los encargados administran los horarios. Los administradores también gestionan usuarios.</p><details><summary>Crear usuario</summary><form id="create-user"><label>Usuario<input name="username" pattern="[a-zA-Z0-9_]{3,24}" minlength="3" maxlength="24" autocomplete="off" autocapitalize="none" required></label><label>Contraseña inicial<input type="password" name="password" minlength="10" maxlength="72" autocomplete="new-password" required></label><label>Permisos<select name="role"><option value="manager">Encargado</option><option value="admin">Administrador</option></select></label><button>Crear usuario</button></form></details><div id="account-list"></div></section>';
 dialog.innerHTML='<header class="account-head"><div><h2 id="account-title" tabindex="-1">'+(usersOnly?'Usuarios encargados':esc(user.username))+'</h2><p>'+(usersOnly?'Gestiona las cuentas que administran el local.':user.role==='admin'?'Administrador':'Encargado')+'</p></div><button type="button" id="account-close" class="soft">Cerrar</button></header><p id="account-status" role="status" aria-live="polite"></p><div id="account-content">'+(usersOnly?usersPanel:passwordPanel+'<div class="actions"><button type="button" id="account-logout" class="soft">Cerrar sesión</button></div>')+'</div>';
 const status=dialog.querySelector('#account-status'),body=dialog.querySelector('#account-content'),close=dialog.querySelector('#account-close');
 async function task(message,fn){
 if(working)return;working=true;body.inert=true;close.disabled=true;status.textContent=message;status.className='pending';dialog.setAttribute('aria-busy','true');
 try{const result=await fn();if(result)status.textContent=result}catch(e){status.textContent=e.message}finally{working=false;body.inert=false;close.disabled=false;status.classList.remove('pending');dialog.removeAttribute('aria-busy');if(dialog.open){status.tabIndex=-1;status.focus()}}
 }
 async function loadUsers(){
 const users=await manageUsers('list'),list=dialog.querySelector('#account-list');
 list.innerHTML=users.map(u=>'<article class="account-user"><div class="line"><strong>'+esc(u.username)+'</strong><span class="pill">'+(u.role==='admin'?'Administrador':'Encargado')+' · '+(u.active?'Activo':'Desactivado')+'</span></div>'+(u.id===user.id?'<small>Tu cuenta</small>':'<div class="actions"><button type="button" class="soft" data-user-id="'+u.id+'" data-active="'+(!u.active)+'">'+(u.active?'Desactivar':'Activar')+'</button></div><details><summary>Restablecer contraseña</summary><form data-reset="'+u.id+'"><label>Nueva contraseña<input name="password" type="password" minlength="10" maxlength="72" autocomplete="new-password" required></label><button>Restablecer contraseña</button></form></details>')+'</article>').join('');
 list.onclick=e=>{const b=e.target.closest('[data-user-id]');if(!b)return;task('Actualizando acceso…',async()=>{await manageUsers('active',{id:b.dataset.userId,active:b.dataset.active==='true'});await loadUsers();return 'Acceso actualizado.'})};
 list.onsubmit=e=>{e.preventDefault();const f=e.target;task('Restableciendo contraseña…',async()=>{await manageUsers('reset',{id:f.dataset.reset,password:f.password.value});await loadUsers();return 'Contraseña restablecida.'})};
 }
 close.onclick=()=>dialog.close();
 dialog.querySelector('#account-logout')?.addEventListener('click',()=>task('Cerrando sesión…',async()=>{await signOut();dialog.close()}));
 dialog.querySelector('#password-form')?.addEventListener('submit',e=>{e.preventDefault();const f=e.target;if(f.password.value!==f.repeat.value){status.textContent='Las contraseñas nuevas no coinciden.';return}task('Actualizando contraseña…',async()=>{await changePassword(f.current.value,f.password.value);dialog.close()})});
 dialog.querySelector('#create-user')?.addEventListener('submit',e=>{e.preventDefault();const f=e.target;task('Creando usuario…',async()=>{await manageUsers('create',{username:f.username.value,password:f.password.value,role:f.elements.namedItem('role').value});f.reset();await loadUsers();return 'Usuario creado. Comparte sus datos de acceso con esa persona.'})});
 const legacy=localStorage.getItem('tl.room.nomina1');
 if(!usersOnly&&user.role==='admin'&&legacy){
 const details=document.createElement('details');details.innerHTML='<summary>Recuperar sala anterior</summary><p>Usa la sala guardada en este navegador como local compartido para todos los usuarios. La sala compartida actual se sustituirá.</p><button type="button" class="soft">Usar mi sala anterior</button>';
 body.append(details);details.querySelector('button').onclick=()=>task('Recuperando sala…',async()=>{let old;try{old=JSON.parse(legacy)}catch{throw Error('No se encontró una sala anterior válida.')}await action('adopt_room',old);await onUpdate();return 'Sala anterior recuperada para todo el local.'});
 }
 dialog.showModal();dialog.querySelector('h2').focus();
 if(usersOnly)await task('Cargando usuarios…',async()=>{await loadUsers();return 'Usuarios actualizados.'});
}