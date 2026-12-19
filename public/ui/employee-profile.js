import {action,weekStart} from '../data/room.js';
import {employeeForm,contractLabels} from './manage.js';
import {classGrid,esc} from './roster.js';
import {days,clock,hour,parseClasses,hours,commitmentKinds} from '../domain/week.js';
import {imagePanel,handleImage} from './class-image.js';

const dialog=document.createElement('dialog');
dialog.id='employee-profile';
dialog.setAttribute('aria-labelledby','employee-profile-title');
dialog.setAttribute('aria-describedby','employee-profile-subtitle');
document.body.append(dialog);
let state,leaves=[],id='',activeTab='data',working=false,openedBy,onSaved,copyAccess,shareAccess,pinLoaded=false;
const tabs=[['data','Datos'],['classes','Ocupaciones'],['leaves','Permisos'],['access','Acceso']];
const employee=()=>state.people.find(p=>p.id===id);
function options(values,selected){return values.map(([v,n])=>'<option value="'+esc(v)+'" '+(String(v)===String(selected)?'selected':'')+'>'+esc(n)+'</option>').join('')}
function halfHours(){const times=[];for(let h=0;h<=24;h+=.5)times.push([h,clock(h)]);return times}
const status=()=>dialog.querySelector('#profile-status');
function message(text){if(status())status().textContent=text}
const prettyDate=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('es',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});

function header(){
 if(!dialog.querySelector('#employee-profile-title'))return;
 const p=employee();
 dialog.querySelector('#employee-profile-title').textContent=p?p.name:'Nuevo empleado';
 dialog.querySelector('#employee-profile-subtitle').textContent=p?(contractLabels[p.contract]||p.contract)+' · '+hours(state,id)+' h esta semana':'Guarda sus datos para registrar ocupaciones fijas, permisos y acceso.';
 dialog.querySelectorAll('[data-profile-tab]').forEach(b=>b.disabled=working||(!id&&b.dataset.profileTab!=='data'));
}

function dataPanel(){dialog.querySelector('#profile-data').innerHTML=employeeForm(state,id,false)}

function classesPanel(){
 const blocks=state.classes.filter(c=>c.p===id),root=dialog.querySelector('#profile-classes');
 const kindOpts=options(Object.entries(commitmentKinds),'class');
 root.innerHTML='<div class="occ-head"><div><h3>Ocupaciones fijas</h3><p class="muted">Nunca se asignan turnos encima. Pulsa una celda libre o agrega aquí.</p></div>'+
 '<div class="actions preset-bar"><button type="button" class="soft" data-op="preset-weekend-only" title="Bloquear Lunes a Jueves todo el día">Solo Vie–Dom</button><button type="button" class="soft" data-op="preset-weekday-only" title="Bloquear Sábado y Domingo todo el día">Solo Lun–Vie</button>'+(blocks.length?'<button type="button" class="soft danger" data-op="clear-all-classes">Limpiar todo</button>':'')+'</div></div>'+
 '<div class="occ-layout"><div class="occ-grid-col">'+classGrid(blocks)+'</div>'+
 '<form id="block" class="panel occ-block-form"><h4>Añadir franja fija</h4><div class="occ-block-fields"><label>Tipo<select name="kind">'+kindOpts+'</select></label><label>Día<select name="d">'+options(days.map((n,i)=>[i,n]),0)+'</select></label><label>Desde<select name="a">'+options(halfHours().slice(0,-1),8)+'</select></label><label>Hasta<select name="b">'+options(halfHours().slice(1),10)+'</select></label><label class="occ-span-full">Etiqueta (opcional)<input name="label" maxlength="40" placeholder="Ej. Universidad, Otro empleo…"></label></div><button>Añadir ocupación</button></form></div>'+
 '<div class="occ-imports">'+imagePanel()+
 '<details class="panel class-import"><summary><svg class="import-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h8M11 13v4"/></svg><span>Importar desde CSV</span><span class="import-chevron" aria-hidden="true">⌄</span></summary><div class="class-import-content"><form id="csv"><p>Reemplaza las franjas fijas de este empleado. <a href="/horario-ejemplo.csv" download>Descargar ejemplo</a></p><label>Archivo CSV<input name="file" type="file" accept=".csv,text/csv" required></label><div class="actions"><button>Importar franjas</button></div></form></div></details></div>';
}

function leavesPanel(){
 const root=dialog.querySelector('#profile-leaves');if(!root)return;
 const startDef=weekStart();
 const empLeaves=leaves.filter(r=>r.person===id&&r.state!=='cancelled').sort((a,b)=>b.day.localeCompare(a.day));
 const stateLabels={pending:'Pendiente',covering:'Buscando relevo',approved:'Aprobado',denied:'Denegado'};
 const listHtml=empLeaves.length
  ?'<div class="profile-leaves-list">'+empLeaves.map(r=>{
   const span=r.a!=null?`${clock(Number(r.a))}–${clock(Number(r.b))}`:'Todo el día';
   return `<article class="row line"><div><strong>${esc(prettyDate(r.day))}</strong> · ${esc(span)} <span class="pill ${r.state==='pending'||r.state==='covering'?'warm':''}">${esc(stateLabels[r.state]||r.state)}</span>${r.reason?`<br><small class="muted">${esc(r.reason)}</small>`:''}</div><div class="actions">${r.state==='pending'?`<button type="button" class="soft" data-op="profile-leave-approve" data-id="${esc(r.id)}">Aprobar</button>`:''}<button type="button" class="soft danger" data-op="profile-leave-delete" data-id="${esc(r.id)}">Quitar</button></div></article>`;
  }).join('')+'</div>'
  :'<p class="muted">Sin permisos registrados para este empleado.</p>';

 root.innerHTML='<h3>Registrar permiso puntual (1 o varios días)</h3><p class="muted">Úsalo cuando el empleado pida días específicos o una franja puntual en fechas concretas.</p>'+
 '<form id="admin-leave-form" class="panel"><div class="filters"><label>Desde<input type="date" name="day" value="'+esc(startDef)+'" required></label><label>Hasta<input type="date" name="end_day" value="'+esc(startDef)+'" required></label><label>Horario<select name="kind"><option value="full">Todo el día</option><option value="range">Franja horaria</option></select></label><label data-admin-range hidden>Entrada<select name="a">'+options(halfHours().slice(0,-1),8)+'</select></label><label data-admin-range hidden>Salida<select name="b">'+options(halfHours().slice(1),14)+'</select></label><label>Si ya tiene turnos esos días<select name="clear_shifts"><option value="1">Quitar sus turnos para reacomodar la semana</option><option value="0">Mantener turnos y abrir búsqueda de relevo</option></select></label><label>Motivo (opcional)<input name="reason" maxlength="300" placeholder="Ej. Cita médica, calamidad, viaje…"></label></div><button>Guardar permiso aprobado</button></form>'+
 '<h3>Historial de permisos</h3>'+listHtml;

 const form=root.querySelector('#admin-leave-form');
 const toggle=()=>{const isRange=form.kind.value==='range';form.querySelectorAll('[data-admin-range]').forEach(el=>el.hidden=!isRange)};
 form.day.onchange=()=>{form.end_day.min=form.day.value;if(form.end_day.value<form.day.value)form.end_day.value=form.day.value};
 form.kind.onchange=toggle;toggle();
}

async function switchTab(target){
 if(working||(!id&&target!=='data'))return;
 activeTab=target;
 dialog.querySelectorAll('[data-profile-tab]').forEach(b=>{const selected=b.dataset.profileTab===target;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1});
 dialog.querySelectorAll('[data-profile-panel]').forEach(p=>p.hidden=p.dataset.profilePanel!==target);
 if(target==='leaves')leavesPanel();
 if(target==='access'&&!pinLoaded)await loadPin();
}

async function task(label,fn){
 if(working)return;working=true;header();const body=dialog.querySelector('#profile-body'),close=dialog.querySelector('#profile-close');
 body.inert=true;body.setAttribute('aria-busy','true');close.disabled=true;message(label);status().classList.add('pending');
 try{await fn()}catch(e){message(e.message)}finally{working=false;body.inert=false;body.removeAttribute('aria-busy');close.disabled=false;status()?.classList.remove('pending');header();if(dialog.open){status().tabIndex=-1;status().focus()}}
}

async function update(op,args,label,doneMsg='Cambios guardados.'){
 await task(label,async()=>{
  const known=new Set(state.people.map(p=>p.id)),result=await action(op,args);
  state=result.state;leaves=result.leave_requests||leaves;
  if(!id)id=state.people.find(p=>!known.has(p.id))?.id||'';
  onSaved(result);header();
  if(op==='employee'){dataPanel();if(id&&!dialog.querySelector('#profile-classes').childNodes.length){classesPanel();leavesPanel()}}
  if(op==='classes')classesPanel();
  if(op==='admin_leave'||op==='admin_leave_delete'||op==='leave_decide')leavesPanel();
  message(doneMsg);
 });
}

async function loadPin(){
 await task('Cargando acceso…',async()=>{
  const result=await action('pin_info',{person:id}),panel=dialog.querySelector('#profile-access');
  panel.innerHTML='<h3>Acceso del empleado</h3><form id="employee-pin-form"><label>PIN de seis dígitos<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="off" required></label><div class="actions"><button type="button" class="soft" id="pin-show" aria-pressed="false">Mostrar PIN</button><button type="button" class="soft" id="pin-generate">Generar otro PIN</button></div><label class="checkbox-line"><input name="active" type="checkbox"> Acceso habilitado</label><p class="muted">Guardar cierra las sesiones anteriores de este empleado.</p><button>Guardar PIN y acceso</button></form><div class="profile-share"><h3>Compartir acceso guardado</h3><p class="muted">Guarda los cambios del PIN antes de compartirlos.</p><div class="actions"><button type="button" class="soft" data-profile-copy>Copiar acceso</button><button type="button" class="soft" data-profile-whatsapp>WhatsApp</button></div></div>';
  const form=panel.querySelector('form');form.pin.value=result.pin;form.active.checked=result.active;pinLoaded=true;message('Acceso actualizado.');
 });
}

export function openEmployeeProfile({employeeId='',initialState,leaveRequests=[],initialTab='data',opener,onUpdate,onCopy,onWhatsApp}){
 if(dialog.open)return;
 state=initialState;leaves=leaveRequests;id=employeeId;activeTab=employeeId?initialTab:'data';working=false;openedBy=opener;onSaved=onUpdate;copyAccess=onCopy;shareAccess=onWhatsApp;pinLoaded=false;
 dialog.innerHTML='<div class="profile-head"><div><h2 id="employee-profile-title" tabindex="-1"></h2><p id="employee-profile-subtitle"></p></div><button type="button" class="soft" id="profile-close">Cerrar</button></div><div class="profile-tabs" role="tablist" aria-label="Ficha del empleado">'+tabs.map(([key,label])=>'<button type="button" role="tab" id="profile-tab-'+key+'" data-profile-tab="'+key+'" aria-controls="profile-'+key+'" aria-selected="'+(key===activeTab)+'" tabindex="'+(key===activeTab?0:-1)+'">'+label+'</button>').join('')+'</div><p id="profile-status" role="status" aria-live="polite"></p><div id="profile-body">'+tabs.map(([key])=>'<section role="tabpanel" id="profile-'+key+'" data-profile-panel="'+key+'" aria-labelledby="profile-tab-'+key+'" '+(key!==activeTab?'hidden':'')+'></section>').join('')+'</div>';
 header();dataPanel();if(id){classesPanel();leavesPanel()}
 dialog.querySelector('#profile-close').onclick=()=>dialog.close();
 dialog.querySelector('.profile-tabs').onclick=e=>{const b=e.target.closest('[data-profile-tab]');if(b)switchTab(b.dataset.profileTab)};
 dialog.querySelector('.profile-tabs').onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();const enabled=tabs.filter(([key])=>id||key==='data'),index=enabled.findIndex(([key])=>key===activeTab);
  const next=e.key==='Home'?0:e.key==='End'?enabled.length-1:(index+(e.key==='ArrowRight'?1:-1)+enabled.length)%enabled.length;
  const target=enabled[next][0];switchTab(target);dialog.querySelector('[data-profile-tab="'+target+'"]').focus();
 };
 dialog.showModal();dialog.querySelector('h2').focus();
}

dialog.addEventListener('cancel',e=>{if(working)e.preventDefault()});
dialog.addEventListener('close',()=>{
 dialog.replaceChildren();const fallback=[...document.querySelectorAll('[data-op=open-profile]')].find(b=>b.dataset.id===id);
 (openedBy?.isConnected?openedBy:fallback)?.focus();pinLoaded=false;
});
dialog.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const controls=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],summary')].filter(el=>el.getClientRects().length&&!el.closest('[inert]')&&el.tabIndex!==-1);
 if(!controls.length){e.preventDefault();dialog.querySelector('h2').focus();return}
 const first=controls[0],last=controls.at(-1),current=document.activeElement;
 if(e.shiftKey&&(current===first||!controls.includes(current))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(current===last||!controls.includes(current))){e.preventDefault();first.focus()}
});

dialog.onclick=async e=>{
 const b=e.target.closest('button');if(!b||working)return;
 if(b.dataset.classSlot){const [d,h]=b.dataset.classSlot.split('|').map(Number),form=dialog.querySelector('#block');form.d.value=d;form.a.value=h;form.b.value=Math.min(24,h+1);form.b.focus()}
 if(b.dataset.op==='remove-class'){const blocks=state.classes.filter(c=>c.p===id).filter((_,i)=>i!==Number(b.dataset.id));update('classes',{person:id,blocks},'Quitando ocupación…')}
 if(b.dataset.op==='clear-all-classes')update('classes',{person:id,blocks:[]},'Limpiando ocupaciones…');
 if(b.dataset.op==='preset-weekend-only'){
  const rest=state.classes.filter(c=>c.p===id&&c.d>=4);
  const locked=[0,1,2,3].map(d=>({d,a:0,b:24,kind:'unavailable',label:'Solo Vie–Dom'}));
  update('classes',{person:id,blocks:[...rest,...locked]},'Bloqueando lunes a jueves…','Configurado para trabajar solo viernes a domingo.');
 }
 if(b.dataset.op==='preset-weekday-only'){
  const rest=state.classes.filter(c=>c.p===id&&c.d<5);
  const locked=[5,6].map(d=>({d,a:0,b:24,kind:'unavailable',label:'Solo Lun–Vie'}));
  update('classes',{person:id,blocks:[...rest,...locked]},'Bloqueando sábado y domingo…','Configurado para trabajar solo lunes a viernes.');
 }
 if(b.dataset.op==='profile-leave-delete')update('admin_leave_delete',{id:b.dataset.id},'Quitando permiso…','Permiso eliminado.');
 if(b.dataset.op==='profile-leave-approve')update('leave_decide',{id:b.dataset.id,decision:'approve',clear_shifts:true},'Aprobando permiso…','Permiso aprobado y turnos liberados para reacomodo.');
 if(b.id==='show-image'||b.id==='remove-image')task('Actualizando imagen…',async()=>{await handleImage(b.id==='show-image'?'read':'remove',null,id);message('Imagen actualizada.')});
 if(b.id==='pin-show'){const f=dialog.querySelector('#employee-pin-form'),visible=f.pin.type==='password';f.pin.type=visible?'text':'password';b.textContent=visible?'Ocultar PIN':'Mostrar PIN';b.setAttribute('aria-pressed',String(visible))}
 if(b.id==='pin-generate'){const n=new Uint32Array(1);crypto.getRandomValues(n);dialog.querySelector('#employee-pin-form').pin.value=String(n[0]%1000000).padStart(6,'0');message('Nuevo PIN preparado. Guarda para activarlo.')}
 if(b.hasAttribute('data-profile-copy')){const result=await copyAccess(id,b);if(result)message(result)}
 if(b.hasAttribute('data-profile-whatsapp')){const result=await shareAccess(id,b);if(result)message(result)}
};

dialog.onsubmit=async e=>{
 e.preventDefault();const form=e.target,fields=new FormData(form),values=Object.fromEntries(fields);
 if(working)return;
 try{
  if(form.id==='employee')return update('employee',{id,name:values.name,contract:values.contract,skills:[...new Set([values.home,...fields.getAll('extra')])],active:form.elements.namedItem('active')?form.elements.namedItem('active').checked:true},'Guardando empleado…');
  if(form.id==='employee-pin-form')return task('Guardando acceso…',async()=>{await action('pin_set',{person:id,pin:values.pin,active:form.active.checked});message('Acceso guardado. Las sesiones anteriores se han cerrado.')});
  if(form.id==='class-image')return task('Guardando y escaneando captura…',async()=>{await handleImage('save',values.file,id);message('Captura lista. Revisa la lectura antes de guardar las franjas.')});
  if(form.id==='admin-leave-form'){
   const isRange=values.kind==='range';
   const a=isRange?Number(values.a):null,b=isRange?Number(values.b):null;
   if(values.end_day<values.day)throw Error('La fecha final debe ser igual o posterior a la inicial.');
   if(isRange&&b<=a)throw Error('La hora de salida debe ser posterior a la de entrada.');
   return update('admin_leave',{person:id,day:values.day,end_day:values.end_day,a,b,reason:values.reason||'',clear_shifts:values.clear_shifts==='1'},'Guardando permiso…','Permiso aprobado. Si corresponde, usa Reacomodar en Nómina para cubrir los huecos.');
  }
  let blocks;
  if(form.id==='block'){
   const a=Number(values.a),b=Number(values.b);
   if(b<=a)throw Error('La salida debe ser posterior a la entrada.');
   blocks=[...state.classes.filter(c=>c.p===id),{d:Number(values.d),a,b,kind:values.kind||'class',...(values.label?.trim()?{label:values.label.trim()}:{})}];
  }
  if(form.id==='csv'){if(values.file.size>24000)throw Error('Máximo 24 KB por horario.');blocks=parseClasses(await values.file.text())}
  if(form.id==='scan-review'){blocks=[...form.querySelectorAll('.filters')].filter(row=>row.querySelector('[name=use]').checked).map(row=>({d:Number(row.querySelector('select').value),a:hour(row.querySelector('[name=a]').value),b:hour(row.querySelector('[name=b]').value),kind:'class'}));if(!blocks.length||blocks.some(b=>b.b<=b.a))throw Error('Selecciona franjas válidas.')}
  if(blocks)return update('classes',{person:id,blocks},'Guardando ocupaciones…');
 }catch(e){message(e.message)}
};
