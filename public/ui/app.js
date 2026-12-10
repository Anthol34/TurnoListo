import {weeklyPlan} from '../domain/planner.js';
import {imagePanel,handleImage} from './class-image.js';
import {roster,exportPng,staffing,sections} from './roster.js';
import {sectionForm,employeeForm} from './manage.js';
import {days,stations,clock,hour,hours,candidates,overlaps,parseClasses} from '../domain/week.js';
import {openRoom,action,workerLink,weekMode} from '../data/room.js';

const app=document.querySelector('#app'),notice=document.querySelector('#notice'),modal=document.querySelector('#shift-modal');
let proposal=null,rosterArea='',editOpen=false;
let sectionId='',employeeId='';
let data,tab='Coberturas',day=4,busy=false,timer;
const safe=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const opts=(items,sel)=>items.map(([v,n])=>`<option value="${safe(v)}" ${String(v)===String(sel)?'selected':''}>${safe(n)}</option>`).join('');
const person=id=>data.state.people.find(p=>p.id===id);
const name=id=>person(id)?.name||'';
const admin=()=>data.role==='admin';
const badge=(s,w=false)=>`<span class="pill ${w?'warm':''}">${safe(s)}</span>`;
const button=(op,label,id='',soft=false)=>`<button type="button" data-op="${op}" data-id="${safe(id)}" class="${soft?'soft':''}">${label}</button>`;
const personal=(id,label)=>`<a class="button soft" target="_blank" rel="noopener noreferrer" href="${safe(workerLink(data.links[id]))}">${label} ↗</a>`;
const slot=t=>`${days[t.d]} · ${clock(t.a)}–${clock(t.b)}`;
function flash(msg){notice.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>notice.textContent='',6500)}
const weekInfo=()=>weekMode()==='next'?{label:'14–20 dic 2026',title:'14 al 20',start:14,file:'2026-12-14'}:{label:'7–13 dic 2026',title:'7 al 13',start:7,file:'2026-12-07'};
function title(h,sub,tag){return `<section class="hero"><div><small>Semana del ${weekInfo().label}</small><h1>${h}</h1><p>${sub}</p></div><div class="ticket">${tag}</div></section>`}
function coverage(){
 const s=data.state,active=s.requests.filter(r=>['open','offered'].includes(r.state));
 return title('Coberturas','Encuentra quién puede cubrir el turno y confirma el cambio con esa persona.',active.length+' pendientes')+
 (s.requests.length?'':'<div class="panel">Sin solicitudes. Abre tu semana para pedir un permiso.</div>')+
 '<section class="grid">'+
 [...s.requests].sort((a,b)=>['open','offered','accepted','denied'].indexOf(a.state)-['open','offered','accepted','denied'].indexOf(b.state)).map(r=>{
 const t=s.shifts.find(x=>x.id===r.id),open=r.state==='open',offered=r.state==='offered';
 const choices=admin()?candidates(s,t,r):[];
 let body='';
 if(admin()&&(open||offered)){
 body=choices.length?`<label>Persona disponible<select id="cand-${t.id}">${opts(choices.map((p,i)=>[p.id,p.name+' · '+hours(s,p.id)+' h asignadas'+(i===0?' · sugerencia':'')]),r.to||choices[0].id)}</select></label><p class="muted">Conoce la sección, tiene la franja libre y cabe en su contrato. Se prioriza a quien lleva menos horas.</p>${button('offer',offered?'Actualizar propuesta':'Proponer cobertura',t.id)}`:'<p>Nadie disponible para este turno.</p>';
 body+=' '+button('deny','Denegar permiso',t.id,true);
 if(offered)body+=`<div class="actions">${personal(r.to,'Responder como '+safe(name(r.to)))}</div>`;
 }else if(offered&&r.to===data.role)body=button('accept','Acepto cubrirlo',t.id)+' '+button('decline','Rechazar oferta',t.id,true);
 const status={open:'Por cubrir',offered:'Esperando respuesta',accepted:'Cobertura confirmada',denied:'Permiso denegado'}[r.state];
 return `<article class="card"><div class="line"><h2>${safe(name(r.owner))} pide permiso</h2>${badge(status,open||offered)}</div><div class="slot">${slot(t)}</div><p>${safe(t.sec)} · ${t.b-t.a} horas${r.to?' · '+(offered?'Propuesta a ':'Cubre ')+safe(name(r.to)):''}</p>${body}</article>`;
 }).join('')+'</section>'+(admin()?'<section class="panel"><div class="line"><h2>Dotación del '+days[day].toLowerCase()+'</h2><label>Día<select id="day">'+opts(days.map((n,i)=>[i,n]),day)+'</select></label></div>'+staffing(s,day)+'</section>':'')+button('read','Actualizar', '',true);
}
function week(){
 const s=data.state, all=s.shifts.filter(t=>t.d===day&&(admin()||t.p===data.role)).sort((a,b)=>a.a-b.a);
 return title('Semana de turnos','Consulta la cobertura por día y sección.',s.shifts.length+' turnos')+
 `<label>Día<select id="day">${opts(days.map((n,i)=>[i,n]),day)}</select></label><section class="side grid">`+all.map(t=>{
 const conflict=s.classes.some(c=>c.p===t.p&&overlaps(c,t));
 return `<div class="card"><div class="line"><h3>${t.sec}</h3>${badge(clock(t.a)+'–'+clock(t.b))}</div><p>${safe(name(t.p))}</p>${conflict?badge('Coincide con clase',true):''}${!admin()&&!s.requests.some(r=>r.id===t.id)?button('leave','Pedir permiso',t.id,true):''}</div>`;
 }).join('')+(all.length?'':'<p>Sin turnos este día.</p>')+'</section>'+
 (admin()?'<section class="panel"><h2>Rellenar semana automáticamente</h2>'+planPanel()+'</section>':'')+(admin()?`<details class="panel"><summary>Añadir turno puntual</summary><form id="assign"><div class="filters"><label>Sección<select name="section">${opts(sections(s).map(x=>[x.name,x.name]))}</select></label><label>Desde<input type="time" name="a" value="12:00" required></label><label>Hasta<input type="time" name="b" value="16:00" required></label><label>Trabajador<select name="person"></select></label></div><button>Asignar turno</button></form></details>`:'');
}
function planPanel(){
 if(proposal===null)return '<p class="muted">Completa automáticamente los huecos de lunes a domingo sin chocar con clases ni reglas.</p><div class="actions">'+button('draft','Rellenar semana automáticamente')+button('read','Actualizar', '',true)+'</div>';
 if(!proposal.length)return '<p role="status">No hay turnos adicionales que encajen en los huecos de la semana con las reglas actuales.</p>'+button('read','Actualizar', '',true);
 return '<form id="plan"><h3>Propuesta semanal ('+proposal.length+' turnos)</h3><p>Marca los turnos que quieres asignar.</p><div class="grid plan-grid">'+proposal.map((t,i)=>'<label class="plan-row"><input name="pick" type="checkbox" checked value="'+i+'"><span><strong>'+days[t.d].slice(0,3)+'</strong> · '+safe(name(t.p))+'<br>'+safe(t.sec)+' · '+clock(t.a)+'–'+clock(t.b)+'</span></label>').join('')+'</div><div class="actions"><button>Asignar seleccionados</button>'+button('discard','Descartar', '',true)+'</div></form>';
}
function suggestShift(){const f=document.querySelector('#assign');if(!f)return;
 const t={id:'new',sec:f.section.value,d:day,a:hour(f.a.value),b:hour(f.b.value)};
 const people=candidates(data.state,t);f.person.innerHTML=opts(people.map(x=>[x.id,x.name]))||'<option value="">Nadie disponible</option>';f.querySelector('button').disabled=!people.length;
}
function team(){
 const s=data.state;
 const rows=s.people.map(p=>{
 const work=s.shifts.filter(t=>t.p===p.id),r=s.rules[p.contract],h=hours(s,p.id),d=new Set(work.map(t=>t.d)).size;
 const ok=h>=r.minH&&h<=r.maxH&&d>=r.minD&&d<=r.maxD&&work.every(t=>r.lengths.includes(t.b-t.a));
 return '<article class="card person-card"><div class="line"><strong>'+safe(p.name)+'</strong>'+badge(ok?'En rango':'Revisar',!ok)+'</div><p class="muted">'+safe(p.skills.join(' · '))+'</p><p>'+(p.contract==='FT'?'Completo':'Parcial')+' · '+h+' / '+r.maxH+' h · '+d+' días</p><div class="actions">'+button('edit-person','Editar',p.id,true)+personal(p.id,'Vista personal')+'</div></article>';
 });
 return title('Equipo','Jornada, sección y horas asignadas de cada persona.',s.people.length+' personas')+'<details id="team-edit" class="panel" '+(editOpen?'open':'')+'><summary>Añadir o editar empleado</summary>'+employeeForm(s,employeeId)+'</details><section class="grid people-grid">'+rows.join('')+'</section>';
}
function rules(){return '<h2>Reglas de jornada</h2><p>Los máximos se validan al asignar. Los mínimos se revisan en el resumen del equipo.</p>'+Object.entries(data.state.rules).map(([key,r])=>
 `<form class="panel" data-rule="${key}"><h2>${key==='PT'?'Medio tiempo':'Tiempo completo'}</h2><div class="filters">${[['minH','Horas mínimas'],['maxH','Horas máximas'],['minD','Días mínimos'],['maxD','Días máximos']].map(([k,l])=>`<label>${l}<input type="number" min="${k==='minH'?0:1}" max="${k.endsWith('D')?7:80}" name="${k}" value="${r[k]}" required></label>`).join('')}<label>Duraciones por turno (h)<input name="lengths" value="${r.lengths.join(', ')}" required></label></div><button>Guardar reglas</button></form>`).join('')+'<p class="muted">Con 20 h semanales puedes distribuir 5 × 4 h, 4 × 5 h o 2 × 8 h + 1 × 4 h.</p>'}
function classes(){const blocks=data.state.classes;
 return title('Mis clases','Registra tus franjas de clase para que se tengan en cuenta al buscar coberturas.',blocks.length+' franjas')+imagePanel()+
 `<div class="panel"><h2>Horario universitario</h2>${blocks.map((x,i)=>`<div class="row line">${slot(x)} ${button('remove','Quitar',i,true)}</div>`).join('')||'Aún no hay clases registradas.'}<form id="block"><div class="filters"><label>Día<select name="d">${opts(days.map((x,i)=>[i,x]))}</select></label><label>Desde<input name="a" type="time" required></label><label>Hasta<input name="b" type="time" required></label><button>Añadir clase</button></div></form></div><form id="csv" class="panel"><h2>Importar horario</h2><p>El CSV reemplaza todas tus franjas. <a href="/horario-ejemplo.csv" download>Descargar ejemplo</a></p><label>Archivo CSV<input name="file" type="file" accept=".csv,text/csv" required></label><div class="actions"><button>Importar clases</button></div></form>`;}
function render(){const w=weekInfo(),screens={Coberturas:coverage,Semana:week,...(admin()?{Nómina:()=>roster(data.state,rosterArea,true,w),Equipo:()=>team(),Configuración:()=>title('Configuración','Ajusta la dotación por sección y las jornadas del equipo.','Ajustes')+sectionForm(data.state,sectionId)+rules()}:{Clases:classes})};
 document.querySelector('#identity').textContent=admin()?'Encargado':name(data.role);
 const weekSwitch=admin()&&!location.hash.includes('room=')?`<select id="week-switch" aria-label="Elegir semana"><option value="current" ${weekMode()==='current'?'selected':''}>7–13 dic</option><option value="next" ${weekMode()==='next'?'selected':''}>14–20 dic (otra)</option></select>`:'';
 const legacy=admin()&&localStorage.getItem('tl.room')?(new URLSearchParams(location.search).has('anterior')?'<a href="./">Abrir nómina importada</a>':'<a href="?anterior=1">Sala anterior</a>'):'';
 app.innerHTML='<nav aria-label="Secciones">'+Object.keys(screens).map(k=>`<button data-tab="${k}" aria-current="${tab===k}">${k}</button>`).join('')+weekSwitch+legacy+'</nav>'+screens[tab]();suggestShift();
}
async function save(op,args={}){
 if(busy)return;busy=true;
 const trigger=document.activeElement?.closest('button'),old=trigger?.textContent;
 const label=({read:'Actualizando la semana…',plan:'Asignando turnos…',offer:'Enviando propuesta…',classes:'Guardando horario…'})[op]||'Guardando cambios…';
 clearTimeout(timer);notice.textContent=label;notice.classList.add('pending');app.setAttribute('aria-busy','true');app.inert=true;
 if(trigger){trigger.textContent=label;trigger.disabled=true}
 try{data=await action(op,args);proposal=null;render();flash(op==='read'?'Semana actualizada':op==='plan'?(args.plan.length===1?'1 turno asignado':args.plan.length+' turnos asignados'):'Cambio guardado')}
 catch(e){flash(e.message);if(op==='plan'){proposal=null;render()}}
 finally{busy=false;app.inert=false;app.removeAttribute('aria-busy');notice.classList.remove('pending');if(trigger?.isConnected){trigger.textContent=old;trigger.disabled=false}}
}
app.addEventListener('toggle',e=>{if(e.target.id==='team-edit')editOpen=e.target.open},true);
function halfHours(from,to){const out=[];for(let h=from;h<=to;h+=0.5)out.push([h,clock(h)]);return out}
function openShiftModal(pid,d,editId){
 const s=data.state,p=person(pid);if(!p)return;
 const r=s.rules[p.contract],skills=p.skills.length?p.skills:sections(s).map(z=>z.name);
 const dayClasses=s.classes.filter(c=>c.p===pid&&c.d===d).sort((x,y)=>x.a-y.a);
 const dayShifts=s.shifts.filter(t=>t.p===pid&&t.d===d).sort((x,y)=>x.a-y.a);
 if(editId===undefined&&dayShifts.length)editId=dayShifts[0].id;
 const editing=editId?dayShifts.find(t=>t.id===editId):null;
 const dur0=r.lengths[0]||8;
 let defaultA=editing?editing.a:12;
 if(!editing&&(dayShifts.length||dayClasses.length)){
  const order=[...Array.from({length:Math.max(0,(24-dur0-12)*2+1)},(_,i)=>12+i*0.5),...Array.from({length:10},(_,i)=>7+i*0.5)];
  for(const h of order){
   if(h+dur0>24)continue;
   const probe={d,a:h,b:h+dur0};
   if(![...dayShifts,...dayClasses].some(x=>overlaps(x,probe))){defaultA=h;break}
  }
 }
 const defaultB=editing?editing.b:Math.min(24,defaultA+dur0);
 const existingHtml=dayShifts.length?`<div class="modal-shifts">${dayShifts.map(t=>`<div class="line row"><span>${clock(t.a)}–${clock(t.b)} · ${safe(t.sec)}</span><span class="actions">${editing?.id===t.id?'<small class="muted">Editando</small>':`<button type="button" class="soft" data-edit-shift="${safe(t.id)}">Editar</button>`}<button type="button" class="soft danger" data-del-shift="${safe(t.id)}">Quitar</button></span></div>`).join('')}</div>`:'';
 modal.innerHTML=`<form id="modal-assign" method="dialog"><h1 id="shift-modal-title">${safe(p.name)} · ${days[d]}</h1><p class="muted">${p.contract==='FT'?'Tiempo completo':'Medio tiempo'} · Duración permitida: ${r.lengths.join(', ')} h · Lleva ${hours(s,pid)}/${r.maxH} h</p>${existingHtml}${dayClasses.length?`<p class="danger">Clases hoy: ${dayClasses.map(c=>`${clock(c.a)}–${clock(c.b)}`).join(', ')}</p>`:''}<div class="filters"><label>Sección<select name="section">${opts(skills.map(x=>[x,x]),editing?editing.sec:skills[0])}</select></label><label>Entrada<select name="a" autofocus>${opts(halfHours(6,23.5),defaultA)}</select></label><label>Salida<select name="b">${opts(halfHours(6.5,24),defaultB)}</select></label></div><p id="modal-status" role="status"></p><div class="actions"><button type="submit">${editing?'Guardar cambios':'Asignar turno'}</button>${editing?'<button type="button" class="soft" id="modal-new">Nuevo</button>':''}<button type="button" class="soft" id="modal-cancel">Cancelar</button></div></form>`;
 const form=modal.querySelector('#modal-assign'),status=modal.querySelector('#modal-status'),submit=form.querySelector('button[type="submit"]');
 const otherShifts=dayShifts.filter(t=>t.id!==editId);
 const baseH=hours(s,pid)-(editing?editing.b-editing.a:0);
 function validate(){
  const a=Number(form.a.value),b=Number(form.b.value),dur=b-a,sec=form.section.value;
  const cand={id:editId||'new',p:pid,sec,d,a,b};
  let err='';
  if(dur<=0)err='La hora de salida debe ser posterior a la entrada.';
  else if(!r.lengths.includes(dur))err=`Duración: ${dur} h · ${p.contract==='FT'?'Tiempo completo requiere':'Medio tiempo requiere'} ${r.lengths.join(', ')} h.`;
  else if(baseH+dur>r.maxH)err=`Supera el máximo semanal (${baseH+dur}/${r.maxH} h).`;
  else if(dayClasses.some(c=>overlaps(c,cand)))err='Choca con horario de clases.';
  else if(otherShifts.some(t=>overlaps(t,cand)))err='Choca con otro turno del día.';
  else if(new Set([...s.shifts.filter(t=>t.p===pid&&t.id!==editId),cand].map(t=>t.d)).size>r.maxD)err=`Supera el máximo de días (${r.maxD}).`;
  status.textContent=err||`Duración: ${dur} h · Válido`;
  status.className=err?'danger':'muted';
  submit.disabled=Boolean(err);
 }
 form.onchange=validate;
 modal.querySelector('#modal-cancel').onclick=()=>modal.close();
 modal.querySelector('#modal-new')?.addEventListener('click',()=>openShiftModal(pid,d,''));
 modal.querySelectorAll('[data-edit-shift]').forEach(btn=>btn.onclick=()=>openShiftModal(pid,d,btn.dataset.editShift));
 modal.querySelectorAll('[data-del-shift]').forEach(btn=>btn.onclick=async()=>{modal.close();await save('remove_shift',{shift:btn.dataset.delShift})});
 form.onsubmit=async e=>{e.preventDefault();validate();if(submit.disabled)return;modal.close();await save(editing?'edit_shift':'assign',editing?{shift:editing.id,section:form.section.value,d,a:Number(form.a.value),b:Number(form.b.value)}:{section:form.section.value,d,a:Number(form.a.value),b:Number(form.b.value),person:pid})};
 validate();
 if(!modal.open)modal.showModal();
}
if(modal&&!('closedBy' in HTMLDialogElement.prototype)){
 modal.addEventListener('click',e=>{if(e.target!==modal)return;const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close()});
}
app.onclick=e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.cell){const [pid,d]=b.dataset.cell.split('|');openShiftModal(pid,Number(d));return}
 if(b.id==='show-image'||b.id==='remove-image'){handleImage(b.id==='show-image'?'read':'remove').catch(e=>flash(e.message));return}
 if(b.dataset.tab){proposal=null;tab=b.dataset.tab;render();return}const op=b.dataset.op,id=b.dataset.id;if(!op)return;
 if(op==='edit-person'){employeeId=id;editOpen=true;render();const field=document.querySelector('#employee [name=name]');field.focus();field.scrollIntoView({block:'center'});return}
 if(op==='draft'){b.disabled=true;b.textContent='Armando semana…';requestAnimationFrame(()=>setTimeout(()=>{if(b.isConnected){proposal=weeklyPlan(data.state,sections(data.state));render();document.querySelector('#plan')?.scrollIntoView({block:'nearest'})}},0));return}
 if(op==='discard'){proposal=null;render();return}
 if(op==='png'){b.disabled=true;const label=b.textContent;b.textContent='Preparando PNG…';requestAnimationFrame(()=>setTimeout(()=>exportPng(data.state,weekInfo()).then(()=>flash('PNG listo para descargar')).catch(e=>flash(e.message)).finally(()=>{b.disabled=false;b.textContent=label}),0));return}
 if(op==='remove')return save('classes',{blocks:data.state.classes.filter((_,i)=>i!==Number(id))});
 save(op,{shift:id,person:op==='offer'?document.getElementById('cand-'+id).value:undefined});};
app.onchange=async e=>{if(e.target.id==='week-switch'){const w=e.target.value;try{data=await openRoom(w);proposal=null;render();flash(w==='next'?'Semana 14–20 dic lista':'Semana 7–13 dic')}catch(err){e.target.value=weekMode();flash(err.message.includes('tl_next_week')?'Ejecuta supabase/006_editar_y_otra_semana.sql en el SQL Editor de Supabase para habilitar la otra semana.':err.message)}return}if(e.target.id==='roster-area'){rosterArea=e.target.value;render();document.querySelector('#roster-area')?.focus();return}if(e.target.id==='employee-picker'){employeeId=e.target.value;render();return}if(e.target.id==='section-picker'){sectionId=e.target.value;render();return}if(e.target.id==='day'){day=Number(e.target.value);render()}else if(e.target.closest('#assign')&&e.target.name!=='person')suggestShift()};
app.onsubmit=async e=>{e.preventDefault();const f=e.target,fields=Object.fromEntries(new FormData(f));
 try{const form=new FormData(f);
 if(f.id==='plan'){const chosen=form.getAll('pick').map(i=>proposal[Number(i)]);if(!chosen.length)throw Error('Selecciona al menos un turno.');return save('plan',{expected:data.state,plan:chosen})}
 if(f.id==='scan-review'){
 const blocks=[...f.querySelectorAll('.filters')].filter(r=>r.querySelector('[name=use]').checked).map(r=>({d:Number(r.querySelector('select').value),a:hour(r.querySelector('[name=a]').value),b:hour(r.querySelector('[name=b]').value)}));
 if(!blocks.length||blocks.some(b=>b.b<=b.a))throw Error('Selecciona franjas con el fin posterior al inicio.');
 return save('classes',{blocks});}
 if(f.id==='class-image')return await handleImage('save',fields.file);
 if(f.id==='section')return save('section',{name:fields.name,min:+fields.min,a:hour(fields.a),b:hour(fields.b),days:form.getAll('days').map(Number)});
 if(f.id==='employee')return save('employee',{id:employeeId,name:fields.name,contract:fields.contract,skills:[...new Set([fields.home,...form.getAll('extra')])]});
 if(f.id==='csv'){if(fields.file.size>24000)throw Error('Máximo 24 KB por horario');return await save('classes',{blocks:parseClasses(await fields.file.text())})}
 if(f.id==='block')return save('classes',{blocks:[...data.state.classes,{d:Number(fields.d),a:hour(fields.a),b:hour(fields.b)}]});
 if(f.id==='assign')return save('assign',{...fields,d:day,a:hour(fields.a),b:hour(fields.b)});
 if(f.dataset.rule)return save('rule',{contract:f.dataset.rule,rule:{minH:+fields.minH,maxH:+fields.maxH,minD:+fields.minD,maxD:+fields.maxD,lengths:fields.lengths.split(',').map(v=>Number(v.trim()))}});
 }catch(e){flash(e.message)}};
async function init(){app.innerHTML='<p class="pending" role="status">Abriendo la semana…</p>';try{data=await openRoom();if(admin())tab='Nómina';render()}catch(e){app.textContent='No se pudo abrir la semana. '+e.message+' ';const b=document.createElement('button');b.textContent='Reintentar';b.onclick=init;app.append(b)}}
init();
