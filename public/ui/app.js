import {shareWeeklySchedule} from './schedule-share.js';
import {hasWorkerSession,showWorker} from './worker.js';
import {showLogin,renderAccountButton} from './account.js';
import {weeklyPlan} from '../domain/planner.js';
import {imagePanel,handleImage} from './class-image.js';
import {roster,dayTimeline,classGrid,exportPng,staffing,staffingWorkers,sections,weekMeta,shiftIso,sectionColor} from './roster.js';
import {sectionForm,employeeForm,contractOrder,contractLabels} from './manage.js';
import {days,clock,hour,hours,candidates,overlaps,parseClasses} from '../domain/week.js';
import {openRoom,action,weekStart,hasSession} from '../data/room.js';

const app=document.querySelector('#app'),notice=document.querySelector('#notice'),modal=document.querySelector('#shift-modal');
let proposal=null,rosterArea='',editOpen=false;
let sectionId='',employeeId='',classPersonId='';
let data,tab='Nómina',day=4,busy=false,timer;
const safe=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const opts=(items,sel)=>items.map(([v,n])=>`<option value="${safe(v)}" ${String(v)===String(sel)?'selected':''}>${safe(n)}</option>`).join('');
const person=id=>data.state.people.find(p=>p.id===id);
const name=id=>person(id)?.name||'';
const ruleOf=(s,c)=>s.rules[c]||{minH:30,maxH:30,minD:4,maxD:5,lengths:[4,5,6,8]};
const badge=(s,w=false)=>`<span class="pill ${w?'warm':''}">${safe(s)}</span>`;
const button=(op,label,id='',soft=false)=>`<button type="button" data-op="${op}" data-id="${safe(id)}" class="${soft?'soft':''}">${label}</button>`;
const slot=t=>`${days[t.d]} · ${clock(t.a)}–${clock(t.b)}`;
function flash(msg){notice.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>notice.textContent='',6500)}
function title(h,sub,tag){return `<section class="hero"><div><small>Semana del ${weekMeta(weekStart()).label}</small><h1>${h}</h1><p>${sub}</p></div><div class="ticket">${tag}</div></section>`}
function permissionCards(){
 const requests=data.leave_requests||[];
 if(!requests.length)return '';
 const states={pending:'Por revisar',covering:'Buscando relevo',approved:'Aprobado',denied:'Denegado',cancelled:'Retirado'};
 return '<h2>Permisos por día</h2><section class="grid">'+[...requests].sort((a,b)=>(a.state==='pending'?0:1)-(b.state==='pending'?0:1)||a.day.localeCompare(b.day)).map(r=>{
 const date=new Date(r.day+'T12:00:00Z').toLocaleDateString('es',{weekday:'long',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 return '<article class="card"><div class="line"><h3>'+safe(name(r.person))+'</h3>'+badge(states[r.state],r.state==='pending'||r.state==='covering')+'</div><p><strong>'+safe(date)+'</strong></p>'+(r.reason?'<p>'+safe(r.reason)+'</p>':'')+(r.state==='pending'?'<p class="muted">Si tiene turnos, el permiso se confirma cuando se cubran todos.</p><div class="actions"><button type="button" data-op="leave-approve" data-id="'+r.id+'" data-date="'+r.day+'">Aprobar y buscar relevo</button><button type="button" class="soft" data-op="leave-deny" data-id="'+r.id+'" data-date="'+r.day+'">Denegar</button></div>':r.state==='covering'?'<p class="muted">Esperando la aceptación de los relevos.</p>':'')+'</article>';
 }).join('')+'</section>';
}
async function decidePermission(id,decision,date){
 const ok=await save('leave_decide',{id,decision});
 if(ok&&decision==='approve'){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);const week=d.toISOString().slice(0,10);if(week!==weekStart())await switchWeek(week)}
}

function coverage(){
 const s=data.state,active=s.requests.filter(r=>['open','offered'].includes(r.state));
 return title('Coberturas','Encuentra quién puede cubrir el turno y gestiona las coberturas.',(active.length+(data.leave_requests||[]).filter(r=>r.state==='pending').length)+' pendientes')+
 ((s.requests.length||(data.leave_requests||[]).length)?'':'<div class="panel">Sin solicitudes de cobertura en esta semana.</div>')+
 permissionCards()+'<section class="grid">'+
 [...s.requests].sort((a,b)=>['open','offered','accepted','denied'].indexOf(a.state)-['open','offered','accepted','denied'].indexOf(b.state)).map(r=>{
 const t=s.shifts.find(x=>x.id===r.id),open=r.state==='open',offered=r.state==='offered';
 const choices=candidates(s,t,r);
 let body='';
 if(open||offered){
 body=choices.length?`<label>Persona disponible<select id="cand-${t.id}">${opts(choices.map((p,i)=>[p.id,p.name+' · '+hours(s,p.id)+' h asignadas'+(i===0?' · sugerencia':'')]),r.to||choices[0].id)}</select></label><p class="muted">Conoce la sección, tiene la franja libre y cabe en su contrato. Se prioriza a quien lleva menos horas.</p>${button('offer',offered?'Actualizar propuesta':'Proponer cobertura',t.id)}`:'<p>Nadie disponible para este turno.</p>';
 body+=' '+button('deny','Denegar permiso',t.id,true);
 }
 const status={open:'Por cubrir',offered:'Esperando respuesta',accepted:'Cobertura confirmada',denied:'Permiso denegado'}[r.state];
 return `<article class="card sec-card" style="--sec:${safe(sectionColor(s,t.sec))}"><div class="line"><h2>${safe(name(r.owner))} pide permiso</h2>${badge(status,open||offered)}</div><div class="slot">${slot(t)}</div><p><span class="pill sec-badge">${safe(t.sec)}</span> · ${t.b-t.a} horas${r.to?' · '+(offered?'Propuesta a ':'Cubre ')+safe(name(r.to)):''}</p>${body}</article>`;
 }).join('')+'</section><section class="panel"><div class="line"><h2>Dotación del '+days[day].toLowerCase()+'</h2><label>Día<select id="day">'+opts(days.map((n,i)=>[i,n]),day)+'</select></label></div>'+staffing(s,day)+'</section>'+button('read','Actualizar', '',true);
}
function daily(){
 const s=data.state, all=s.shifts.filter(t=>t.d===day).sort((a,b)=>a.a-b.a),w=weekMeta(weekStart());
 return title('Turnos por día','Visualiza y asigna las horas ocupadas por cada persona en el día seleccionado.',all.length+' turnos hoy')+
 dayTimeline(s,day,rosterArea,w.startIso)+
 `<details class="panel"><summary>Resumen en tarjetas del ${days[day].toLowerCase()} (${all.length} turnos)</summary><section class="side grid">`+(all.map(t=>{
 const conflict=s.classes.some(c=>c.p===t.p&&overlaps(c,t));
 return `<div class="card ${conflict?'conflict-card':'sec-card'}" style="--sec:${safe(sectionColor(s,t.sec))}"><div class="line"><h3 class="pill sec-badge">${safe(t.sec)}</h3>${badge(clock(t.a)+'–'+clock(t.b))}</div><p>${safe(name(t.p))}</p>${conflict?'<span class="pill conflict-tag">⚠ Cruce con clase</span>':''}</div>`;
 }).join('')||'<p>Sin turnos este día.</p>')+'</section></details>'+
 `<details class="panel"><summary>Añadir turno puntual</summary><form id="assign"><div class="filters"><label>Sección<select name="section">${opts(sections(s).map(x=>[x.name,x.name]))}</select></label><label>Desde<select name="a">${opts(halfHours(6,23.5),12)}</select></label><label>Hasta<select name="b">${opts(halfHours(6.5,24),16)}</select></label><label>Trabajador<select name="person"></select></label></div><button>Asignar turno</button></form></details>`;
}
function suggestShift(){const f=document.querySelector('#assign');if(!f)return;
 const t={id:'new',sec:f.section.value,d:day,a:Number(f.a.value),b:Number(f.b.value)};
 const people=candidates(data.state,t);f.person.innerHTML=opts(people.map(x=>[x.id,x.name]))||'<option value="">Nadie disponible</option>';f.querySelector('button').disabled=!people.length;
}
function statusIcon(ok){
 return ok
  ?'<span class="status-icon" role="img" aria-label="En rango" title="En rango"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#16a34a"/><path d="M6 10.2l2.7 2.8L14.2 7.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'
  :'<span class="status-icon" role="img" aria-label="Revisar" title="Revisar"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2L19 17.5H1L10 2Z" fill="#facc15" stroke="#a16207" stroke-width="1.4" stroke-linejoin="round"/><path d="M10 7.5v4.5" stroke="#422006" stroke-width="2" stroke-linecap="round"/><circle cx="10" cy="14.5" r="1.1" fill="#422006"/></svg></span>';
}
function team(){
 const s=data.state;
 const rows=s.people.map(p=>{
 const work=s.shifts.filter(t=>t.p===p.id),r=ruleOf(s,p.contract),h=hours(s,p.id),d=new Set(work.map(t=>t.d)).size;
 const hasConflict=work.some(t=>s.classes.some(c=>c.p===p.id&&overlaps(c,t)));
 const ok=!employeeNeedsReview(s,p);
 const skillTags=p.skills.map(sk=>`<span class="pill sec-badge" style="--sec:${safe(sectionColor(s,sk))}">${safe(sk)}</span>`).join(' ');
 const alerts=(h>r.maxH?`<span class="over-tag">+${h-r.maxH}h sobre regla</span>`:'')+(hasConflict?'<span class="pill conflict-tag">⚠ Cruce con clase</span>':'');
 return '<article class="card person-card '+(hasConflict?'conflict-card':'sec-card')+'" style="--sec:'+safe(sectionColor(s,p.skills[0]))+'"><div class="line"><strong>'+safe(p.name)+'</strong>'+statusIcon(ok)+'</div><div class="skills-row">'+skillTags+'</div><p>'+(contractLabels[p.contract]||p.contract)+' · '+h+' / '+r.maxH+' h · '+d+' días</p>'+(alerts?'<div class="skills-row">'+alerts+'</div>':'')+'<div class="actions">'+button('edit-person','Editar',p.id,true)+button('person-classes','Clases',p.id,true)+button('employee-pin','PIN',p.id,true)+button('copy-employee-access','Copiar acceso',p.id,true)+button('whatsapp-employee-access','WhatsApp',p.id,true)+'</div></article>';
 });
 return title('Equipo','Jornada, sección y horas asignadas de cada persona.',s.people.length+' personas')+'<details id="team-edit" class="panel" '+(editOpen?'open':'')+'><summary>Añadir o editar empleado</summary>'+employeeForm(s,employeeId)+'</details><section class="grid people-grid">'+rows.join('')+'</section>';
}
function rules(){return '<h2>Reglas de jornada</h2><p>Los máximos se validan al asignar. Los mínimos se revisan en el resumen del equipo.</p>'+contractOrder.map(key=>{const r=ruleOf(data.state,key);return `<form class="panel" data-rule="${key}"><h2>${contractLabels[key]}</h2><div class="filters">${[['minH','Horas mínimas'],['maxH','Horas máximas'],['minD','Días mínimos'],['maxD','Días máximos']].map(([k,l])=>`<label>${l}<input type="number" min="${k==='minH'?0:1}" max="${k.endsWith('D')?7:80}" name="${k}" value="${r[k]}" required></label>`).join('')}<label>Duraciones por turno (h)<input name="lengths" value="${r.lengths.join(', ')}" required></label></div><button>Guardar reglas</button></form>`}).join('')+'<p class="muted">Con 20 h semanales puedes distribuir 5 × 4 h, 4 × 5 h o 2 × 8 h + 1 × 4 h.</p>'}
function classes(){
 const s=data.state;
 if(!s.people.length)return title('Clases','Añade empleados primero en Equipo.','0 franjas');
 if(!s.people.some(p=>p.id===classPersonId))classPersonId=s.people[0].id;
 const blocks=s.classes.filter(c=>c.p===classPersonId);
 return title('Clases del equipo','Registra las franjas de clase de cada persona para evitar cruces al asignar turnos.',blocks.length+' franjas')+
 `<div class="panel"><label>Empleado<select id="class-person">${opts(s.people.map(p=>[p.id,`${p.name} (${s.classes.filter(c=>c.p===p.id).length})`]),classPersonId)}</select></label></div>`+
 `<div class="panel"><h2>Horario universitario de ${safe(name(classPersonId))}</h2>${classGrid(blocks)}<form id="block"><div class="filters"><label>Día<select name="d">${opts(days.map((x,i)=>[i,x]))}</select></label><label>Desde<select name="a">${opts(halfHours(6,23.5),8)}</select></label><label>Hasta<select name="b">${opts(halfHours(6.5,24),10)}</select></label><button>Añadir clase</button></div></form></div>`+imagePanel(name(classPersonId))+`<details class="panel class-import"><summary><svg class="import-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h8M11 13v4"/></svg><span>Importar desde CSV</span><span class="import-chevron" aria-hidden="true">⌄</span></summary><div class="class-import-content"><form id="csv"><p>Reemplaza las franjas de ${safe(name(classPersonId))}. <a href="/horario-ejemplo.csv" download>Descargar ejemplo</a></p><label>Archivo CSV<input name="file" type="file" accept=".csv,text/csv" required></label><div class="actions"><button>Importar clases</button></div></form></div></details>`;
}
function employeeNeedsReview(s,p){
 const work=s.shifts.filter(t=>t.p===p.id),r=ruleOf(s,p.contract),h=hours(s,p.id),d=new Set(work.map(t=>t.d)).size;
 return h<r.minH||h>r.maxH||d<r.minD||d>r.maxD||work.some(t=>!r.lengths.includes(t.b-t.a)||s.classes.some(c=>c.p===p.id&&overlaps(c,t)));
}
function navTab(label){
 const count=label==='Coberturas'?(data.state.requests.filter(r=>['open','offered'].includes(r.state)).length+(data.leave_requests||[]).filter(r=>r.state==='pending').length):label==='Equipo'?data.state.people.filter(p=>employeeNeedsReview(data.state,p)).length:0;
 const description=count?(label==='Coberturas'?count+' solicitudes de cobertura pendientes':count+' empleados por revisar'):'';
 const icon=count?'<span class="nav-notification" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="nav-count">'+(count>99?'99+':count)+'</span></span>':'';
 return '<button data-tab="'+label+'" aria-current="'+(tab===label)+'"'+(count?' aria-label="'+label+', '+description+'" title="'+description+'"':'')+'><span>'+label+'</span>'+icon+'</button>';
}

function drawerTab(label){
 const paths={
  'Nómina':'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M9 10v11M15 10v11M7 2v4M17 2v4"/>',
  'Por día':'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  'Coberturas':'<path d="M4 7h15l-4-4M20 17H5l4 4M19 7l-4 4M5 17l4-4"/>',
  'Equipo':'<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 4v3"/>',
  'Clases':'<path d="m2 9 10-5 10 5-10 5-10-5ZM6 11v6c4 3 8 3 12 0v-6M22 9v7"/>',
  'Configuración':'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="8" cy="18" r="2" fill="currentColor"/>'
 };
 const icon='<svg class="drawer-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[label]+'</svg>';
 return navTab(label).replace('<span>'+label+'</span>','<span class="drawer-label">'+icon+'<span>'+label+'</span>'+(tab===label?'<span class="drawer-active-mark" aria-hidden="true">✓</span>':'')+'</span>');
}

const mobileMenu=document.createElement('dialog');
mobileMenu.id='mobile-menu';
mobileMenu.setAttribute('aria-labelledby','mobile-menu-title');
mobileMenu.setAttribute('closedby','any');
mobileMenu.innerHTML='<div class="mobile-menu-head"><h2 id="mobile-menu-title">Secciones</h2><button type="button" class="soft" id="mobile-menu-close" aria-label="Cerrar menú de secciones">✕</button></div><nav aria-label="Secciones del sistema"></nav>';
document.body.append(mobileMenu);
const menuButton=document.createElement('button');
menuButton.type='button';menuButton.id='mobile-menu-toggle';menuButton.className='soft';
menuButton.setAttribute('aria-label','Abrir menú de secciones');menuButton.setAttribute('aria-expanded','false');menuButton.setAttribute('aria-controls','mobile-menu');menuButton.setAttribute('aria-haspopup','dialog');menuButton.disabled=true;
menuButton.innerHTML='<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span class="mobile-menu-dot" hidden aria-hidden="true"></span>';
document.querySelector('header').prepend(menuButton);
const mobileView=matchMedia('(max-width:600px)');
menuButton.onclick=()=>{
 if(!mobileView.matches)return;
 mobileMenu.showModal();menuButton.setAttribute('aria-expanded','true');
 document.documentElement.classList.add('mobile-menu-open');
 mobileMenu.querySelector('[aria-current="true"]')?.focus();
};
mobileMenu.querySelector('#mobile-menu-close').onclick=()=>mobileMenu.close();
mobileMenu.addEventListener('close',()=>{
 menuButton.setAttribute('aria-expanded','false');document.documentElement.classList.remove('mobile-menu-open');
 if(mobileView.matches)menuButton.focus();
});
mobileView.addEventListener('change',e=>{if(!e.matches&&mobileMenu.open)mobileMenu.close()});
mobileMenu.addEventListener('click',e=>{
 const section=e.target.closest('[data-tab]');
 if(section){proposal=null;tab=section.dataset.tab;mobileMenu.close();render();if(tab==='Coberturas')save('read');window.scrollTo({top:0,behavior:'instant'});return}
 if(e.target===mobileMenu){const r=mobileMenu.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)mobileMenu.close()}
});
mobileMenu.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const controls=[...mobileMenu.querySelectorAll('button:not(:disabled)')].filter(el=>el.getClientRects().length);
 const first=controls[0],last=controls.at(-1);
 if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
});

function render(){

 const w=weekMeta(weekStart());
 const screens={Nómina:()=>roster(data.state,rosterArea,true,w.startIso),'Por día':daily,Coberturas:coverage,Equipo:team,Clases:classes,Configuración:()=>title('Configuración','Ajusta la dotación por sección y las jornadas del equipo.','Ajustes')+sectionForm(data.state,sectionId)+rules()};
 renderAccountButton(init);
 const weekNav=`<div class="week-nav" role="group" aria-label="Cambiar semana"><button type="button" class="soft" data-op="prev-week" aria-label="Semana anterior">‹</button><span>${safe(w.label)}</span><button type="button" class="soft" data-op="next-week" aria-label="Semana siguiente">›</button></div>`;
 app.innerHTML='<div class="mobile-section-bar"><strong>'+safe(tab)+'</strong>'+weekNav+'</div><nav class="desktop-nav" aria-label="Secciones">'+Object.keys(screens).map(navTab).join('')+weekNav+'</nav>'+screens[tab]();suggestShift();
 mobileMenu.querySelector('nav').innerHTML=Object.keys(screens).map(drawerTab).join('');
 menuButton.disabled=false;
 const alertCount=data.state.requests.filter(r=>['open','offered'].includes(r.state)).length+(data.leave_requests||[]).filter(r=>r.state==='pending').length+data.state.people.filter(p=>employeeNeedsReview(data.state,p)).length;
 menuButton.querySelector('.mobile-menu-dot').hidden=alertCount===0;
 menuButton.setAttribute('aria-label','Abrir menú de secciones'+(alertCount?', '+alertCount+' avisos pendientes':''));
 app.querySelectorAll('[data-staff-area]').forEach(el=>{el.open=false;const summary=el.querySelector('summary');summary.setAttribute('aria-haspopup','dialog');summary.setAttribute('aria-controls','staff-modal')});
}
async function save(op,args={}){
 if(busy)return;busy=true;
 const trigger=document.activeElement?.closest('button'),old=trigger?.textContent;
 const label=({read:'Actualizando la semana…',plan:'Asignando turnos…',offer:'Enviando propuesta…',classes:'Guardando horario…',copy_week:'Copiando semana anterior…'})[op]||'Guardando cambios…';
 clearTimeout(timer);notice.textContent=label;notice.classList.add('pending');app.setAttribute('aria-busy','true');app.inert=true;
 if(trigger){trigger.textContent=label;trigger.disabled=true}
 try{data=await action(op,args);proposal=null;render();flash(op==='read'?'Semana actualizada':op==='plan'?(args.plan.length===1?'1 turno asignado':args.plan.length+' turnos asignados'):op==='copy_week'?'Turnos copiados de la semana anterior':'Cambio guardado');return true}
 catch(e){flash(e.message);if(op==='plan'){proposal=null;render()}return false}
 finally{busy=false;app.inert=false;app.removeAttribute('aria-busy');notice.classList.remove('pending');if(trigger?.isConnected){trigger.textContent=old;trigger.disabled=false}}
}
function halfHours(from,to){const out=[];for(let h=from;h<=to;h+=0.5)out.push([h,clock(h)]);return out}
function openShiftModal(pid,d,editId,startHint){
 const s=data.state,p=person(pid);if(!p)return;
 const r=ruleOf(s,p.contract),skills=p.skills.length?p.skills:sections(s).map(z=>z.name);
 const dayClasses=s.classes.filter(c=>c.p===pid&&c.d===d).sort((x,y)=>x.a-y.a);
 const dayShifts=s.shifts.filter(t=>t.p===pid&&t.d===d).sort((x,y)=>x.a-y.a);
 if(editId===undefined&&startHint===undefined&&dayShifts.length)editId=dayShifts[0].id;
 const editing=editId?dayShifts.find(t=>t.id===editId):null;
 const dur0=r.lengths[0]||8;
 let defaultA=editing?editing.a:(startHint!==undefined?startHint:12);
 if(!editing&&startHint===undefined&&(dayShifts.length||dayClasses.length)){
  const order=[...Array.from({length:Math.max(0,(24-dur0-12)*2+1)},(_,i)=>12+i*0.5),...Array.from({length:10},(_,i)=>7+i*0.5)];
  for(const h of order){
   if(h+dur0>24)continue;
   const probe={d,a:h,b:h+dur0};
   if(![...dayShifts,...dayClasses].some(x=>overlaps(x,probe))){defaultA=h;break}
  }
 }
 const defaultB=editing?editing.b:Math.min(24,defaultA+dur0);
 const existingHtml=dayShifts.length?`<div class="modal-shifts">${dayShifts.map(t=>`<div class="line row"><span>${clock(t.a)}–${clock(t.b)} · ${safe(t.sec)}</span><span class="actions">${editing?.id===t.id?'<small class="muted">Editando</small>':`<button type="button" class="soft" data-edit-shift="${safe(t.id)}">Editar</button>`}<button type="button" class="soft danger" data-del-shift="${safe(t.id)}">Quitar</button></span></div>`).join('')}</div>`:'';
 modal.innerHTML=`<form id="modal-assign" method="dialog"><h1 id="shift-modal-title">${safe(p.name)} · ${days[d]}</h1><p class="muted">${contractLabels[p.contract]||p.contract} · Duración permitida: ${r.lengths.join(', ')} h · Lleva ${hours(s,pid)}/${r.maxH} h</p>${existingHtml}${dayClasses.length?`<p class="danger">Clases hoy: ${dayClasses.map(c=>`${clock(c.a)}–${clock(c.b)}`).join(', ')}</p>`:''}<div class="filters"><label>Sección<select name="section">${opts(skills.map(x=>[x,x]),editing?editing.sec:skills[0])}</select></label><label>Entrada<select name="a" autofocus>${opts(halfHours(6,23.5),defaultA)}</select></label><label>Salida<select name="b">${opts(halfHours(6.5,24),defaultB)}</select></label></div><p id="modal-status" role="status"></p><div class="actions"><button type="submit">${editing?'Guardar cambios':'Asignar turno'}</button>${editing?'<button type="button" class="soft" id="modal-new">Nuevo</button>':''}<button type="button" class="soft" id="modal-cancel">Cancelar</button></div></form>`;
 const form=modal.querySelector('#modal-assign'),status=modal.querySelector('#modal-status'),submit=form.querySelector('button[type="submit"]');
 const otherShifts=dayShifts.filter(t=>t.id!==editId);
 const baseH=hours(s,pid)-(editing?editing.b-editing.a:0);
 function validate(){
  const a=Number(form.a.value),b=Number(form.b.value),dur=b-a,sec=form.section.value;
  const cand={id:editId||'new',p:pid,sec,d,a,b};
  let err='';const warns=[];
  if(dur<=0)err='La hora de salida debe ser posterior a la entrada.';
  else if(otherShifts.some(t=>overlaps(t,cand)))err='Choca con otro turno del día.';
  else if((s.time_off||[]).some(x=>x.p===pid&&x.d===d))err='Tiene un permiso aprobado o pendiente de relevo para este día.';
  if(!err){
   if(!r.lengths.includes(dur))warns.push(`Duración (${dur} h) fuera de las reglas (${r.lengths.join(', ')} h).`);
   if(baseH+dur>r.maxH)warns.push(`Supera el máximo semanal (${baseH+dur}/${r.maxH} h · +${baseH+dur-r.maxH} h extra).`);
   const usedDays=new Set([...s.shifts.filter(t=>t.p===pid&&t.id!==editId),cand].map(t=>t.d)).size;
   if(usedDays>r.maxD)warns.push(`Supera el máximo de días (${usedDays}/${r.maxD}).`);
   const classHits=dayClasses.filter(c=>overlaps(c,cand)).map(c=>`${clock(c.a)}–${clock(c.b)}`);
   if(classHits.length)warns.push(`Se solapa con clase (${classHits.join(', ')}).`);
  }
  if(err){
   status.textContent=err;status.className='danger';
   submit.textContent=editing?'Guardar cambios':'Asignar turno';
   submit.className='';
  }else if(warns.length){
   status.innerHTML=warns.map(w=>`<div>⚠ ${safe(w)}</div>`).join('');
   status.className='modal-alert';
   submit.textContent=editing?'Guardar con alerta':'Asignar con alerta';
   submit.className='warn-btn';
  }else{
   status.textContent=`Duración: ${dur} h · Válido`;
   status.className='muted';
   submit.textContent=editing?'Guardar cambios':'Asignar turno';
   submit.className='';
  }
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
const staffModal=document.createElement('dialog');
staffModal.id='staff-modal';
staffModal.setAttribute('aria-labelledby','staff-modal-title');
staffModal.setAttribute('aria-describedby','staff-modal-description');
staffModal.innerHTML='<div class="staff-modal-head"><div><h2 id="staff-modal-title" tabindex="-1"></h2><p id="staff-modal-description">Personal capacitado y libre durante toda la franja. Revisa las alertas de jornada antes de asignar.</p></div><button type="button" id="staff-modal-close" class="soft" aria-label="Cerrar trabajadores disponibles">Cerrar</button></div><p id="staff-modal-status" role="status" aria-live="polite" aria-atomic="true"></p><div id="staff-modal-body"></div>';
document.body.append(staffModal);
const staffBody=staffModal.querySelector('#staff-modal-body'),staffStatus=staffModal.querySelector('#staff-modal-status');
let staffSection='',staffDay=0,staffSaving=false;
function refreshStaffBody(){
 const card=[...app.querySelectorAll('[data-staff-area]')].find(el=>el.dataset.staffArea===staffSection);
 staffBody.innerHTML=card?.querySelector('.staff-options')?.innerHTML||'<p class="staff-ok">✓ La dotación de esta sección ya está cubierta.</p>';
 staffBody.querySelectorAll('[data-staff-person]').forEach(btn=>{
  btn.setAttribute('aria-label','Asignar a '+person(btn.dataset.staffPerson)?.name+' de '+clock(Number(btn.dataset.staffA))+' a '+clock(Number(btn.dataset.staffB))+(btn.classList.contains('warn-btn')?' con alerta de jornada':''));
 });
}
function openStaffModal(section,d){
 staffSection=section;staffDay=d;staffStatus.textContent='';
 staffModal.querySelector('#staff-modal-title').textContent=section+' · '+days[d];
 refreshStaffBody();
 staffModal.showModal();staffModal.querySelector('h2').focus();
}
staffModal.querySelector('#staff-modal-close').onclick=()=>staffModal.close();
staffModal.addEventListener('close',()=>{
 const opener=[...app.querySelectorAll('[data-staff-area]')].find(el=>el.dataset.staffArea===staffSection)?.querySelector('summary');
 (opener||app.querySelector('#day')||app.querySelector('[data-tab="Coberturas"]'))?.focus();
});
staffModal.addEventListener('cancel',e=>{if(staffSaving)e.preventDefault()});
staffModal.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const controls=[...staffModal.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'));
 if(!controls.length){e.preventDefault();staffModal.querySelector('h2').focus();return}
 const first=controls[0],last=controls.at(-1),active=document.activeElement;
 if(e.shiftKey&&(active===first||!controls.includes(active))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(active===last||!controls.includes(active))){e.preventDefault();first.focus()}
});

staffBody.onclick=async e=>{
 const btn=e.target.closest('[data-staff-person]');if(!btn||staffSaving)return;
 const person=btn.dataset.staffPerson,a=Number(btn.dataset.staffA),b=Number(btn.dataset.staffB);
 if(!staffingWorkers(data.state,staffSection,staffDay,a,b).some(w=>w.p.id===person)){
 staffStatus.textContent='La disponibilidad cambió. Actualiza la semana.';return;
 }
 staffSaving=true;staffBody.inert=true;staffBody.setAttribute('aria-busy','true');
 staffModal.querySelector('#staff-modal-close').disabled=true;
 btn.disabled=true;btn.textContent='Asignando…';staffStatus.textContent='Guardando la asignación…';staffStatus.classList.add('pending');
 try{
 const ok=await save('assign',{person,section:staffSection,d:staffDay,a,b});
 if(ok){refreshStaffBody();staffStatus.textContent='Turno asignado. Disponibilidad actualizada.'}
 else{btn.disabled=false;btn.textContent='Reintentar asignación';staffStatus.textContent=notice.textContent}
 }finally{
 staffSaving=false;staffBody.inert=false;staffBody.removeAttribute('aria-busy');staffStatus.classList.remove('pending');staffModal.querySelector('#staff-modal-close').disabled=false;
 staffStatus.tabIndex=-1;staffStatus.focus();
 }
};



const planModal=document.createElement('dialog');
planModal.id='plan-modal';
planModal.setAttribute('aria-labelledby','plan-modal-title');
planModal.setAttribute('aria-describedby','plan-modal-description');
planModal.innerHTML='<div class="plan-modal-head"><div><h2 id="plan-modal-title" tabindex="-1">Propuesta semanal</h2><p id="plan-modal-description">Revisa los turnos propuestos y desmarca los que prefieras omitir.</p></div><button type="button" class="soft" id="plan-close">Cerrar</button></div><p id="plan-status" role="status" aria-live="polite" aria-atomic="true"></p><div id="plan-body"></div>';
document.body.append(planModal);
const planStatus=planModal.querySelector('#plan-status'),planBody=planModal.querySelector('#plan-body'),planClose=planModal.querySelector('#plan-close');
let planSaving=false,planRun=0,planSnapshot=null;
function groupedProposal(){
 const indexed=proposal.map((t,i)=>({...t,index:i}));
 const dates=weekMeta(weekStart()).dates;
 return days.map((label,d)=>{
  const turns=indexed.filter(t=>t.d===d);
  if(!turns.length)return '';
  const areas=[...new Set(turns.map(t=>t.sec))].sort((a,b)=>a.localeCompare(b,'es'));
  return '<details class="plan-day" data-plan-day="'+d+'"><summary><span class="plan-day-name">'+label+' '+dates[d].getUTCDate()+'</span><span class="plan-day-count" data-day-count="'+d+'"></span><span class="plan-day-chevron" aria-hidden="true">⌄</span></summary><div class="plan-day-content"><div class="plan-day-tools"><label><input type="checkbox" data-select-day="'+d+'" checked> Seleccionar todo el '+label.toLowerCase()+'</label></div>'+areas.map(area=>'<section class="plan-section" aria-labelledby="plan-section-'+d+'-'+areas.indexOf(area)+'"><h4 id="plan-section-'+d+'-'+areas.indexOf(area)+'"><span class="pill sec-badge" style="--sec:'+safe(sectionColor(data.state,area))+'">'+safe(area)+'</span></h4><div class="grid plan-grid">'+turns.filter(t=>t.sec===area).sort((a,b)=>a.a-b.a||name(a.p).localeCompare(name(b.p),'es')).map(t=>'<label class="plan-row"><input name="pick" type="checkbox" checked value="'+t.index+'"><span><strong>'+safe(name(t.p))+'</strong><br>'+clock(t.a)+'–'+clock(t.b)+'</span></label>').join('')+'</div></section>').join('')+'</div></details>';
 }).join('');
}
function openPlanModal(){
 const run=++planRun;
 planBody.replaceChildren();planStatus.textContent='Buscando turnos para completar la semana…';planStatus.classList.add('pending');
 planModal.querySelector('h2').textContent='Propuesta · '+weekMeta(weekStart()).label;
 planModal.showModal();planModal.querySelector('h2').focus();
 requestAnimationFrame(()=>setTimeout(()=>{
  if(!planModal.open||run!==planRun)return;
  try{
   planSnapshot=structuredClone(data.state);proposal=weeklyPlan(planSnapshot,sections(planSnapshot));
   planStatus.textContent=proposal.length?proposal.length+' turnos propuestos.':'No hay turnos adicionales que encajen en los huecos de esta semana con las reglas actuales.';
   if(!proposal.length)return;
   planBody.innerHTML='<form id="plan"><div class="plan-days">'+groupedProposal()+'</div><div class="plan-modal-footer"><span id="plan-count" role="status" aria-live="polite" aria-atomic="true"></span><button type="submit">Asignar seleccionados</button><button type="button" class="soft" id="plan-discard">Descartar</button></div></form>';
   planBody.querySelector('#plan-discard').onclick=()=>planModal.close();
   const form=planBody.querySelector('form'),submit=form.querySelector('[type=submit]');
   function count(){
    const n=form.querySelectorAll('[name=pick]:checked').length;
    planBody.querySelector('#plan-count').textContent=n+' de '+proposal.length+' seleccionados';submit.disabled=n===0;
    form.querySelectorAll('[data-plan-day]').forEach(group=>{
     const choices=[...group.querySelectorAll('[name=pick]')],selected=choices.filter(el=>el.checked).length;
     const bulk=group.querySelector('[data-select-day]');
     bulk.checked=selected===choices.length;bulk.indeterminate=selected>0&&selected<choices.length;
     group.querySelector('[data-day-count]').textContent=selected+' / '+choices.length+' seleccionados';
    });
   }
   form.onchange=e=>{
    if(e.target.matches('[data-select-day]'))e.target.closest('[data-plan-day]').querySelectorAll('[name=pick]').forEach(el=>{el.checked=e.target.checked});
    count();
   };count();
   form.onsubmit=async e=>{
    e.preventDefault();if(planSaving)return;
    const chosen=[...form.querySelectorAll('[name=pick]:checked')].map(el=>proposal[Number(el.value)]);if(!chosen.length)return;
    planSaving=true;planBody.inert=true;planBody.setAttribute('aria-busy','true');planClose.disabled=true;
    submit.textContent='Asignando…';planStatus.textContent='Guardando '+chosen.length+' turnos…';planStatus.classList.add('pending');
    try{
     const ok=await save('plan',{expected:planSnapshot,plan:chosen});
     planBody.replaceChildren();
     planStatus.textContent=ok?chosen.length+' turnos asignados. La nómina está actualizada.':notice.textContent+' Cierra y vuelve a generar la propuesta.';
    }finally{
     planSaving=false;planBody.inert=false;planBody.removeAttribute('aria-busy');planClose.disabled=false;planStatus.classList.remove('pending');planStatus.tabIndex=-1;planStatus.focus();
    }
   };
  }catch(e){planStatus.textContent='No se pudo generar la propuesta. '+e.message}
  finally{planStatus.classList.remove('pending')}
 },0));
}
planClose.onclick=()=>planModal.close();
planModal.addEventListener('cancel',e=>{if(planSaving)e.preventDefault()});
planModal.addEventListener('close',()=>{planRun++;proposal=null;app.querySelector('[data-op=draft]')?.focus()});
planModal.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const controls=[...planModal.querySelectorAll('button:not(:disabled),input:not(:disabled),summary')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'));
 if(!controls.length){e.preventDefault();planModal.querySelector('h2').focus();return}
 const first=controls[0],last=controls.at(-1),active=document.activeElement;
 if(e.shiftKey&&(active===first||!controls.includes(active))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(active===last||!controls.includes(active))){e.preventDefault();first.focus()}
});

async function switchWeek(targetIso){
 try{data=await openRoom(targetIso);proposal=null;render();flash('Semana del '+weekMeta(targetIso).label)}
 catch(e){flash(e.message)}
}
app.addEventListener('toggle',e=>{if(e.target.id==='team-edit')editOpen=e.target.open},true);
app.onclick=e=>{
 const summary=e.target.closest('[data-staff-area] > summary');
 if(summary){e.preventDefault();openStaffModal(summary.parentElement.dataset.staffArea,day);return}
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.staffPerson){
 const person=b.dataset.staffPerson,section=b.dataset.staffSection,d=Number(b.dataset.staffDay),a=Number(b.dataset.staffA),end=Number(b.dataset.staffB);
 const available=staffingWorkers(data.state,section,d,a,end).some(x=>x.p.id===person);
 if(!available){flash('La disponibilidad cambió. Actualiza la semana.');return}
 return save('assign',{person,section,d,a,b:end});
 }
 if(b.dataset.pickDay!==undefined){day=Number(b.dataset.pickDay);render();return}
 if(b.id==='show-image'||b.id==='remove-image'){handleImage(b.id==='show-image'?'read':'remove',null,classPersonId).catch(e=>flash(e.message));return}
 if(b.dataset.swatch){const inp=document.querySelector('#section [name=color]');if(inp)inp.value=b.dataset.swatch;document.querySelectorAll('.swatch').forEach(sw=>sw.setAttribute('aria-pressed',sw===b));return}
 if(b.dataset.classSlot){const [d,h]=b.dataset.classSlot.split('|').map(Number);const f=document.querySelector('#block');if(f){f.d.value=String(d);f.a.value=String(h);f.b.value=String(Math.min(24,h+1));f.b.focus()}return}
 if(b.dataset.cell){const [pid,d,h]=b.dataset.cell.split('|');openShiftModal(pid,Number(d),h!==undefined?'':undefined,h!==undefined?Number(h):undefined);return}
 if(b.dataset.tab){proposal=null;tab=b.dataset.tab;render();if(tab==='Coberturas')save('read');return}const op=b.dataset.op,id=b.dataset.id;if(!op)return;
 if(op==='prev-week')return switchWeek(shiftIso(weekStart(),-7));
 if(op==='next-week')return switchWeek(shiftIso(weekStart(),7));
 if(op==='copy-prev-week')return save('copy_week',{from_week:shiftIso(weekStart(),-7)});
 if(op==='leave-approve'||op==='leave-deny'){return decidePermission(id,op==='leave-approve'?'approve':'deny',b.dataset.date)}
 if(op==='whatsapp-employee-access'){shareEmployeeWhatsApp(id,b);return}
 if(op==='copy-employee-access'){copyEmployeeAccess(id,b);return}
 if(op==='employee-pin'){openEmployeePin(id);return}
 if(op==='person-classes'){classPersonId=id;tab='Clases';render();return}
 if(op==='edit-person'){employeeId=id;editOpen=true;render();const field=document.querySelector('#employee [name=name]');field.focus();field.scrollIntoView({block:'center'});return}
 if(op==='draft'){openPlanModal();return}
 if(op==='whatsapp-schedule'){shareWeeklySchedule(data.state,weekStart(),b,flash);return}
 if(op==='png'){b.disabled=true;const label=b.textContent;b.textContent='Preparando PNG…';requestAnimationFrame(()=>setTimeout(()=>exportPng(data.state,weekStart()).then(()=>flash('PNG listo para descargar')).catch(e=>flash(e.message)).finally(()=>{b.disabled=false;b.textContent=label}),0));return}
 if(op==='remove-class'){const list=data.state.classes.filter(c=>c.p===classPersonId).filter((_,i)=>i!==Number(id));return save('classes',{person:classPersonId,blocks:list})}
 save(op,{shift:id,person:op==='offer'?document.getElementById('cand-'+id).value:undefined});};
app.onchange=e=>{if(e.target.matches('#section [name=color]')){document.querySelectorAll('.swatch').forEach(sw=>sw.setAttribute('aria-pressed',sw.dataset.swatch===e.target.value));return}if(e.target.id==='class-person'){classPersonId=e.target.value;render();return}if(e.target.id==='roster-area'){rosterArea=e.target.value;render();document.querySelector('#roster-area')?.focus();return}if(e.target.id==='employee-picker'){employeeId=e.target.value;render();return}if(e.target.id==='section-picker'){sectionId=e.target.value;render();return}if(e.target.id==='day'){day=Number(e.target.value);render()}else if(e.target.closest('#assign')&&e.target.name!=='person')suggestShift()};
app.onsubmit=async e=>{e.preventDefault();const f=e.target,fields=Object.fromEntries(new FormData(f));
 try{const form=new FormData(f);

 if(f.id==='scan-review'){
  const blocks=[...f.querySelectorAll('.filters')].filter(r=>r.querySelector('[name=use]').checked).map(r=>({d:Number(r.querySelector('select').value),a:hour(r.querySelector('[name=a]').value),b:hour(r.querySelector('[name=b]').value)}));
  if(!blocks.length||blocks.some(b=>b.b<=b.a))throw Error('Selecciona franjas con el fin posterior al inicio.');
  return save('classes',{person:classPersonId,blocks});
 }
 if(f.id==='class-image')return await handleImage('save',fields.file,classPersonId);
 if(f.id==='section')return save('section',{name:fields.name,min:+fields.min,a:hour(fields.a),b:hour(fields.b),days:form.getAll('days').map(Number),color:fields.color});
 if(f.id==='employee')return save('employee',{id:employeeId,name:fields.name,contract:fields.contract,skills:[...new Set([fields.home,...form.getAll('extra')])]});
 if(f.id==='csv'){if(fields.file.size>24000)throw Error('Máximo 24 KB por horario');return await save('classes',{person:classPersonId,blocks:parseClasses(await fields.file.text())})}
 if(f.id==='block'){const a=Number(fields.a),b=Number(fields.b);if(b<=a)throw Error('La hora de salida debe ser posterior a la entrada.');const cur=data.state.classes.filter(c=>c.p===classPersonId);return save('classes',{person:classPersonId,blocks:[...cur,{d:Number(fields.d),a,b}]})}
 if(f.id==='assign')return save('assign',{...fields,d:day,a:Number(fields.a),b:Number(fields.b)});
 if(f.dataset.rule)return save('rule',{contract:f.dataset.rule,rule:{minH:+fields.minH,maxH:+fields.maxH,minD:+fields.minD,maxD:+fields.maxD,lengths:fields.lengths.split(',').map(v=>Number(v.trim()))}});
 }catch(e){flash(e.message)}};
async function employeeAccessText(id){
 const p=person(id);if(!p)throw Error('Empleado no encontrado.');
 const credential=await action('pin_info',{person:id});
 if(!credential.active)throw Error('El acceso de '+p.name+' está desactivado. Habilítalo desde PIN.');
 return 'Tu acceso a TurnoListo\nNombre: '+p.name+'\nPIN: '+credential.pin+'\nEntra en: '+location.origin+'/\nElige Empleado, selecciona tu nombre e introduce el PIN.';
}
async function copyEmployeeAccess(id,trigger){
 const p=person(id);if(!p||trigger.disabled)return;
 const label=trigger.textContent;trigger.disabled=true;trigger.textContent='Preparando…';trigger.setAttribute('aria-busy','true');
 try{
  const text=await employeeAccessText(id);
  try{await navigator.clipboard.writeText(text);flash('Acceso de '+p.name+' copiado.')}
  catch{showAccessCopy(text,id)}
 }catch(e){flash(e.message)}
 finally{trigger.disabled=false;trigger.textContent=label;trigger.removeAttribute('aria-busy')}
}
async function shareEmployeeWhatsApp(id,trigger){
 if(trigger.disabled)return;
 // Open during the tap so mobile browsers retain the user activation.
 let popup;try{popup=window.open('about:blank','_blank');if(popup){popup.opener=null;popup.document.title='Preparando acceso';popup.document.body.textContent='Preparando el mensaje para WhatsApp…'}}catch{popup=null}
 const label=trigger.textContent;trigger.disabled=true;trigger.textContent='Preparando…';trigger.setAttribute('aria-busy','true');
 try{
  const text=await employeeAccessText(id),url='https://wa.me/?text='+encodeURIComponent(text);
  if(popup&&!popup.closed){popup.location.replace(url);flash('Mensaje preparado para compartir por WhatsApp.')}
  else showAccessCopy(text,id,url);
 }catch(e){if(popup&&!popup.closed)popup.close();flash(e.message)}
 finally{trigger.disabled=false;trigger.textContent=label;trigger.removeAttribute('aria-busy')}
}
function showAccessCopy(text,personId,whatsappUrl){
 const dialog=document.createElement('dialog');dialog.id='copy-access-modal';dialog.setAttribute('aria-labelledby','copy-access-title');
 dialog.innerHTML='<h2 id="copy-access-title">Compartir acceso</h2><p>El navegador no permitió la copia automática. Puedes copiar el texto de abajo.</p><label>Datos de acceso<textarea rows="7" readonly></textarea></label><p role="status" aria-live="polite"></p><div class="actions"><button type="button" class="copy-access">Copiar texto</button><button type="button" class="soft copy-close">Cerrar</button></div>';
 const area=dialog.querySelector('textarea'),status=dialog.querySelector('[role=status]');area.value=text;
 if(whatsappUrl){
 dialog.querySelector('h2').textContent='Compartir por WhatsApp';
 dialog.querySelector('p').textContent='Pulsa Abrir WhatsApp para elegir a quién enviarle estos datos.';
 const link=document.createElement('a');link.href=whatsappUrl;link.target='_blank';link.rel='noopener noreferrer';link.className='button';link.textContent='Abrir WhatsApp';
 dialog.querySelector('.actions').prepend(link);
 }
 dialog.querySelector('.copy-access').onclick=async()=>{
  area.focus();area.select();
  try{await navigator.clipboard.writeText(text);status.textContent='Datos copiados.'}
  catch{status.textContent='Mantén pulsado el texto y elige Copiar, o usa Ctrl+C en PC.'}
 };
 dialog.querySelector('.copy-close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{dialog.remove();[...app.querySelectorAll(whatsappUrl?'[data-op=whatsapp-employee-access]':'[data-op=copy-employee-access]')].find(b=>b.dataset.id===personId)?.focus()},{once:true});
 document.body.append(dialog);dialog.showModal();area.focus();area.select();
 dialog.addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const controls=[area,...dialog.querySelectorAll('button,a[href]')],first=controls[0],last=controls.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
 });
}

const pinModal=document.createElement('dialog');pinModal.id='employee-pin-modal';pinModal.setAttribute('aria-labelledby','employee-pin-title');document.body.append(pinModal);
async function openEmployeePin(id){
 const p=person(id);if(!p)return;pinModal.dataset.person=id;
 pinModal.innerHTML='<div class="account-head"><h2 id="employee-pin-title" tabindex="-1">PIN · '+safe(p.name)+'</h2><button type="button" id="pin-close" class="soft">Cerrar</button></div><p id="pin-status" role="status" aria-live="polite">Cargando PIN…</p><form id="employee-pin-form" hidden><label>PIN de seis dígitos<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="off" required></label><div class="actions"><button type="button" class="soft" id="pin-show" aria-pressed="false">Mostrar PIN</button><button type="button" class="soft" id="pin-generate">Generar otro PIN</button></div><label class="checkbox-line"><input name="active" type="checkbox"> Acceso de empleado habilitado</label><p class="muted">Comparte este código solo con la persona indicada. Guardar cierra sus sesiones anteriores.</p><button>Guardar PIN y acceso</button></form>';
 const close=pinModal.querySelector('#pin-close'),form=pinModal.querySelector('form'),status=pinModal.querySelector('#pin-status');
 let saving=false;close.onclick=()=>pinModal.close();pinModal.oncancel=e=>{if(saving)e.preventDefault()};
 pinModal.showModal();pinModal.querySelector('h2').focus();status.className='pending';
 try{const result=await action('pin_info',{person:id});if(!pinModal.open)return;form.pin.value=result.pin;form.active.checked=result.active;form.hidden=false;status.textContent='El empleado entra con su nombre y este código.'}
 catch(e){status.textContent=e.message}finally{status.classList.remove('pending')}
 form.querySelector('#pin-show').onclick=e=>{const show=form.pin.type==='password';form.pin.type=show?'text':'password';e.currentTarget.textContent=show?'Ocultar PIN':'Mostrar PIN';e.currentTarget.setAttribute('aria-pressed',String(show))};
 form.querySelector('#pin-generate').onclick=()=>{const n=new Uint32Array(1);crypto.getRandomValues(n);form.pin.value=String(n[0]%1000000).padStart(6,'0');status.textContent='Nuevo código preparado. Pulsa Guardar para activarlo.'};
 form.onsubmit=async e=>{
 e.preventDefault();if(saving)return;saving=true;form.inert=true;close.disabled=true;status.textContent='Guardando acceso…';status.className='pending';
 try{await action('pin_set',{person:id,pin:form.pin.value,active:form.active.checked});status.textContent='PIN y acceso guardados. Las sesiones anteriores se han cerrado.'}
 catch(e){status.textContent=e.message}finally{saving=false;form.inert=false;close.disabled=false;status.classList.remove('pending');status.tabIndex=-1;status.focus()}
 };
}
pinModal.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const controls=[...pinModal.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'));
 if(!controls.length){e.preventDefault();pinModal.querySelector('h2').focus();return}
 const first=controls[0],last=controls.at(-1),current=document.activeElement;
 if(e.shiftKey&&(current===first||!controls.includes(current))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(current===last||!controls.includes(current))){e.preventDefault();first.focus()}
});
pinModal.addEventListener('close',()=>{pinModal.replaceChildren();[...app.querySelectorAll('[data-op=employee-pin]')].find(b=>b.dataset.id===pinModal.dataset.person)?.focus()});

async function init(){
 if(hasWorkerSession()){await showWorker(()=>showLogin(init));return}
 if(!hasSession()){showLogin(init);return}
 app.innerHTML='<p class="pending" role="status">Abriendo la semana…</p>';
 try{data=await openRoom();document.body.classList.remove('signed-out');render()}
 catch(e){if(!hasSession()){showLogin(init);return}app.replaceChildren();const message=document.createElement('p');message.textContent=e.message;const retry=document.createElement('button');retry.textContent='Reintentar';retry.onclick=init;app.append(message,retry)}
}
window.addEventListener('tl-signed-out',()=>{data=null;proposal=null;mobileMenu.close();menuButton.disabled=true;mobileMenu.querySelector('nav').replaceChildren();document.querySelectorAll('dialog[open]').forEach(d=>d.close());showLogin(init)});
init();