import {openEmployeeProfile} from './employee-profile.js';
import {shareWeeklySchedule} from './schedule-share.js';
import {hasWorkerSession,showWorker} from './worker.js';
import {showLogin,renderAccountButton,openUserManagement} from './account.js';
import {explainWeeklyPlan} from '../domain/planner.js';
import {roster,dayTimeline,exportPng,staffing,staffingWorkers,sections,weekMeta,shiftIso,sectionColor} from './roster.js';
import {sectionForm,slotRow,contractOrder,contractLabels} from './manage.js';
import {days,clock,hour,hours,candidates,overlaps,classOverlaps,blocksTimeOff} from '../domain/week.js';
import {openRoom,action,weekStart,hasSession,currentAccount} from '../data/room.js';

const app=document.querySelector('#app'),notice=document.querySelector('#notice'),modal=document.querySelector('#shift-modal');
let proposal=null,rosterArea='',payrollView='week';
let sectionId='';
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
 const span=r.a!=null?`${clock(Number(r.a))}–${clock(Number(r.b))}`:'Todo el día';
 return '<article class="card"><div class="line"><h3>'+safe(name(r.person))+'</h3>'+badge(states[r.state],r.state==='pending'||r.state==='covering')+'</div><p><strong>'+safe(date)+'</strong> · '+safe(span)+'</p>'+(r.reason?'<p>'+safe(r.reason)+'</p>':'')+(r.state==='pending'?'<p class="muted">Si tiene turnos'+(r.a!=null?' en esa franja':'')+', el permiso se confirma cuando se cubran.</p><div class="actions"><button type="button" data-op="leave-approve" data-id="'+r.id+'" data-date="'+r.day+'">Aprobar y buscar relevo</button><button type="button" class="soft" data-op="leave-deny" data-id="'+r.id+'" data-date="'+r.day+'">Denegar</button></div>':r.state==='covering'?'<p class="muted">Esperando la aceptación de los relevos.</p>':'')+'</article>';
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
 body=choices.length?`<label>Persona disponible<select id="cand-${t.id}">${opts(choices.map((p,i)=>[p.id,p.name+' · '+hours(s,p.id)+' h asignadas'+(i===0?' · sugerencia':'')]),r.to||choices[0].id)}</select></label><p class="muted">Conoce la sección, tiene la franja libre y cabe en su contrato. Prioriza sección principal, día libre y menor % de jornada.</p>${button('offer',offered?'Actualizar propuesta':'Proponer cobertura',t.id)}`:'<p>Nadie disponible para este turno.</p>';
 body+=' '+button('deny','Denegar permiso',t.id,true);
 }
 const status={open:'Por cubrir',offered:'Esperando respuesta',accepted:'Cobertura confirmada',denied:'Permiso denegado'}[r.state];
 return `<article class="card sec-card" style="--sec:${safe(sectionColor(s,t.sec))}"><div class="line"><h2>${safe(name(r.owner))} pide permiso</h2>${badge(status,open||offered)}</div><div class="slot">${slot(t)}</div><p><span class="pill sec-badge">${safe(t.sec)}</span> · ${t.b-t.a} horas${r.to?' · '+(offered?'Propuesta a ':'Cubre ')+safe(name(r.to)):''}</p>${body}</article>`;
 }).join('')+'</section><section class="panel"><div class="line"><h2>Dotación del '+days[day].toLowerCase()+'</h2><label>Día<select id="day">'+opts(days.map((n,i)=>[i,n]),day)+'</select></label></div>'+staffing(s,day)+'</section>'+button('read','Actualizar', '',true);
}
function daily(){
 const s=data.state, all=s.shifts.filter(t=>t.d===day).sort((a,b)=>a.a-b.a),w=weekMeta(weekStart());
 return dayTimeline(s,day,rosterArea,w.startIso)+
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
 return '<article class="card person-card '+(hasConflict?'conflict-card':'sec-card')+'" style="--sec:'+safe(sectionColor(s,p.skills[0]))+'"><div class="line"><strong>'+safe(p.name)+'</strong>'+statusIcon(ok)+'</div><div class="skills-row">'+skillTags+'</div><p>'+(contractLabels[p.contract]||p.contract)+' · '+h+' / '+r.maxH+' h · '+d+' días</p>'+(alerts?'<div class="skills-row">'+alerts+'</div>':'')+'<div class="actions">'+button('open-profile','Abrir ficha',p.id,true)+button('whatsapp-employee-access','WhatsApp',p.id,true)+'</div></article>';
 });
 return title('Equipo','Datos, clases y acceso de cada persona.',s.people.length+' personas')+'<div class="actions team-toolbar">'+button('open-profile','Añadir empleado','',false)+'</div><section class="grid people-grid">'+rows.join('')+'</section>';
}
function rules(){
 const buf=Number(data.state.classBuffer||0);
 return `<form id="class-buffer-form" class="panel"><h2>Margen entre clases y turnos</h2><p>Evita que el relleno automático asigne turnos pegados al inicio o salida de clases universitarias.</p><div class="filters"><label>Margen de traslado<select name="classBuffer"><option value="0" ${buf===0?'selected':''}>Sin margen (0 min)</option><option value="0.5" ${buf===0.5?'selected':''}>30 min (recomendado)</option><option value="1" ${buf===1?'selected':''}>60 min</option></select></label></div><button>Guardar margen</button></form>`+
 '<h2>Reglas de jornada</h2><p>Los máximos se validan al asignar. Los mínimos se revisan en el resumen del equipo.</p>'+contractOrder.map(key=>{const r=ruleOf(data.state,key);return `<form class="panel" data-rule="${key}"><h2>${contractLabels[key]}</h2><div class="filters">${[['minH','Horas mínimas'],['maxH','Horas máximas'],['minD','Días mínimos'],['maxD','Días máximos']].map(([k,l])=>`<label>${l}<input type="number" min="${k==='minH'?0:1}" max="${k.endsWith('D')?7:80}" name="${k}" value="${r[k]}" required></label>`).join('')}<label>Duraciones por turno (h)<input name="lengths" value="${r.lengths.join(', ')}" required></label></div><button>Guardar reglas</button></form>`}).join('')+'<p class="muted">Con 20 h semanales puedes distribuir 5 × 4 h, 4 × 5 h o 2 × 8 h + 1 × 4 h.</p>';
}
function payroll(){
 const w=weekMeta(weekStart());
 return '<div class="payroll-toolbar"><div role="tablist" class="view-tabs" aria-label="Vista de Nómina"><button type="button" role="tab" id="payroll-week-tab" data-payroll-view="week" aria-controls="payroll-panel" aria-selected="'+(payrollView==='week')+'" tabindex="'+(payrollView==='week'?0:-1)+'">Semana</button><button type="button" role="tab" id="payroll-day-tab" data-payroll-view="day" aria-controls="payroll-panel" aria-selected="'+(payrollView==='day')+'" tabindex="'+(payrollView==='day'?0:-1)+'">Día</button></div></div><div id="payroll-panel" role="tabpanel" aria-labelledby="payroll-'+payrollView+'-tab">'+(payrollView==='week'?roster(data.state,rosterArea,true,w.startIso):daily())+'</div>';
}
function configuration(){
 return title('Configuración','Dotación, reglas de jornada y accesos de los encargados.','Local')+
 (currentAccount()?.role==='admin'?'<section class="panel"><div class="line"><div><h2>Usuarios encargados</h2><p class="muted">Crea cuentas y administra sus accesos al local.</p></div>'+button('manage-users','Gestionar usuarios','',true)+'</div></section>':'')+
 sectionForm(data.state,sectionId)+rules();
}
function openProfile(id,opener){
 openEmployeeProfile({employeeId:id,initialState:data.state,opener,onUpdate:result=>{data=result;render()},onCopy:copyEmployeeAccess,onWhatsApp:shareEmployeeWhatsApp});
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

  'Coberturas':'<path d="M4 7h15l-4-4M20 17H5l4 4M19 7l-4 4M5 17l4-4"/>',
  'Equipo':'<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 4v3"/>',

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
 const screens={Nómina:payroll,Coberturas:coverage,Equipo:team,Configuración:configuration};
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
  else if(blocksTimeOff(s,pid,cand))err='Tiene un permiso aprobado o en cobertura para esa franja.';
  if(!err){
   if(!r.lengths.includes(dur))warns.push(`Duración (${dur} h) fuera de las reglas (${r.lengths.join(', ')} h).`);
   if(baseH+dur>r.maxH)warns.push(`Supera el máximo semanal (${baseH+dur}/${r.maxH} h · +${baseH+dur-r.maxH} h extra).`);
   const usedDays=new Set([...s.shifts.filter(t=>t.p===pid&&t.id!==editId),cand].map(t=>t.d)).size;
   if(usedDays>r.maxD)warns.push(`Supera el máximo de días (${usedDays}/${r.maxD}).`);
   const classHits=dayClasses.filter(c=>overlaps(c,cand)).map(c=>`${clock(c.a)}–${clock(c.b)}`);
   if(classHits.length)warns.push(`Se solapa con clase (${classHits.join(', ')}).`);
   const buf=Number(s.classBuffer||0);
   if(!classHits.length&&buf>0&&dayClasses.some(c=>classOverlaps(c,cand,buf)))warns.push(`Queda a menos de ${buf*60} min de una clase.`);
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
  return '<details class="plan-day" data-plan-day="'+d+'"><summary><span class="plan-day-name">'+label+' '+dates[d].getUTCDate()+'</span><span class="plan-day-count" data-day-count="'+d+'"></span><span class="plan-day-chevron" aria-hidden="true">⌄</span></summary><div class="plan-day-content"><div class="plan-day-tools"><label><input type="checkbox" data-select-day="'+d+'" checked> Seleccionar todo el '+label.toLowerCase()+'</label></div>'+areas.map(area=>'<section class="plan-section" aria-labelledby="plan-section-'+d+'-'+areas.indexOf(area)+'"><h4 id="plan-section-'+d+'-'+areas.indexOf(area)+'"><span class="pill sec-badge" style="--sec:'+safe(sectionColor(data.state,area))+'">'+safe(area)+'</span></h4><div class="grid plan-grid">'+turns.filter(t=>t.sec===area).sort((a,b)=>a.a-b.a||name(a.p).localeCompare(name(b.p),'es')).map(t=>'<label class="plan-row"><input name="pick" type="checkbox" checked value="'+t.index+'"><span><strong>'+safe(name(t.p))+'</strong><br>'+clock(t.a)+'–'+clock(t.b)+(t.reason?'<br><small class="muted">'+safe(t.reason)+'</small>':'')+'</span></label>').join('')+'</div></section>').join('')+'</div></details>';
 }).join('');
}
function planExplainHtml(report){
 const {stats,uncovered}=report;
 const chips=[
  `<span class="pill">${stats.specialists} en sección principal</span>`,
  stats.backups?`<span class="pill warm">${stats.backups} polivalentes de apoyo</span>`:'',
  stats.classBuffer?`<span class="pill">Margen clase: ${stats.classBuffer*60} min${stats.bufferProtected?` (${stats.bufferProtected} protegidos)`:''}</span>`:'',
  uncovered.length?`<span class="pill warm">${uncovered.length} huecos sin cubrir</span>`:'<span class="pill">Sin huecos pendientes</span>'
 ].filter(Boolean).join('');
 const gaps=uncovered.length?`<details class="plan-explain"><summary>Por qué quedaron ${uncovered.length} huecos sin cubrir</summary><ul>${uncovered.map(u=>`<li><strong>${days[u.d].slice(0,3)} · ${safe(u.sec)}</strong> (${clock(u.a)}–${clock(u.b)}): ${safe(u.summary)}</li>`).join('')}</ul></details>`:'';
 return `<div class="plan-summary">${chips}</div>${gaps}`;
}
function openPlanModal(){
 const run=++planRun;
 planBody.replaceChildren();planStatus.textContent='Buscando turnos para completar la semana…';planStatus.classList.add('pending');
 planModal.querySelector('h2').textContent='Propuesta · '+weekMeta(weekStart()).label;
 planModal.showModal();planModal.querySelector('h2').focus();
 requestAnimationFrame(()=>setTimeout(()=>{
  if(!planModal.open||run!==planRun)return;
  try{
   planSnapshot=structuredClone(data.state);
   const report=explainWeeklyPlan(planSnapshot,sections(planSnapshot));
   proposal=report.plan;
   planStatus.textContent=proposal.length?proposal.length+' turnos propuestos.':'No hay turnos adicionales que encajen en los huecos de esta semana con las reglas actuales.';
   if(!proposal.length){planBody.innerHTML=planExplainHtml(report);return}
   planBody.innerHTML=planExplainHtml(report)+'<form id="plan"><div class="plan-days">'+groupedProposal()+'</div><div class="plan-modal-footer"><span id="plan-count" role="status" aria-live="polite" aria-atomic="true"></span><button type="submit">Asignar seleccionados</button><button type="button" class="soft" id="plan-discard">Descartar</button></div></form>';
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
    const chosen=[...form.querySelectorAll('[name=pick]:checked')].map(el=>{const t=proposal[Number(el.value)];return {p:t.p,sec:t.sec,d:t.d,a:t.a,b:t.b}});if(!chosen.length)return;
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
 if(b.dataset.payrollView){payrollView=b.dataset.payrollView;render();app.querySelector('[data-payroll-view="'+payrollView+'"]')?.focus();return}
 if(b.dataset.pickDay!==undefined){day=Number(b.dataset.pickDay);render();return}

 if(b.dataset.swatch){const inp=document.querySelector('#section [name=color]');if(inp)inp.value=b.dataset.swatch;document.querySelectorAll('.swatch').forEach(sw=>sw.setAttribute('aria-pressed',sw===b));return}

 if(b.dataset.cell){const [pid,d,h]=b.dataset.cell.split('|');openShiftModal(pid,Number(d),h!==undefined?'':undefined,h!==undefined?Number(h):undefined);return}
 if(b.dataset.tab){proposal=null;tab=b.dataset.tab;render();if(tab==='Coberturas')save('read');return}const op=b.dataset.op,id=b.dataset.id;if(!op)return;
 if(op==='add-section-slot'){
  const list=app.querySelector('#section .slot-list');if(!list||list.querySelectorAll('.slot-row').length>=8)return;
  const last=list.querySelector('.slot-row:last-of-type');
  const nextA=last?Number(last.querySelector('[name=slot_b]').value):12;
  const a=nextA>=24?12:nextA,b=Math.min(24,a+4);
  list.querySelector('.actions').insertAdjacentHTML('beforebegin',slotRow({a,b,min:1},true));
  const dels=list.querySelectorAll('.slot-del');dels.forEach(btn=>btn.disabled=dels.length<=1);
  return;
 }
 if(op==='del-section-slot'){
  const list=b.closest('.slot-list'),rows=list?.querySelectorAll('.slot-row');
  if(!list||rows.length<=1)return;
  b.closest('.slot-row').remove();
  const dels=list.querySelectorAll('.slot-del');dels.forEach(btn=>btn.disabled=dels.length<=1);
  return;
 }
 if(op==='open-profile'){openProfile(id,b);return}
 if(op==='manage-users'){openUserManagement(init);return}
 if(op==='prev-week')return switchWeek(shiftIso(weekStart(),-7));
 if(op==='next-week')return switchWeek(shiftIso(weekStart(),7));
 if(op==='copy-prev-week')return save('copy_week',{from_week:shiftIso(weekStart(),-7)});
 if(op==='leave-approve'||op==='leave-deny'){return decidePermission(id,op==='leave-approve'?'approve':'deny',b.dataset.date)}
 if(op==='whatsapp-employee-access'){shareEmployeeWhatsApp(id,b);return}
 if(op==='copy-employee-access'){copyEmployeeAccess(id,b);return}



 if(op==='draft'){openPlanModal();return}
 if(op==='whatsapp-schedule'){shareWeeklySchedule(data.state,weekStart(),b,flash);return}
 if(op==='png'){b.disabled=true;const label=b.textContent;b.textContent='Preparando PNG…';requestAnimationFrame(()=>setTimeout(()=>exportPng(data.state,weekStart()).then(()=>flash('PNG listo para descargar')).catch(e=>flash(e.message)).finally(()=>{b.disabled=false;b.textContent=label}),0));return}

 save(op,{shift:id,person:op==='offer'?document.getElementById('cand-'+id).value:undefined});};
app.onchange=e=>{
 if(e.target.matches('#section [name=color]')){document.querySelectorAll('.swatch').forEach(sw=>sw.setAttribute('aria-pressed',sw.dataset.swatch===e.target.value));return}
 if(e.target.id==='roster-area'){rosterArea=e.target.value;render();app.querySelector('#roster-area')?.focus();return}
 if(e.target.id==='section-picker'){sectionId=e.target.value;render();return}
 if(e.target.id==='day'){day=Number(e.target.value);render()}else if(e.target.closest('#assign')&&e.target.name!=='person')suggestShift();
};
app.addEventListener('keydown',e=>{
 const current=e.target.closest('[data-payroll-view]');if(!current||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
 e.preventDefault();payrollView=e.key==='Home'?'week':e.key==='End'?'day':payrollView==='week'?'day':'week';render();app.querySelector('[data-payroll-view="'+payrollView+'"]').focus();
});
app.onsubmit=async e=>{
 e.preventDefault();const f=e.target,form=new FormData(f),fields=Object.fromEntries(form);
 try{
 if(f.id==='section'){
  const slots=[...f.querySelectorAll('.slot-row')].map(r=>({a:Number(r.querySelector('[name=slot_a]').value),b:Number(r.querySelector('[name=slot_b]').value),min:Number(r.querySelector('[name=slot_min]').value)}));
  if(!slots.length||slots.some(sl=>sl.b<=sl.a||sl.min<1))throw Error('Revisa que cada tramo tenga salida posterior a la entrada y al menos 1 persona.');
  return save('section',{name:fields.name,relay:fields.relay==='1',slots,a:Math.min(...slots.map(x=>x.a)),b:Math.max(...slots.map(x=>x.b)),min:Math.max(...slots.map(x=>x.min)),days:form.getAll('days').map(Number),color:fields.color});
 }
 if(f.id==='assign')return save('assign',{...fields,d:day,a:Number(fields.a),b:Number(fields.b)});
 if(f.id==='class-buffer-form')return save('settings',{classBuffer:Number(fields.classBuffer)});
 if(f.dataset.rule)return save('rule',{contract:f.dataset.rule,rule:{minH:+fields.minH,maxH:+fields.maxH,minD:+fields.minD,maxD:+fields.maxD,lengths:fields.lengths.split(',').map(v=>Number(v.trim()))}});
 }catch(e){flash(e.message)}
};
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
  try{await navigator.clipboard.writeText(text);flash('Acceso de '+p.name+' copiado.');return 'Acceso copiado.'}
  catch{showAccessCopy(text,id,undefined,trigger)}
 }catch(e){flash(e.message);return e.message}
 finally{trigger.disabled=false;trigger.textContent=label;trigger.removeAttribute('aria-busy')}
}
async function shareEmployeeWhatsApp(id,trigger){
 if(trigger.disabled)return;
 // Open during the tap so mobile browsers retain the user activation.
 let popup;try{popup=window.open('about:blank','_blank');if(popup){popup.opener=null;popup.document.title='Preparando acceso';popup.document.body.textContent='Preparando el mensaje para WhatsApp…'}}catch{popup=null}
 const label=trigger.textContent;trigger.disabled=true;trigger.textContent='Preparando…';trigger.setAttribute('aria-busy','true');
 try{
  const text=await employeeAccessText(id),url='https://wa.me/?text='+encodeURIComponent(text);
  if(popup&&!popup.closed){popup.location.replace(url);flash('Mensaje preparado para compartir por WhatsApp.');return 'Mensaje preparado para WhatsApp.'}
  else showAccessCopy(text,id,url,trigger);
 }catch(e){if(popup&&!popup.closed)popup.close();flash(e.message);return e.message}
 finally{trigger.disabled=false;trigger.textContent=label;trigger.removeAttribute('aria-busy')}
}
function showAccessCopy(text,personId,whatsappUrl,opener){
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
 dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected){opener.focus();return}[...app.querySelectorAll(whatsappUrl?'[data-op=whatsapp-employee-access]':'[data-op=copy-employee-access]')].find(b=>b.dataset.id===personId)?.focus()},{once:true});
 document.body.append(dialog);dialog.showModal();area.focus();area.select();
 dialog.addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const controls=[area,...dialog.querySelectorAll('button,a[href]')],first=controls[0],last=controls.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
 });
}

async function init(){
 if(hasWorkerSession()){await showWorker(()=>showLogin(init));return}
 if(!hasSession()){showLogin(init);return}
 app.innerHTML='<p class="pending" role="status">Abriendo la semana…</p>';
 try{data=await openRoom();document.body.classList.remove('signed-out');render()}
 catch(e){if(!hasSession()){showLogin(init);return}app.replaceChildren();const message=document.createElement('p');message.textContent=e.message;const retry=document.createElement('button');retry.textContent='Reintentar';retry.onclick=init;app.append(message,retry)}
}
window.addEventListener('tl-signed-out',()=>{data=null;proposal=null;mobileMenu.close();menuButton.disabled=true;mobileMenu.querySelector('nav').replaceChildren();document.querySelectorAll('dialog[open]').forEach(d=>d.close());showLogin(init)});
init();
