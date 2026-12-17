import {request} from '../data/room.js';
import {days,clock,shiftLabel} from '../domain/week.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key='tl.worker';
export const hasWorkerSession=()=>Boolean(sessionStorage.getItem(key));
export const workerDirectory=()=>request('/rest/v1/rpc/tl_worker_directory',{});
export async function loginWorker(person,pin){
 const data=await request('/rest/v1/rpc/tl_worker_login',{person,pin});
 if(data.error)throw Error(data.error);
 sessionStorage.setItem(key,data.token);
}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function monday(date){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10)}
function offset(date,n){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const pretty=date=>new Date(date+'T12:00:00Z').toLocaleDateString('es',{weekday:'long',day:'numeric',month:'short',timeZone:'UTC'});
function timeOpts(from,to,sel){
 const out=[];
 for(let h=from;h<=to;h+=0.5)out.push(`<option value="${h}" ${Number(sel)===h?'selected':''}>${clock(h)}</option>`);
 return out.join('');
}
async function access(op,args={}){
 return request('/rest/v1/rpc/tl_worker_access',{session_token:sessionStorage.getItem(key),op,args});
}
export async function showWorker(onExit){
 const root=document.querySelector('#app'),identity=document.querySelector('#identity');
 document.body.classList.remove('signed-out');document.body.classList.add('worker-view');
 let week=monday(today()),data,busy=false;
 const exit=async()=>{if(logout.disabled)return;logout.disabled=true;logout.textContent='Saliendo…';try{await access('logout')}catch{}finally{sessionStorage.removeItem(key);document.body.classList.remove('worker-view');identity.replaceChildren();onExit()}};
 identity.replaceChildren();
 const logout=document.createElement('button');logout.type='button';logout.className='soft account-trigger';logout.textContent='Cerrar sesión';logout.onclick=exit;identity.append(logout);
 async function run(op,args={},nextWeek=week){
  if(busy)return;busy=true;root.inert=true;
  const trigger=document.activeElement?.closest('button'),label=trigger?.textContent;
  if(trigger){trigger.disabled=true;trigger.textContent='Procesando…'}
  const status=root.querySelector('#worker-status');if(status){status.textContent='Guardando…';status.classList.add('pending')}
  try{data=await access(op,{...args,week_start:nextWeek});week=nextWeek;render(op==='read'?'Horario actualizado.':'Solicitud actualizada.')}
  catch(e){if(e.message.includes('venció')){sessionStorage.removeItem(key);document.body.classList.remove('worker-view');onExit();return}if(status){status.textContent=e.message;status.classList.remove('pending')}else throw e}
  finally{busy=false;root.inert=false;if(trigger?.isConnected){trigger.disabled=false;trigger.textContent=label}}
 }
 function render(message=''){
  const labels={pending:'Pendiente de revisión',covering:'Buscando relevo',approved:'Permiso aprobado',denied:'Permiso denegado',cancelled:'Solicitud retirada'};
  root.innerHTML='<section class="worker-intro"><h1>Hola, '+esc(data.employee.name)+'</h1><p>Consulta tus turnos y solicita permisos de uno o varios días (día completo o franja horaria).</p></section><p id="worker-status" role="status" aria-live="polite">'+esc(message)+'</p><section class="panel"><h2>Solicitar permiso</h2><form id="worker-leave"><div class="filters"><label>Desde<input type="date" name="day" min="'+today()+'" max="'+offset(today(),365)+'" value="'+today()+'" required></label><label>Hasta<input type="date" name="end_day" min="'+today()+'" max="'+offset(today(),365)+'" value="'+today()+'" required></label><label>Tipo<select name="kind"><option value="full">Todo el día</option><option value="range">Por horario</option></select></label><label data-range hidden>Entrada<select name="a">'+timeOpts(6,23.5,8)+'</select></label><label data-range hidden>Salida<select name="b">'+timeOpts(6.5,24,12)+'</select></label><label>Motivo (opcional)<textarea name="reason" maxlength="300" rows="2" placeholder="Ej. Cita médica, viaje familiar, exámenes…"></textarea></label></div><button>Enviar solicitud</button></form><p class="muted">Si eliges varias fechas seguidas, se registrarán todos los días del rango para que el encargado reacomode la semana.</p></section><section class="panel"><h2>Mis solicitudes</h2>'+[...data.requests].sort((a,b)=>b.day.localeCompare(a.day)).map(r=>{const span=r.a!=null?`${clock(Number(r.a))}–${clock(Number(r.b))}`:'Todo el día';return '<article class="worker-request"><div class="line"><strong>'+pretty(r.day)+' · '+span+'</strong><span class="pill '+(r.state==='pending'||r.state==='covering'?'warm':'')+'">'+labels[r.state]+'</span></div>'+(r.reason?'<p>'+esc(r.reason)+'</p>':'')+(r.state==='pending'?'<button type="button" class="soft" data-worker-cancel="'+r.id+'">Retirar día</button>':'')+'</article>'}).join('')+(data.requests.length?'':'<p>Aún no has solicitado permisos.</p>')+'</section><section class="panel"><div class="line"><h2>Mis turnos</h2><div class="week-nav"><button type="button" class="soft" data-worker-week="-7" aria-label="Semana anterior">‹</button><span>'+pretty(week)+' – '+pretty(offset(week,6))+'</span><button type="button" class="soft" data-worker-week="7" aria-label="Semana siguiente">›</button></div></div>'+data.shifts.map(t=>'<div class="row line"><span><strong>'+days[t.d]+'</strong> · '+esc(t.sec)+'</span><span>'+esc(shiftLabel(t))+'</span></div>').join('')+(data.shifts.length?'':'<p>Sin turnos asignados en esta semana.</p>')+'</section>'+(data.offers.length?'<section class="panel"><h2>¿Puedes cubrir estos turnos?</h2>'+data.offers.map(t=>'<div class="worker-request"><strong>'+days[t.d]+' · '+clock(t.a)+'–'+clock(t.b)+'</strong><p>'+esc(t.sec)+'</p><div class="actions"><button data-worker-offer="'+esc(t.id)+'" data-response="accept">Acepto cubrirlo</button><button class="soft" data-worker-offer="'+esc(t.id)+'" data-response="decline">No puedo cubrirlo</button></div></div>').join('')+'</section>':'')+'<button type="button" class="soft" data-worker-refresh>Actualizar</button>';
  const form=root.querySelector('#worker-leave');
  const toggleRange=()=>{const isRange=form.kind.value==='range';form.querySelectorAll('[data-range]').forEach(el=>el.hidden=!isRange)};
  const startInp=form.elements.namedItem('day'),endInp=form.elements.namedItem('end_day');
  startInp.onchange=()=>{endInp.min=startInp.value;if(endInp.value<startInp.value)endInp.value=startInp.value};
  form.kind.onchange=toggleRange;toggleRange();
  form.onsubmit=e=>{
   e.preventDefault();e.stopPropagation();
   const isRange=form.kind.value==='range';
   const a=isRange?Number(form.a.value):null,b=isRange?Number(form.b.value):null;
   if(endInp.value<startInp.value){const st=root.querySelector('#worker-status');if(st)st.textContent='La fecha final debe ser igual o posterior a la inicial.';return}
   if(isRange&&b<=a){const st=root.querySelector('#worker-status');if(st)st.textContent='La hora de fin debe ser posterior a la de inicio.';return}
   run('leave',{day:startInp.value,end_day:endInp.value,a,b,reason:form.reason.value});
  };
  root.querySelectorAll('[data-worker-week]').forEach(b=>b.onclick=()=>run('read',{},offset(week,Number(b.dataset.workerWeek))));
  root.querySelectorAll('[data-worker-cancel]').forEach(b=>b.onclick=()=>run('cancel',{id:b.dataset.workerCancel}));
  root.querySelectorAll('[data-worker-offer]').forEach(b=>b.onclick=()=>run(b.dataset.response,{shift:b.dataset.workerOffer}));
  root.querySelector('[data-worker-refresh]').onclick=()=>run('read');
 }
 root.innerHTML='<p class="pending" role="status">Abriendo tu horario…</p>';
 try{await run('read')}catch(e){root.textContent=e.message;const retry=document.createElement('button');retry.textContent='Reintentar';retry.onclick=()=>showWorker(onExit);root.append(retry)}
}
