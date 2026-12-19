import {openEmployeeProfile} from './employee-profile.js';
import {shareWeeklySchedule,openAuditModal} from './schedule-share.js';
import {hasWorkerSession,showWorker} from './worker.js';
import {showLogin,renderAccountButton,openUserManagement} from './account.js';
import {explainWeeklyPlan} from '../domain/planner.js';
import {auditWeek,diffSchedules} from '../domain/audit.js';
import {kfcSectionPresets,inferSectionsFromWeek,parseExcelSchedule} from '../domain/import.js';
import {roster,dayTimeline,exportPng,staffingWorkers,sections,weekMeta,shiftIso,sectionColor} from './roster.js';
import {sectionForm,slotRow,templateRow,contractOrder,contractLabels} from './manage.js';
import {
 days,
 clock,
 hours,
 candidates,
 sameDayConflict,
 blocksCommitment,
 blocksTimeOff,
 commitmentLabel,
 sectionTemplates,
 shiftLabel,
 shiftKind,
 isDayStatus,
 isNonWorkingStatus,
 isActivePerson,
 dayStatuses,
 defaultCreditH,
 recentShiftsForPerson
} from '../domain/week.js';
import {openRoom,action,weekStart,hasSession,currentAccount} from '../data/room.js';

const app=document.querySelector('#app'),notice=document.querySelector('#notice'),modal=document.querySelector('#shift-modal');
let proposal=null,rosterArea='',payrollView='week',configView='sections',showArchived=false;
let sectionId='';
let data,tab='Nómina',day=4,busy=false,timer;
const safe=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const opts=(items,sel)=>items.map(([v,n])=>`<option value="${safe(v)}" ${String(v)===String(sel)?'selected':''}>${safe(n)}</option>`).join('');
const person=id=>data.state.people.find(p=>p.id===id);
const name=id=>person(id)?.name||'';
const ruleOf=(s,c)=>s.rules[c]||{minH:30,maxH:30,minD:4,maxD:5,lengths:[4,5,6,8]};
const badge=(s,w=false)=>`<span class="pill ${w?'warm':''}">${safe(s)}</span>`;
const button=(op,label,id='',soft=false)=>`<button type="button" data-op="${op}" data-id="${safe(id)}" class="${soft?'soft':''}">${label}</button>`;
const slot=t=>`${days[t.d]} · ${shiftLabel(t)}`;
function flash(msg){notice.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>notice.textContent='',6500)}
function title(h,sub,tag){return `<section class="hero"><div><small>Semana del ${weekMeta(weekStart()).label}</small><h1>${h}</h1><p>${sub}</p></div><div class="ticket">${tag}</div></section>`}
function attachLightDismiss(dialog){
 if(!dialog||'closedBy' in HTMLDialogElement.prototype)return;
 const outside=e=>{const r=dialog.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom};
 let pressedOutside=false;
 dialog.addEventListener('pointerdown',e=>{pressedOutside=outside(e)});
 dialog.addEventListener('pointerup',e=>{if(pressedOutside&&outside(e))dialog.close()});
}

function groupLeaveRequests(requests){
 const sorted=[...requests].filter(r=>r.state!=='cancelled').sort((a,b)=>
  a.person.localeCompare(b.person)||a.state.localeCompare(b.state)||a.day.localeCompare(b.day)
 );
 const groups=[];
 for(const r of sorted){
  const prev=groups.at(-1);
  if(prev&&prev.person===r.person&&prev.state===r.state&&String(prev.a)===String(r.a)&&String(prev.b)===String(r.b)&&(prev.reason||'')===(r.reason||'')&&shiftIso(prev.endDay,1)===r.day){
   prev.endDay=r.day;
   prev.ids.push(r.id);
  }else{
   groups.push({person:r.person,state:r.state,a:r.a,b:r.b,reason:r.reason||'',startDay:r.day,endDay:r.day,ids:[r.id]});
  }
 }
 return groups.sort((a,b)=>(a.state==='pending'?0:1)-(b.state==='pending'?0:1)||a.startDay.localeCompare(b.startDay));
}

function formatDateRange(startIso,endIso){
 const fmt=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('es',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
 if(startIso===endIso)return new Date(startIso+'T12:00:00Z').toLocaleDateString('es',{weekday:'long',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const count=Math.round((new Date(endIso+'T00:00:00Z')-new Date(startIso+'T00:00:00Z'))/86400000)+1;
 return `${fmt(startIso)} – ${fmt(endIso)} (${count} días)`;
}

function permissionCards(){
 const activePeople=data.state.people.filter(isActivePerson);
 const groups=groupLeaveRequests(data.leave_requests||[]);
 const quickBtn=activePeople.length?`<div class="line"><h2>Permisos y ausencias (1 o varios días)</h2><div class="actions"><label class="inline-picker">Registrar a <select id="quick-leave-person">${opts(activePeople.map(p=>[p.id,p.name]))}</select></label><button type="button" data-op="quick-open-leaves">+ Nuevo permiso</button></div></div>`:'<h2>Permisos y ausencias</h2>';
 if(!groups.length)return `<section class="panel">${quickBtn}<p class="muted">Sin permisos pendientes o registrados. Los días puntuales también se pueden marcar directo como VACACIONES, CUMPLEAÑOS o PERMISO desde Nómina.</p></section>`;
 const states={pending:'Por revisar',covering:'Buscando relevo',approved:'Aprobado',denied:'Denegado'};
 return quickBtn+'<section class="grid">'+groups.map(g=>{
  const span=g.a!=null?`${clock(Number(g.a))}–${clock(Number(g.b))}`:'Todo el día';
  const idsCsv=g.ids.join(',');
  return '<article class="card"><div class="line"><h3>'+safe(name(g.person))+'</h3>'+badge(states[g.state]||g.state,g.state==='pending'||g.state==='covering')+'</div><p><strong>'+safe(formatDateRange(g.startDay,g.endDay))+'</strong> · '+safe(span)+'</p>'+(g.reason?'<p>'+safe(g.reason)+'</p>':'')+
   (g.state==='pending'
    ?'<div class="actions"><button type="button" data-op="leave-approve-replan" data-ids="'+safe(idsCsv)+'" data-date="'+safe(g.startDay)+'">Aprobar y liberar días</button><button type="button" class="soft" data-op="leave-deny" data-ids="'+safe(idsCsv)+'" data-date="'+safe(g.startDay)+'">Denegar</button></div>'+(data.state.published_shifts?`<div class="actions"><button type="button" class="soft" data-op="leave-approve" data-ids="${safe(idsCsv)}" data-date="${safe(g.startDay)}">Mantener turno y buscar relevo</button></div>`:'')
    :g.state==='covering'
     ?'<p class="muted">Esperando aceptación del relevo.</p>'
     :'<div class="actions"><button type="button" class="soft" data-op="open-profile-leaves" data-id="'+safe(g.person)+'">Gestionar en ficha</button></div>')+
   '</article>';
 }).join('')+'</section>';
}

async function decidePermission(idsCsv,decision,date,clearShifts=false){
 const ids=String(idsCsv||'').split(',').filter(Boolean);
 if(!ids.length)return;
 const ok=await save('leave_decide',{ids,decision,clear_shifts:clearShifts});
 if(ok&&decision==='approve'){
  const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  const week=d.toISOString().slice(0,10);
  if(week!==weekStart())await switchWeek(week);
  if(clearShifts){tab='Nómina';render();openPlanModal('rebalance')}
 }
}

function coverage(){
 const s=data.state,active=s.requests.filter(r=>['open','offered'].includes(r.state));
 const pendGroups=groupLeaveRequests((data.leave_requests||[]).filter(r=>r.state==='pending')).length;
 return title('Coberturas','Gestiona permisos, ausencias y relevos sin duplicar la pantalla de Nómina.',(active.length+pendGroups)+' pendientes')+
  permissionCards()+
  (s.requests.length?'<h2>Relevos de turnos en curso</h2>':'')+
  '<section class="grid">'+
  [...s.requests].sort((a,b)=>['open','offered','accepted','denied'].indexOf(a.state)-['open','offered','accepted','denied'].indexOf(b.state)).map(r=>{
   const t=s.shifts.find(x=>x.id===r.id);if(!t)return '';
   const open=r.state==='open',offered=r.state==='offered';
   const choices=candidates(s,t,r);
   let body='';
   if(open||offered){
    body=choices.length?`<label>Persona disponible<select id="cand-${t.id}">${opts(choices.map((p,i)=>[p.id,p.name+' · '+hours(s,p.id)+' h asignadas'+(i===0?' · sugerencia':'')]),r.to||choices[0].id)}</select></label><p class="muted">Respeta ocupaciones fijas, permisos y jornada. Prioriza sección principal y menor % de horas.</p>${button('offer',offered?'Actualizar propuesta':'Proponer cobertura',t.id)}`:'<p>Nadie libre bajo reglas estrictas. Usa <strong>Completar / Reacomodar</strong> en Nómina para mover días libres.</p>';
    body+=' '+button('deny','Denegar relevo',t.id,true);
   }
   const status={open:'Por cubrir',offered:'Esperando respuesta',accepted:'Cobertura confirmada',denied:'Permiso denegado'}[r.state];
   return `<article class="card sec-card" style="--sec:${safe(sectionColor(s,t.sec))}"><div class="line"><h2>${safe(name(r.owner))} pide relevo</h2>${badge(status,open||offered)}</div><div class="slot">${slot(t)}</div><p><span class="pill sec-badge">${safe(t.sec)}</span> · ${isDayStatus(t)?'Día especial':(t.b-t.a)+' horas'}${r.to?' · '+(offered?'Propuesta a ':'Cubre ')+safe(name(r.to)):''}</p>${body}</article>`;
  }).join('')+'</section>'+button('read','Actualizar','',true);
}

function daily(){
 const s=data.state,all=s.shifts.filter(t=>t.d===day).sort((a,b)=>(isDayStatus(a)?1:0)-(isDayStatus(b)?1:0)||a.a-b.a),w=weekMeta(weekStart());
 return dayTimeline(s,day,rosterArea,w.startIso)+
  `<details class="panel"><summary>Resumen del ${days[day].toLowerCase()} (${all.length} registros)</summary><section class="side grid">`+(all.map(t=>{
   const conflict=s.classes.some(c=>c.p===t.p&&blocksCommitment(c,t,0))||(!['vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))&&blocksTimeOff(s,t.p,t));
   return `<div class="card ${conflict?'conflict-card':'sec-card'}" style="--sec:${safe(sectionColor(s,t.sec))}"><div class="line"><h3 class="pill sec-badge">${safe(t.sec)}</h3>${badge(shiftLabel(t),isDayStatus(t))}</div><p>${t.locked?'🔒 ':''}${safe(name(t.p))}</p>${conflict?'<span class="pill conflict-tag">⚠ Cruce fijo / permiso</span>':''}</div>`;
  }).join('')||'<p>Sin registros este día.</p>')+'</section></details>';
}

function statusIcon(ok){
 return ok
  ?'<span class="status-icon" role="img" aria-label="En rango" title="En rango"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#16a34a"/><path d="M6 10.2l2.7 2.8L14.2 7.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'
  :'<span class="status-icon" role="img" aria-label="Revisar" title="Revisar"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2L19 17.5H1L10 2Z" fill="#facc15" stroke="#a16207" stroke-width="1.4" stroke-linejoin="round"/><path d="M10 7.5v4.5" stroke="#422006" stroke-width="2" stroke-linecap="round"/><circle cx="10" cy="14.5" r="1.1" fill="#422006"/></svg></span>';
}

function team(){
 const s=data.state;
 const archivedCount=s.people.filter(p=>!isActivePerson(p)).length;
 const visiblePeople=showArchived?s.people:s.people.filter(isActivePerson);
 const rows=visiblePeople.map(p=>{
  const work=s.shifts.filter(t=>t.p===p.id),r=ruleOf(s,p.contract),h=hours(s,p.id),d=new Set(work.map(t=>t.d)).size;
  const hasConflict=work.some(t=>s.classes.some(c=>c.p===p.id&&blocksCommitment(c,t,0))||(!['vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))&&blocksTimeOff(s,p.id,t)));
  const hasPend=work.some(t=>shiftKind(t)==='pendiente');
  const ok=!isActivePerson(p)||!employeeNeedsReview(s,p);
  const skillTags=p.skills.map(sk=>`<span class="pill sec-badge" style="--sec:${safe(sectionColor(s,sk))}">${safe(sk)}</span>`).join(' ');
  const fixedCount=s.classes.filter(c=>c.p===p.id).length;
  const leaveCount=(s.time_off||[]).filter(x=>x.p===p.id).length;
  const metaPills=(!isActivePerson(p)?'<span class="pill off-tag">Archivado</span>':'')+(fixedCount?`<span class="pill class-tag">${fixedCount} ocup. fija${fixedCount===1?'':'s'}</span>`:'')+(leaveCount?`<span class="pill leave-tag">${leaveCount} permiso${leaveCount===1?'':'s'}</span>`:'')+(hasPend?'<span class="pill pending-tag">PENDIENTE</span>':'');
  const alerts=isActivePerson(p)?((h>r.maxH?`<span class="over-tag">+${h-r.maxH}h sobre regla</span>`:'')+(d>r.maxD?`<span class="over-tag">${d}/${r.maxD} días</span>`:'')+(hasConflict?'<span class="pill conflict-tag">⚠ Cruce fijo/permiso</span>':'')):'';
  return '<article class="card person-card '+(hasConflict?'conflict-card':'sec-card')+(!isActivePerson(p)?' person-archived':'')+'" style="--sec:'+safe(sectionColor(s,p.skills[0]))+'"><div class="line"><strong>'+safe(p.name)+'</strong><span class="actions order-btns"><button type="button" class="soft move-btn" data-move-person="'+safe(p.id)+'" data-dir="-1" title="Subir en nómina" aria-label="Subir a '+safe(p.name)+'">↑</button><button type="button" class="soft move-btn" data-move-person="'+safe(p.id)+'" data-dir="1" title="Bajar en nómina" aria-label="Bajar a '+safe(p.name)+'">↓</button>'+statusIcon(ok)+'</span></div><div class="skills-row">'+skillTags+'</div><p>'+(contractLabels[p.contract]||p.contract)+' · '+h+' / '+r.maxH+' h · '+d+' días</p>'+(metaPills?'<div class="skills-row">'+metaPills+'</div>':'')+(alerts?'<div class="skills-row">'+alerts+'</div>':'')+'<div class="actions">'+button('open-profile','Ficha',p.id,true)+button('open-profile-leaves','Permiso',p.id,true)+button('whatsapp-employee-access','WhatsApp',p.id,true)+'</div></article>';
 });
 return title('Equipo','Datos, ocupaciones fijas, orden en nómina y empleados activos.',visiblePeople.length+' mostrados')+'<div class="actions team-toolbar">'+button('open-profile','Añadir empleado','',false)+(archivedCount?`<label class="checkbox-inline"><input type="checkbox" id="toggle-archived" ${showArchived?'checked':''}> Mostrar archivados (${archivedCount})</label>`:'')+'</div><section class="grid people-grid">'+rows.join('')+'</section>';
}

function rules(){
 const buf=Number(data.state.classBuffer||0);
 const extraH=Number(data.state.exceptionMaxExtraH??4);
 const extraD=Boolean(data.state.exceptionAllowExtraDay);
 const extraLen=data.state.exceptionAllowLength!==false;
 return `<div class="cfg-rules-wrap">`+
  `<form id="class-buffer-form" class="panel cfg-engine-form">`+
   `<div class="line cfg-card-head"><div><h2>Comportamiento del motor inteligente</h2><p class="muted">Ajusta los márgenes ante clases/trabajos y el alcance de excepciones de Nivel 3.</p></div><button type="submit">Guardar ajustes del motor</button></div>`+
   `<div class="cfg-engine-grid">`+
    `<label>Margen frente a clases / otro trabajo<select name="classBuffer"><option value="0" ${buf===0?'selected':''}>Sin margen (0 min)</option><option value="0.5" ${buf===0.5?'selected':''}>30 min (recomendado)</option><option value="1" ${buf===1?'selected':''}>60 min</option></select></label>`+
    `<label>Tope de horas extra (Nivel 3)<select name="exceptionMaxExtraH">${[[0,'0 h (sin horas extra)'],[2,'+2 h con alerta'],[4,'+4 h con alerta (recomendado · ej. 24 h en 50%)'],[6,'+6 h con alerta'],[8,'+8 h con alerta'],[12,'+12 h con alerta']].map(([v,l])=>`<option value="${v}" ${extraH===v?'selected':''}>${l}</option>`).join('')}</select></label>`+
    `<label class="checkbox-inline"><input type="checkbox" name="exceptionAllowLength" ${extraLen?'checked':''}> Permitir duraciones flexibles (3 a 10 h, incl. 4.5 h) en Nivel 3</label>`+
    `<label class="checkbox-inline"><input type="checkbox" name="exceptionAllowExtraDay" ${extraD?'checked':''}> Permitir +1 día adicional como último recurso en Nivel 3</label>`+
   `</div>`+
  `</form>`+
  `<div class="cfg-rules-grid">`+
   contractOrder.map(key=>{
    const r=ruleOf(data.state,key);
    return `<form class="panel cfg-rule-card" data-rule="${key}">`+
     `<h3>${contractLabels[key]}</h3>`+
     `<div class="cfg-rule-fields">`+
      `<label>Horas mínimas<input type="number" min="0" max="80" name="minH" value="${r.minH}" required></label>`+
      `<label>Horas máximas<input type="number" min="1" max="80" name="maxH" value="${r.maxH}" required></label>`+
      `<label>Días mínimos<input type="number" min="1" max="7" name="minD" value="${r.minD}" required></label>`+
      `<label>Días máximos<input type="number" min="1" max="7" name="maxD" value="${r.maxD}" required></label>`+
      `<label class="cfg-span-full">Duraciones permitidas (h)<input name="lengths" value="${r.lengths.join(', ')}" placeholder="4, 4.5, 5, 6, 8" required></label>`+
     `</div>`+
     `<div class="actions"><button type="submit">Guardar ${contractLabels[key]}</button></div>`+
    `</form>`;
   }).join('')+
  `</div>`+
 `</div>`;
}

function payroll(){
 const w=weekMeta(weekStart());
 return '<div class="payroll-toolbar"><div role="tablist" class="view-tabs" aria-label="Vista de Nómina"><button type="button" role="tab" id="payroll-week-tab" data-payroll-view="week" aria-controls="payroll-panel" aria-selected="'+(payrollView==='week')+'" tabindex="'+(payrollView==='week'?0:-1)+'">Semana</button><button type="button" role="tab" id="payroll-day-tab" data-payroll-view="day" aria-controls="payroll-panel" aria-selected="'+(payrollView==='day')+'" tabindex="'+(payrollView==='day'?0:-1)+'">Día</button></div></div><div id="payroll-panel" role="tabpanel" aria-labelledby="payroll-'+payrollView+'-tab">'+(payrollView==='week'?roster(data.state,rosterArea,true,w.startIso):daily())+'</div>';
}

function configuration(){
 const quick=configView==='sections'
  ?'<button type="button" data-op="learn-sections">✨ Aprender de esta semana</button><button type="button" class="soft" data-op="apply-kfc-presets">Cargar base KFC</button>'
  :'';
 const adminBtn=currentAccount()?.role==='admin'?button('manage-users','Usuarios encargados','',true):'';
 return '<div class="cfg-toolbar">'+
  '<div role="tablist" class="view-tabs" aria-label="Secciones de Configuración">'+
   '<button type="button" role="tab" id="cfg-sections-tab" data-cfg-view="sections" aria-controls="config-panel" aria-selected="'+(configView==='sections')+'" tabindex="'+(configView==='sections'?0:-1)+'">Secciones y dotación</button>'+
   '<button type="button" role="tab" id="cfg-rules-tab" data-cfg-view="rules" aria-controls="config-panel" aria-selected="'+(configView==='rules')+'" tabindex="'+(configView==='rules'?0:-1)+'">Reglas y motor</button>'+
  '</div>'+
  (quick||adminBtn?`<div class="actions">${quick}${adminBtn}</div>`:'')+
 '</div>'+
 '<div id="config-panel" role="tabpanel" aria-labelledby="cfg-'+configView+'-tab">'+(configView==='sections'?sectionForm(data.state,sectionId):rules())+'</div>';
}

function openProfile(id,opener,initialTab='data'){
 openEmployeeProfile({
  employeeId:id,
  initialState:data.state,
  leaveRequests:data.leave_requests||[],
  initialTab,
  opener,
  onUpdate:result=>{data=result;render()},
  onCopy:copyEmployeeAccess,
  onWhatsApp:shareEmployeeWhatsApp
 });
}

function employeeNeedsReview(s,p){
 if(!isActivePerson(p))return false;
 const work=s.shifts.filter(t=>t.p===p.id),r=ruleOf(s,p.contract),h=hours(s,p.id);
 const activeDays=new Set(work.filter(t=>!['pendiente','vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))).map(t=>t.d)).size;
 if(work.some(t=>shiftKind(t)==='pendiente'||s.classes.some(c=>c.p===p.id&&blocksCommitment(c,t,0))||(!['vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))&&blocksTimeOff(s,p.id,t))))return true;
 return h<r.minH||h>r.maxH||activeDays>r.maxD||work.some(t=>{
  if(isDayStatus(t))return false;
  const sameDayTotal=work.filter(x=>x.d===t.d&&!isDayStatus(x)).reduce((n,x)=>n+(x.b-x.a),0);
  return !r.lengths.includes(t.b-t.a)&&!r.lengths.includes(sameDayTotal);
 });
}

function navTab(label){
 const pendGroups=groupLeaveRequests((data.leave_requests||[]).filter(r=>r.state==='pending')).length;
 const count=label==='Coberturas'?(data.state.requests.filter(r=>['open','offered'].includes(r.state)).length+pendGroups):label==='Equipo'?data.state.people.filter(p=>employeeNeedsReview(data.state,p)).length:0;
 const description=count?(label==='Coberturas'?count+' solicitudes pendientes':count+' empleados por revisar'):'';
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
 app.innerHTML='<div class="mobile-section-bar"><strong>'+safe(tab)+'</strong>'+weekNav+'</div><nav class="desktop-nav" aria-label="Secciones">'+Object.keys(screens).map(navTab).join('')+weekNav+'</nav>'+screens[tab]();
 mobileMenu.querySelector('nav').innerHTML=Object.keys(screens).map(drawerTab).join('');
 menuButton.disabled=false;
 const alertCount=data.state.requests.filter(r=>['open','offered'].includes(r.state)).length+groupLeaveRequests((data.leave_requests||[]).filter(r=>r.state==='pending')).length+data.state.people.filter(p=>employeeNeedsReview(data.state,p)).length;
 menuButton.querySelector('.mobile-menu-dot').hidden=alertCount===0;
 menuButton.setAttribute('aria-label','Abrir menú de secciones'+(alertCount?', '+alertCount+' avisos pendientes':''));
 app.querySelectorAll('[data-staff-area]').forEach(el=>{el.open=false;const summary=el.querySelector('summary');summary.setAttribute('aria-haspopup','dialog');summary.setAttribute('aria-controls','staff-modal')});
}

async function save(op,args={}){
 if(busy)return;busy=true;
 const trigger=document.activeElement?.closest('button'),old=trigger?.textContent;
 const label=({read:'Actualizando…',plan:'Asignando turnos…',replan:'Aplicando reacomodo…',set_person_days:'Guardando días…',day_event:'Aplicando evento…',import_week:'Importando semana…',batch_sections:'Guardando dotación…',reorder_people:'Guardando orden…',offer:'Enviando propuesta…',classes:'Guardando ocupaciones…',copy_week:'Copiando semana…',publish_week:'Guardando versión enviada…'})[op]||'Guardando cambios…';
 clearTimeout(timer);notice.textContent=label;notice.classList.add('pending');app.setAttribute('aria-busy','true');app.inert=true;
 if(trigger){trigger.textContent=label;trigger.disabled=true}
 try{
  data=await action(op,args);proposal=null;render();
  flash(op==='read'?'Semana actualizada':op==='plan'?(args.plan.length===1?'1 turno asignado':args.plan.length+' turnos asignados'):op==='replan'?'Reacomodo semanal aplicado':op==='set_person_days'?'Horario guardado':op==='day_event'?'Evento aplicado':op==='import_week'?'Semana importada correctamente':op==='batch_sections'?'Dotación actualizada':op==='copy_week'?'Turnos base copiados de la semana anterior':op==='publish_week'?'Versión publicada guardada':'Cambio guardado');
  return true;
 }catch(e){flash(e.message);if(op==='plan'||op==='replan'){proposal=null;render()}return false}
 finally{busy=false;app.inert=false;app.removeAttribute('aria-busy');notice.classList.remove('pending');if(trigger?.isConnected){trigger.textContent=old;trigger.disabled=false}}
}

async function silentPublish(){
 data=await action('publish_week',{});
 render();
}

function halfHours(from,to){const out=[];for(let h=from;h<=to;h+=0.5)out.push([h,clock(h)]);return out}

// Modal unificado y rápido de celda: soporta turno normal, turno quebrado (2 tramos),
// estados reales (VACACIONES, CUMPLEAÑOS, PASEO, OFICINA, TEJEDORA, OTRO LOCAL, PENDIENTE) y aplicación a múltiples días en 1 clic.
function openShiftModal(pid,d,startHint){
 const s=data.state,p=person(pid);if(!p)return;
 const r=ruleOf(s,p.contract),skills=p.skills.length?p.skills:sections(s).map(z=>z.name);
 const dayClasses=s.classes.filter(c=>c.p===pid&&c.d===d).sort((x,y)=>x.a-y.a);
 const dayLeaves=(s.time_off||[]).filter(x=>x.p===pid&&x.d===d);
 const dayShifts=s.shifts.filter(t=>t.p===pid&&t.d===d).sort((x,y)=>(isDayStatus(x)?1:0)-(isDayStatus(y)?1:0)||x.a-y.a);

 const first=dayShifts[0]||null;
 const firstKind=first?shiftKind(first):'shift';
 let initialMode='single';
 if(startHint===undefined){
  if(dayShifts.length>=2&&!dayShifts.some(isDayStatus))initialMode='split';
  else if(first&&(isDayStatus(first)||firstKind==='otro_local'))initialMode='status';
 }

 const recents=recentShiftsForPerson(s,pid,4);
 const defaultA=first&&!isDayStatus(first)?first.a:(startHint!==undefined?startHint:(recents[0]?.a??12));
 const defaultB=first&&!isDayStatus(first)?first.b:Math.min(24,defaultA+(recents[0]?(recents[0].b-recents[0].a):(r.lengths[0]||4)));
 const s1=dayShifts[0]&&!isDayStatus(dayShifts[0])?dayShifts[0]:{a:11,b:14};
 const s2=dayShifts[1]&&!isDayStatus(dayShifts[1])?dayShifts[1]:{a:15,b:20};
 const defCredit=defaultCreditH(p.contract);
 const creditOpts=[[defCredit,`${defCredit} h (jornada normal)`],...[0,4,6,8].filter(v=>v!==defCredit).map(v=>[v,v===0?'0 h (sin acreditar)':`${v} h`])];
 const curStatusKind=(firstKind!=='shift'?firstKind:'vacaciones');
 const statusOpts=Object.entries(dayStatuses).filter(([k])=>k!=='shift').map(([k,v])=>[k,v.label]);
 const lockedInit=dayShifts.some(t=>t.locked);
 const noteInit=first?.note||'';

 const constraintBadges=[
  ...dayClasses.map(c=>`<span class="pill class-tag">Fijo: ${safe(commitmentLabel(c))} ${clock(c.a)}–${clock(c.b)}</span>`),
  ...dayLeaves.map(l=>`<span class="pill leave-tag">Permiso: ${l.a!=null?`${clock(Number(l.a))}–${clock(Number(l.b))}`:'Todo el día'}</span>`)
 ];
 const constraintsHtml=constraintBadges.length?`<div class="modal-constraints">${constraintBadges.join('')}</div>`:'';

 modal.innerHTML=`<form id="modal-assign" method="dialog">
  <div class="shift-modal-head">
   <div>
    <h1 id="shift-modal-title">${safe(p.name)} · ${days[d]}</h1>
    <p class="muted">${contractLabels[p.contract]||p.contract} · Regla: ${r.lengths.join(', ')} h · Lleva <strong>${hours(s,pid)}/${r.maxH} h</strong></p>
   </div>
   <button type="button" class="soft" id="modal-close" aria-label="Cerrar">✕</button>
  </div>
  <div class="shift-modal-body">
   ${constraintsHtml}
   <div class="view-tabs modal-mode-tabs" role="tablist" aria-label="Tipo de registro">
    <button type="button" role="tab" data-cell-mode="single" aria-selected="${initialMode==='single'}" tabindex="${initialMode==='single'?0:-1}">Turno</button>
    <button type="button" role="tab" data-cell-mode="split" aria-selected="${initialMode==='split'}" tabindex="${initialMode==='split'?0:-1}">Quebrado</button>
    <button type="button" role="tab" data-cell-mode="status" aria-selected="${initialMode==='status'}" tabindex="${initialMode==='status'?0:-1}">Estado / Otro</button>
   </div>
   <div id="mode-single" ${initialMode==='single'?'':'hidden'}>
    <div id="modal-quick-row" class="quick-chips"></div>
    <div class="modal-shift-grid">
     <label>Sección<select name="section">${opts(skills.map(x=>[x,x]),first?.sec||skills[0])}</select></label>
     <label>Entrada<select name="a" ${initialMode==='single'?'autofocus':''}>${opts(halfHours(6,23.5),defaultA)}</select></label>
     <label>Salida<select name="b">${opts(halfHours(6.5,24),defaultB)}</select></label>
     <label class="modal-span-full">Tarea / Nota opcional<input name="note" maxlength="24" value="${safe(noteInit)}" placeholder="Ej. BODEGA, APOYO…"></label>
    </div>
   </div>
   <div id="mode-split" ${initialMode==='split'?'':'hidden'}>
    <div class="quick-chips">
     <button type="button" class="soft tpl-chip" data-split-preset="11|14|15|20">11–14 / 15–20 (8 h)</button>
     <button type="button" class="soft tpl-chip" data-split-preset="10|15|16|19">10–15 / 16–19 (8 h)</button>
     <button type="button" class="soft tpl-chip" data-split-preset="7|11|19|23">07–11 / 19–23 (8 h)</button>
    </div>
    <div class="modal-split-grid">
     <label class="modal-span-full">Sección<select name="split_sec">${opts(skills.map(x=>[x,x]),first?.sec||skills[0])}</select></label>
     <div class="modal-split-pair">
      <span class="modal-pair-tag">1.er tramo</span>
      <label>Entrada<select name="s1a" ${initialMode==='split'?'autofocus':''}>${opts(halfHours(6,23),s1.a)}</select></label>
      <label>Salida<select name="s1b">${opts(halfHours(6.5,23.5),s1.b)}</select></label>
     </div>
     <div class="modal-split-pair">
      <span class="modal-pair-tag">2.º tramo</span>
      <label>Entrada<select name="s2a">${opts(halfHours(7,23.5),s2.a)}</select></label>
      <label>Salida<select name="s2b">${opts(halfHours(7.5,24),s2.b)}</select></label>
     </div>
    </div>
   </div>
   <div id="mode-status" ${initialMode==='status'?'':'hidden'}>
    <div class="quick-chips">
     <button type="button" class="soft tpl-chip" data-status-pick="vacaciones">VACACIONES</button>
     <button type="button" class="soft tpl-chip" data-status-pick="cumpleanos">CUMPLEAÑOS</button>
     <button type="button" class="soft tpl-chip" data-status-pick="paseo">PASEO</button>
     <button type="button" class="soft tpl-chip" data-status-pick="permiso">PERMISO</button>
     <button type="button" class="soft tpl-chip" data-status-pick="oficina">OFICINA</button>
     <button type="button" class="soft tpl-chip" data-status-pick="otro_local|K14">K14</button>
     <button type="button" class="soft tpl-chip" data-status-pick="pendiente">PENDIENTE</button>
    </div>
    <div class="modal-status-grid">
     <label>Tipo de día<select name="status_kind" ${initialMode==='status'?'autofocus':''}>${opts(statusOpts,curStatusKind)}</select></label>
     <label data-status-credit>Horas acreditadas<select name="creditH">${opts(creditOpts,first?.creditH??defCredit)}</select></label>
     <label class="modal-span-full">Etiqueta / Código<input name="status_note" maxlength="24" value="${safe(noteInit)}" placeholder="Ej. K14, K189, cita médica…"></label>
    </div>
    <label class="checkbox-inline modal-ext-check" id="ext-timed-wrap" ${curStatusKind==='otro_local'?'':'hidden'}><input type="checkbox" name="ext_timed" ${firstKind==='otro_local'&&first&&first.b>first.a?'checked':''}> Definir horario exacto en otro local</label>
    <div class="modal-split-pair" id="ext-times" ${firstKind==='otro_local'&&first&&first.b>first.a?'':'hidden'}>
     <span class="modal-pair-tag">Horario fuera</span>
     <label>Entrada<select name="ext_a">${opts(halfHours(6,23.5),first?.b>first?.a?first.a:12)}</select></label>
     <label>Salida<select name="ext_b">${opts(halfHours(6.5,24),first?.b>first?.a?first.b:16)}</select></label>
    </div>
   </div>
   <fieldset class="apply-days">
    <legend>Aplicar a días</legend>
    <div class="apply-days-tools">
     <button type="button" class="soft" data-days-pick="only">Solo ${days[d].slice(0,3)}</button>
     <button type="button" class="soft" data-days-pick="weekdays">L–V</button>
     <button type="button" class="soft" data-days-pick="all">Todos</button>
    </div>
    <div class="apply-days-row">${days.map((dn,di)=>`<label class="day-check" title="${dn}"><input type="checkbox" name="apply_d" value="${di}" ${di===d?'checked':''}><span>${dn.slice(0,2)}</span></label>`).join('')}</div>
   </fieldset>
   <div class="modal-checks">
    <label class="checkbox-inline"><input type="checkbox" name="locked" ${lockedInit?'checked':''}> 🔒 Fijar con candado (no mover al reacomodar)</label>
   </div>
   <p id="modal-status" role="status" aria-live="polite"></p>
   <div class="actions modal-actions">
    <button type="submit">Guardar</button>
    <button type="button" class="soft danger" id="modal-libre">Dejar LIBRE</button>
    <button type="button" class="soft" id="modal-cancel">Cancelar</button>
   </div>
  </div>
 </form>`;

 const form=modal.querySelector('#modal-assign'),statusEl=modal.querySelector('#modal-status'),submit=form.querySelector('button[type="submit"]'),libreBtn=form.querySelector('#modal-libre'),quickBox=modal.querySelector('#modal-quick-row');
 let curMode=initialMode;

 function switchMode(m){
  curMode=m;
  form.querySelectorAll('[data-cell-mode]').forEach(b=>{const sel=b.dataset.cellMode===m;b.setAttribute('aria-selected',String(sel));b.tabIndex=sel?0:-1});
  form.querySelector('#mode-single').hidden=m!=='single';
  form.querySelector('#mode-split').hidden=m!=='split';
  form.querySelector('#mode-status').hidden=m!=='status';
  validate();
 }

 function renderQuickChips(){
  const secName=form.section.value,secObj=sections(s).find(z=>z.name===secName);
  const combined=[];
  const seen=new Set();
  for(const tp of sectionTemplates(secObj)){
   const k=`${tp.a}|${tp.b}|${secName}|`;
   if(!seen.has(k)){seen.add(k);combined.push({a:tp.a,b:tp.b,sec:secName,note:'',label:`${tp.name} (${clock(tp.a)}–${clock(tp.b)})`})}
  }
  for(const rc of recents){
   const k=`${rc.a}|${rc.b}|${rc.sec}|${rc.note||''}`;
   if(!seen.has(k)){seen.add(k);combined.push({a:rc.a,b:rc.b,sec:rc.sec,note:rc.note||'',label:`${clock(rc.a)}–${clock(rc.b)}${rc.note?' '+rc.note:rc.sec!==secName?' · '+rc.sec:''}`})}
  }
  const chips=combined.slice(0,6);
  quickBox.hidden=!chips.length;
  quickBox.innerHTML=chips.length?`<span class="muted">Atajos:</span>`+chips.map((c,i)=>`<button type="button" class="soft tpl-chip" data-quick-idx="${i}">${safe(c.label)}</button>`).join(''):'';
  quickBox.querySelectorAll('[data-quick-idx]').forEach(btn=>btn.onclick=()=>{
   const c=chips[Number(btn.dataset.quickIdx)];
   if(skills.includes(c.sec))form.section.value=c.sec;
   form.a.value=c.a;form.b.value=c.b;form.note.value=c.note||'';
   validate();
  });
 }

 function buildItems(){
  const locked=form.locked.checked;
  if(curMode==='single'){
   return [{section:form.section.value,a:Number(form.a.value),b:Number(form.b.value),kind:'shift',note:form.note.value.trim(),locked}];
  }
  if(curMode==='split'){
   return [
    {section:form.split_sec.value,a:Number(form.s1a.value),b:Number(form.s1b.value),kind:'shift',locked},
    {section:form.split_sec.value,a:Number(form.s2a.value),b:Number(form.s2b.value),kind:'shift',locked}
   ];
  }
  const k=form.status_kind.value;
  const timed=k==='otro_local'&&form.ext_timed.checked;
  return [{
   section:skills[0],
   a:timed?Number(form.ext_a.value):0,
   b:timed?Number(form.ext_b.value):0,
   kind:k,
   pending:k==='pendiente',
   ...(!timed&&k!=='pendiente'?{creditH:Number(form.creditH.value)}:{}),
   note:form.status_note.value.trim(),
   locked
  }];
 }

 function validate(){
  renderQuickChips();
  const isOtro=form.status_kind.value==='otro_local';
  form.querySelector('#ext-timed-wrap').hidden=!isOtro;
  form.querySelector('#ext-times').hidden=!(isOtro&&form.ext_timed.checked);
  form.querySelector('[data-status-credit]').hidden=form.status_kind.value==='pendiente'||(isOtro&&form.ext_timed.checked);

  const selectedDays=[...form.querySelectorAll('[name=apply_d]:checked')].map(el=>Number(el.value));
  const hasShiftsOnSelected=selectedDays.some(di=>s.shifts.some(t=>t.p===pid&&t.d===di));
  libreBtn.hidden=!hasShiftsOnSelected;

  const items=buildItems();
  let err='';const warns=[];

  if(!selectedDays.length)err='Marca al menos un día para guardar.';
  else if(curMode==='single'&&items[0].b<=items[0].a)err='La hora de salida debe ser posterior a la entrada.';
  else if(curMode==='split'){
   if(items[0].b<=items[0].a||items[1].b<=items[1].a)err='Revisa entrada y salida de ambos tramos.';
   else if(items[0].a<items[1].b&&items[1].a<items[0].b)err='El tramo 1 y el tramo 2 no pueden solaparse.';
  }else if(curMode==='status'&&items[0].kind==='otro_local'&&form.ext_timed.checked&&items[0].b<=items[0].a){
   err='La hora de salida debe ser posterior a la entrada.';
  }

  if(!err){
   const candShifts=s.shifts.filter(t=>!(t.p===pid&&selectedDays.includes(t.d)));
   const newShifts=selectedDays.flatMap(di=>items.map((it,idx)=>({id:`new-${di}-${idx}`,p:pid,sec:it.section,d:di,...it})));
   const afterState={...s,shifts:[...candShifts,...newShifts]};
   const afterAll=afterState.shifts.filter(t=>t.p===pid);
   const afterTotalH=hours(afterState,pid);
   const afterDays=new Set(afterAll.filter(t=>!isNonWorkingStatus(t)).map(t=>t.d)).size;

   for(const di of selectedDays){
    for(const it of items){
     const probe={id:'probe',d:di,a:it.a,b:it.b,kind:it.kind,pending:it.pending};
     if(!['vacaciones','cumpleanos','paseo','permiso'].includes(it.kind)&&blocksTimeOff(s,pid,probe)){
      err=`El ${days[di]} tiene un permiso aprobado incompatible.`;break;
     }
     const fHit=s.classes.filter(c=>c.p===pid&&blocksCommitment(c,probe,0)).map(c=>`${days[di].slice(0,3)} (${commitmentLabel(c)})`);
     if(fHit.length)warns.push(`Choque con ocupación fija: ${fHit.join(', ')}`);
    }
    if(err)break;
   }
   if(!err){
    if(afterTotalH>r.maxH)warns.push(`Total semana: ${afterTotalH}/${r.maxH} h (+${afterTotalH-r.maxH} h extra).`);
    if(afterDays>r.maxD)warns.push(`Supera días trabajados (${afterDays}/${r.maxD}).`);
    if(curMode==='single'){
     const dur=items[0].b-items[0].a;
     if(!r.lengths.includes(dur))warns.push(`Duración (${dur} h) fuera de regla (${r.lengths.join(', ')} h).`);
    }else if(curMode==='split'){
     const d1=items[0].b-items[0].a,d2=items[1].b-items[1].a,tot=d1+d2;
     if(!r.lengths.includes(tot))warns.push(`Total del día (${tot} h) fuera de regla (${r.lengths.join(', ')} h).`);
    }
   }
  }

  if(err){
   statusEl.textContent=err;statusEl.className='modal-status-box is-error';
   submit.textContent='Guardar';submit.className='';
  }else if(warns.length){
   statusEl.innerHTML=[...new Set(warns)].map(w=>`<div>⚠ ${safe(w)}</div>`).join('');
   statusEl.className='modal-status-box modal-alert';
   submit.textContent=selectedDays.length>1?`Guardar (${selectedDays.length} días) con alerta`:'Guardar con alerta';
   submit.className='warn-btn';
  }else{
   let durTxt='';
   if(curMode==='single')durTxt=`${items[0].b-items[0].a} h`;
   else if(curMode==='split'){
    const d1=items[0].b-items[0].a,d2=items[1].b-items[1].a,gapH=Math.max(0,items[1].a-items[0].b);
    durTxt=`${d1}+${d2} = ${d1+d2} h quebrado${gapH?` (${gapH} h corte)`:''}`;
   }else durTxt=dayStatuses[items[0].kind]?.label||'Estado';
   statusEl.textContent=`${durTxt} · Listo para ${selectedDays.length} día${selectedDays.length===1?'':'s'}`;
   statusEl.className='modal-status-box is-ok';
   submit.textContent=selectedDays.length>1?`Guardar en ${selectedDays.length} días`:'Guardar';
   submit.className='';
  }
  submit.disabled=Boolean(err);
 }

 form.querySelectorAll('[data-cell-mode]').forEach(b=>b.onclick=()=>switchMode(b.dataset.cellMode));
 form.querySelector('.modal-mode-tabs').onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const order=['single','split','status'],idx=order.indexOf(curMode);
  const next=e.key==='Home'?0:e.key==='End'?2:(idx+(e.key==='ArrowRight'?1:-1)+3)%3;
  switchMode(order[next]);
  form.querySelector(`[data-cell-mode="${order[next]}"]`)?.focus();
 };
 form.querySelectorAll('[data-split-preset]').forEach(b=>b.onclick=()=>{
  const [a1,b1,a2,b2]=b.dataset.splitPreset.split('|').map(Number);
  switchMode('split');
  form.s1a.value=a1;form.s1b.value=b1;form.s2a.value=a2;form.s2b.value=b2;
  validate();
 });
 form.querySelectorAll('[data-status-pick]').forEach(b=>b.onclick=()=>{
  const [kind,note='']=b.dataset.statusPick.split('|');
  form.status_kind.value=kind;
  form.status_note.value=note;
  validate();
 });
 form.querySelectorAll('[data-days-pick]').forEach(b=>b.onclick=()=>{
  const mode=b.dataset.daysPick;
  form.querySelectorAll('[name=apply_d]').forEach(cb=>{
   const di=Number(cb.value);
   cb.checked=mode==='all'?true:mode==='weekdays'?di<5:di===d;
  });
  validate();
 });
 form.onchange=validate;
 modal.querySelector('#modal-close').onclick=()=>modal.close();
 modal.querySelector('#modal-cancel').onclick=()=>modal.close();
 modal.querySelector('#modal-libre').onclick=async()=>{
  const selectedDays=[...form.querySelectorAll('[name=apply_d]:checked')].map(el=>Number(el.value));
  if(!selectedDays.length)return;
  modal.close();
  await save('set_person_days',{person:pid,days:selectedDays,items:[]});
 };
 form.onsubmit=async e=>{
  e.preventDefault();validate();if(submit.disabled)return;
  const selectedDays=[...form.querySelectorAll('[name=apply_d]:checked')].map(el=>Number(el.value));
  const items=buildItems();
  modal.close();
  await save('set_person_days',{person:pid,days:selectedDays,items});
 };
 validate();
 if(!modal.open)modal.showModal();
}
modal.addEventListener('close',()=>{modal.returnValue=''});
attachLightDismiss(modal);

// Modal para Evento Global del día (PASEO / limpieza masiva)
function openDayEventModal(opener){
 const dialog=document.createElement('dialog');
 dialog.id='day-event-modal';
 dialog.setAttribute('closedby','any');
 dialog.setAttribute('aria-labelledby','day-event-title');
 dialog.innerHTML=`<form id="day-event-form" method="dialog"><div class="plan-modal-head"><div><h1 id="day-event-title">Evento global del día</h1><p id="plan-modal-description">Aplica un PASEO o limpia turnos de todo el local en una sola acción (conserva turnos con 🔒).</p></div><button type="button" class="soft" data-ev-close>Cerrar</button></div><div class="audit-body"><div class="filters"><label>Día<select name="d">${opts(days.map((n,i)=>[i,n]),day)}</select></label><label>Acción<select name="mode_kind"><option value="set:paseo">Marcar PASEO (todo el equipo activo)</option><option value="set:vacaciones">Marcar día especial cerrado</option><option value="clear">Limpiar turnos no fijados de ese día</option></select></label><label>Alcance<select name="section"><option value="">Todo el local</option>${opts(sections(data.state).map(z=>[z.name,z.name]))}</select></label><label>Etiqueta / Motivo (opcional)<input name="note" maxlength="24" placeholder="Ej. PASEO, ANIVERSARIO…"></label></div><div class="actions"><button type="submit">Aplicar a todo el día</button><button type="button" class="soft" data-ev-close>Cancelar</button></div></div></form>`;
 dialog.querySelectorAll('[data-ev-close]').forEach(b=>b.onclick=()=>dialog.close());
 dialog.querySelector('#day-event-form').onsubmit=async e=>{
  e.preventDefault();
  const f=e.target,mk=f.mode_kind.value;
  dialog.close();
  if(mk==='clear')await save('day_event',{d:Number(f.d.value),mode:'clear',section:f.section.value});
  else{
   const [,k]=mk.split(':');
   await save('day_event',{d:Number(f.d.value),mode:'set',kind:k,note:f.note.value.trim(),section:f.section.value});
  }
 };
 attachLightDismiss(dialog);
 dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus()},{once:true});
 document.body.append(dialog);
 dialog.showModal();
}

// Modal de importación rápida desde Excel (pegar tabla NOMINA LUNES..DOMINGO)
function openImportModal(opener){
 const dialog=document.createElement('dialog');
 dialog.id='import-modal';
 dialog.setAttribute('closedby','any');
 dialog.setAttribute('aria-labelledby','import-modal-title');
 dialog.innerHTML=`<form id="excel-import-form" method="dialog"><div class="plan-modal-head"><div><h1 id="import-modal-title">Importar horario desde Excel</h1><p id="plan-modal-description">Copia tu tabla en Excel (columnas Nombre + Lunes a Domingo) y pégala abajo. Detecta turnos normales, quebrados (11/14/15/20), VACACIONES, CUMPLEAÑOS, PASEO, BODEGA, K14 y PENDIENTE.</p></div><button type="button" class="soft" data-imp-close>Cerrar</button></div><div class="audit-body"><label>Tabla copiada (TSV / CSV)<textarea name="raw" rows="8" placeholder="COCINA&#10;ENRIQUE&#9;07...15&#9;07...15&#9;LIBRE&#9;LIBRE&#9;07...15&#9;07...15&#9;09...17" required></textarea></label><div class="filters"><label>Modo<select name="mode"><option value="replace">Reemplazar toda la semana actual</option><option value="merge">Agregar sin borrar los turnos actuales</option></select></label><label class="checkbox-inline"><input type="checkbox" name="learn" checked> ✨ Aprender dotación y plantillas automáticamente tras importar</label></div><div id="import-preview" class="muted">Pega la tabla arriba para ver la vista previa antes de guardar.</div><div class="actions"><button type="submit" disabled>Importar semana</button><button type="button" class="soft" data-imp-close>Cancelar</button></div></div></form>`;
 const form=dialog.querySelector('#excel-import-form'),preview=dialog.querySelector('#import-preview'),submit=form.querySelector('[type=submit]');
 let parsed=null;
 function refreshPreview(){
  const raw=form.raw.value;
  if(!raw.trim()){parsed=null;preview.textContent='Pega la tabla arriba para ver la vista previa.';preview.className='muted';submit.disabled=true;return}
  try{
   parsed=parseExcelSchedule(raw,data.state,sections(data.state));
   const warns=parsed.unparsed.length?`<div class="modal-alert">No se interpretaron ${parsed.unparsed.length} celdas: ${safe(parsed.unparsed.slice(0,5).join(' · '))}</div>`:'';
   const newList=parsed.newPeople.length?`<p class="muted">Empleados nuevos que se añadirán automáticamente (${parsed.newPeople.length}): <strong>${safe(parsed.newPeople.map(p=>`${p.name} (${p.skills[0]}, ${p.contract})`).join(', '))}</strong></p>`:'';
   preview.innerHTML=`<div class="audit-box audit-ok">✓ ${parsed.matchedCount} empleados · ${parsed.shifts.length} turnos/estados listos para importar.</div>${newList}${warns}`;
   preview.className='';
   submit.disabled=parsed.shifts.length===0;
  }catch(err){
   parsed=null;
   preview.textContent=err.message;
   preview.className='danger';
   submit.disabled=true;
  }
 }
 form.raw.oninput=refreshPreview;
 dialog.querySelectorAll('[data-imp-close]').forEach(b=>b.onclick=()=>dialog.close());
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!parsed)return;
  const doLearn=form.learn.checked,mode=form.mode.value;
  dialog.close();
  const ok=await save('import_week',{mode,newPeople:parsed.newPeople,shifts:parsed.shifts});
  if(ok&&doLearn){
   const learned=inferSectionsFromWeek(data.state,sections(data.state));
   await save('batch_sections',{sections:learned});
  }
 };
 attachLightDismiss(dialog);
 dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus()},{once:true});
 document.body.append(dialog);
 dialog.showModal();
 form.raw.focus();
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
 (opener||app.querySelector('[data-tab="Nómina"]'))?.focus();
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
 const personId=btn.dataset.staffPerson,a=Number(btn.dataset.staffA),b=Number(btn.dataset.staffB);
 if(!staffingWorkers(data.state,staffSection,staffDay,a,b).some(w=>w.p.id===personId)){
  staffStatus.textContent='La disponibilidad cambió. Actualiza la semana.';return;
 }
 staffSaving=true;staffBody.inert=true;staffBody.setAttribute('aria-busy','true');
 staffModal.querySelector('#staff-modal-close').disabled=true;
 btn.disabled=true;btn.textContent='Asignando…';staffStatus.textContent='Guardando la asignación…';staffStatus.classList.add('pending');
 try{
  const ok=await save('assign',{person:personId,section:staffSection,d:staffDay,a,b});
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
planModal.innerHTML='<div class="plan-modal-head"><div><h2 id="plan-modal-title" tabindex="-1">Completar / Reacomodar horario</h2><p id="plan-modal-description">Completa espacios libres o reacomoda días para resolver cruces y permisos.</p></div><button type="button" class="soft" id="plan-close">Cerrar</button></div><div id="plan-controls" class="plan-controls"></div><p id="plan-status" role="status" aria-live="polite" aria-atomic="true"></p><div id="plan-body"></div>';
document.body.append(planModal);
const planControls=planModal.querySelector('#plan-controls'),planStatus=planModal.querySelector('#plan-status'),planBody=planModal.querySelector('#plan-body'),planClose=planModal.querySelector('#plan-close');
let planSaving=false,planRun=0,planSnapshot=null,planMode='fill',planFromDay=0,planAllowExc=false;

function groupedProposal(){
 const indexed=proposal.map((t,i)=>({...t,index:i}));
 const dates=weekMeta(weekStart()).dates;
 return days.map((label,d)=>{
  const turns=indexed.filter(t=>t.d===d);
  if(!turns.length)return '';
  const areas=[...new Set(turns.map(t=>t.sec))].sort((a,b)=>a.localeCompare(b,'es'));
  return '<details class="plan-day" data-plan-day="'+d+'" open><summary><span class="plan-day-name">'+label+' '+dates[d].getUTCDate()+'</span><span class="plan-day-count" data-day-count="'+d+'"></span><span class="plan-day-chevron" aria-hidden="true">⌄</span></summary><div class="plan-day-content"><div class="plan-day-tools"><label><input type="checkbox" data-select-day="'+d+'" checked> Seleccionar todo el '+label.toLowerCase()+'</label></div>'+areas.map(area=>'<section class="plan-section" aria-labelledby="plan-section-'+d+'-'+areas.indexOf(area)+'"><h4 id="plan-section-'+d+'-'+areas.indexOf(area)+'"><span class="pill sec-badge" style="--sec:'+safe(sectionColor(data.state,area))+'">'+safe(area)+'</span></h4><div class="grid plan-grid">'+turns.filter(t=>t.sec===area).sort((a,b)=>a.a-b.a||name(a.p).localeCompare(name(b.p),'es')).map(t=>'<label class="plan-row'+(t.tier===3?' plan-row-exc':'')+'"><input name="pick" type="checkbox" checked value="'+t.index+'"><span><strong>'+safe(name(t.p))+'</strong><br>'+clock(t.a)+'–'+clock(t.b)+(t.reason?'<br><small class="'+(t.tier===3?'exc-note':'muted')+'">'+safe(t.reason)+'</small>':'')+'</span></label>').join('')+'</div></section>').join('')+'</div></details>';
 }).join('');
}

function planExplainHtml(report,replanDiff){
 const {stats,uncovered}=report;
 const chips=[
  `<span class="pill">${stats.specialists} en sección principal</span>`,
  stats.backups?`<span class="pill warm">${stats.backups} polivalentes</span>`:'',
  stats.removedInvalid?`<span class="pill warm">${stats.removedInvalid} cruces limpiados</span>`:'',
  stats.rebalanced?`<span class="pill">${stats.rebalanced} reacomodos</span>`:'',
  stats.exceptions?`<span class="pill over-tag">⚠ ${stats.exceptions} con alerta de horas extra</span>`:'',
  uncovered.length?`<span class="pill warm">${uncovered.length} huecos sin cubrir</span>`:'<span class="pill">Cobertura al 100 %</span>'
 ].filter(Boolean).join('');
 const gaps=uncovered.length?`<details class="plan-explain" open><summary>Por qué quedaron ${uncovered.length} huecos sin cubrir</summary><ul>${uncovered.map(u=>`<li><strong>${days[u.d].slice(0,3)} · ${safe(u.sec)}</strong> (${clock(u.a)}–${clock(u.b)}): ${safe(u.summary)}</li>`).join('')}</ul>${!planAllowExc?'<div class="actions"><button type="button" class="soft" id="enable-exc-btn">Probar permitiendo horas extra (+'+Number(data.state.exceptionMaxExtraH??4)+' h con alerta)</button></div>':''}</details>`:'';
 const diffBox=replanDiff?.hasChanges?`<details class="plan-explain plan-diff-box" open><summary>Cambios propuestos en ${replanDiff.counts.people} persona${replanDiff.counts.people===1?'':'s'} (${replanDiff.counts.cells} celdas)</summary><ul>${replanDiff.personDiffs.map(pd=>`<li><strong>${safe(pd.name)}</strong> <small class="muted">(${safe(pd.section)})</small>: ${pd.changes.map(c=>`${safe(c.dayName)} <em>${safe(c.before)} → ${safe(c.after)}</em>`).join(' · ')}</li>`).join('')}</ul></details>`:'';
 return `<div class="plan-summary">${chips}</div>${diffBox}${gaps}`;
}

function renderPlanControls(){
 const maxExtra=Number(data.state.exceptionMaxExtraH??4);
 planControls.innerHTML=`<div class="plan-mode-bar"><div class="view-tabs" role="group" aria-label="Modo del motor"><button type="button" data-plan-mode="fill" aria-selected="${planMode==='fill'}">Completar espacios vacíos</button><button type="button" data-plan-mode="rebalance" aria-selected="${planMode==='rebalance'}">Reacomodar tras cambios</button></div>${planMode==='rebalance'?`<label class="inline-picker">Desde <select id="plan-from-day">${days.map((n,i)=>`<option value="${i}" ${planFromDay===i?'selected':''}>${i===0?'Toda la semana':n}</option>`).join('')}</select></label>`:''}<label class="checkbox-inline"><input type="checkbox" id="plan-allow-exc" ${planAllowExc?'checked':''}> Incluir horas extra con alerta (+${maxExtra} h)</label></div>`;
 planControls.querySelectorAll('[data-plan-mode]').forEach(b=>b.onclick=()=>{planMode=b.dataset.planMode;computePlan()});
 planControls.querySelector('#plan-from-day')?.addEventListener('change',e=>{planFromDay=Number(e.target.value);computePlan()});
 planControls.querySelector('#plan-allow-exc').onchange=e=>{planAllowExc=e.target.checked;computePlan()};
}

function computePlan(){
 const run=++planRun;
 renderPlanControls();
 planBody.replaceChildren();
 planStatus.textContent=planMode==='rebalance'?'Calculando reacomodo de días libres…':'Buscando turnos para cubrir espacios vacíos…';
 planStatus.classList.add('pending');
 requestAnimationFrame(()=>setTimeout(()=>{
  if(!planModal.open||run!==planRun)return;
  try{
   const base=structuredClone(planSnapshot);
   const report=explainWeeklyPlan(base,sections(base),{mode:planMode,fromDay:planFromDay,allowExceptions:planAllowExc});
   proposal=report.plan;
   if(planMode==='rebalance'){
    const replanDiff=diffSchedules(planSnapshot,planSnapshot.shifts,report.nextShifts,weekMeta(weekStart()).label);
    planStatus.textContent=replanDiff.hasChanges
     ?`Reacomodo listo: ${replanDiff.counts.people} empleados ajustados${report.stats.exceptions?` (${report.stats.exceptions} con alerta)`:''}.`
     :'La semana ya está equilibrada bajo las reglas actuales.';
    planBody.innerHTML=planExplainHtml(report,replanDiff)+(replanDiff.hasChanges?`<form id="plan-rebalance"><div class="plan-modal-footer"><span>Los turnos fijados con 🔒 y días especiales se conservan intactos.</span><button type="submit" class="${report.stats.exceptions?'warn-btn':''}">${report.stats.exceptions?'Aplicar reacomodo con alertas':'Aplicar reacomodo'}</button><button type="button" class="soft" id="plan-discard">Cancelar</button></div></form>`:'');
    planBody.querySelector('#enable-exc-btn')?.addEventListener('click',()=>{planAllowExc=true;computePlan()});
    planBody.querySelector('#plan-discard')?.addEventListener('click',()=>planModal.close());
    planBody.querySelector('#plan-rebalance')?.addEventListener('submit',async e=>{
     e.preventDefault();if(planSaving)return;
     planSaving=true;planBody.inert=true;planControls.inert=true;planClose.disabled=true;
     planStatus.textContent='Guardando reacomodo semanal…';planStatus.classList.add('pending');
     try{
      const ok=await save('replan',{expected_shifts:planSnapshot.shifts,shifts:report.nextShifts});
      if(ok)planModal.close();
      else planStatus.textContent=notice.textContent;
     }finally{
      planSaving=false;planBody.inert=false;planControls.inert=false;planClose.disabled=false;planStatus.classList.remove('pending');
     }
    });
    return;
   }

   planStatus.textContent=proposal.length
    ?`${proposal.length} turnos propuestos${report.stats.exceptions?` (${report.stats.exceptions} con alerta)`:''}.`
    :'No hay turnos adicionales que encajen sin mover días libres. Prueba "Reacomodar tras cambios".';
   if(!proposal.length){
    planBody.innerHTML=planExplainHtml(report,null)+(planSnapshot.shifts.length?'<div class="actions"><button type="button" id="switch-to-rebalance">Probar Reacomodar tras cambios</button></div>':'');
    planBody.querySelector('#enable-exc-btn')?.addEventListener('click',()=>{planAllowExc=true;computePlan()});
    planBody.querySelector('#switch-to-rebalance')?.addEventListener('click',()=>{planMode='rebalance';computePlan()});
    return;
   }
   planBody.innerHTML=planExplainHtml(report,null)+'<form id="plan"><div class="plan-days">'+groupedProposal()+'</div><div class="plan-modal-footer"><span id="plan-count" role="status" aria-live="polite" aria-atomic="true"></span><button type="submit">Asignar seleccionados</button><button type="button" class="soft" id="plan-discard">Descartar</button></div></form>';
   planBody.querySelector('#enable-exc-btn')?.addEventListener('click',()=>{planAllowExc=true;computePlan()});
   planBody.querySelector('#plan-discard').onclick=()=>planModal.close();
   const form=planBody.querySelector('form'),submit=form.querySelector('[type=submit]');
   function count(){
    const checked=[...form.querySelectorAll('[name=pick]:checked')];
    const n=checked.length;
    const hasExc=checked.some(el=>proposal[Number(el.value)]?.tier===3);
    planBody.querySelector('#plan-count').textContent=n+' de '+proposal.length+' seleccionados'+(hasExc?' · Incluye alertas':'');
    submit.className=hasExc?'warn-btn':'';
    submit.textContent=hasExc?'Asignar con alertas':'Asignar seleccionados';
    submit.disabled=n===0;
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
    const chosen=[...form.querySelectorAll('[name=pick]:checked')].map(el=>{const t=proposal[Number(el.value)];return {p:t.p,sec:t.sec,d:t.d,a:t.a,b:t.b,...(t.exception?{exception:t.exception}:{})}});
    if(!chosen.length)return;
    planSaving=true;planBody.inert=true;planControls.inert=true;planClose.disabled=true;
    submit.textContent='Asignando…';planStatus.textContent='Guardando '+chosen.length+' turnos…';planStatus.classList.add('pending');
    try{
     const ok=await save('plan',{expected:planSnapshot,plan:chosen});
     if(ok)planModal.close();
     else planStatus.textContent=notice.textContent+' Cierra y vuelve a generar la propuesta.';
    }finally{
     planSaving=false;planBody.inert=false;planControls.inert=false;planClose.disabled=false;planStatus.classList.remove('pending');
    }
   };
  }catch(e){planStatus.textContent='No se pudo generar la propuesta. '+e.message}
  finally{planStatus.classList.remove('pending')}
 },0));
}

function openPlanModal(initialMode){
 const hasCritical=auditWeek(data.state,sections(data.state)).level==='critical';
 planMode=initialMode||(hasCritical&&data.state.shifts.length?'rebalance':'fill');
 planFromDay=0;
 planAllowExc=false;
 planSnapshot=structuredClone(data.state);
 planModal.querySelector('h2').textContent='Completar / Reacomodar · '+weekMeta(weekStart()).label;
 if(!planModal.open)planModal.showModal();
 planModal.querySelector('h2').focus();
 computePlan();
}

planClose.onclick=()=>planModal.close();
planModal.addEventListener('cancel',e=>{if(planSaving)e.preventDefault()});
planModal.addEventListener('close',()=>{planRun++;proposal=null;app.querySelector('[data-op=draft]')?.focus()});
planModal.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const controls=[...planModal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'));
 if(!controls.length){e.preventDefault();planModal.querySelector('h2').focus();return}
 const first=controls[0],last=controls.at(-1),active=document.activeElement;
 if(e.shiftKey&&(active===first||!controls.includes(active))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(active===last||!controls.includes(active))){e.preventDefault();first.focus()}
});

async function runPngDownload(trigger){
 if(trigger)trigger.disabled=true;
 const label=trigger?.textContent;
 if(trigger)trigger.textContent='Preparando PNG…';
 try{await exportPng(data.state,weekStart());flash('PNG listo para descargar')}
 catch(e){flash(e.message)}
 finally{if(trigger){trigger.disabled=false;trigger.textContent=label}}
}

function showAudit(intent,opener){
 openAuditModal({
  state:data.state,
  startIso:weekStart(),
  intent,
  opener,
  notify:flash,
  onPublish:silentPublish,
  onRebalance:()=>openPlanModal('rebalance'),
  onExportPng:()=>runPngDownload(opener),
  onShareWhatsApp:()=>shareWeeklySchedule(data.state,weekStart(),opener,flash,{onPublish:silentPublish})
 });
}

async function switchWeek(targetIso){
 try{data=await openRoom(targetIso);proposal=null;render();flash('Semana del '+weekMeta(targetIso).label)}
 catch(e){flash(e.message)}
}

app.onclick=e=>{
 const summary=e.target.closest('[data-staff-area] > summary');
 if(summary){e.preventDefault();openStaffModal(summary.parentElement.dataset.staffArea,day);return}
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.staffPerson){
  const personId=b.dataset.staffPerson,section=b.dataset.staffSection,d=Number(b.dataset.staffDay),a=Number(b.dataset.staffA),end=Number(b.dataset.staffB);
  const available=staffingWorkers(data.state,section,d,a,end).some(x=>x.p.id===personId);
  if(!available){flash('La disponibilidad cambió. Actualiza la semana.');return}
  return save('assign',{person:personId,section,d,a,b:end});
 }
 if(b.dataset.jumpDay!==undefined){day=Number(b.dataset.jumpDay);payrollView='day';render();return}
 if(b.dataset.movePerson){
  const pid=b.dataset.movePerson,dir=Number(b.dataset.dir),people=data.state.people,p=people.find(x=>x.id===pid);
  if(!p)return;
  const sameSec=people.filter(x=>x.skills[0]===p.skills[0]);
  const pos=sameSec.findIndex(x=>x.id===pid),targetPos=pos+dir;
  if(targetPos<0||targetPos>=sameSec.length)return;
  const swapWith=sameSec[targetPos];
  const ids=people.map(x=>x.id);
  const iA=ids.indexOf(pid),iB=ids.indexOf(swapWith.id);
  [ids[iA],ids[iB]]=[ids[iB],ids[iA]];
  return save('reorder_people',{order:ids});
 }
 if(b.dataset.payrollView){payrollView=b.dataset.payrollView;render();app.querySelector('[data-payroll-view="'+payrollView+'"]')?.focus();return}
 if(b.dataset.cfgView){configView=b.dataset.cfgView;render();app.querySelector('[data-cfg-view="'+configView+'"]')?.focus();return}
 if(b.dataset.pickSection!==undefined){sectionId=b.dataset.pickSection||'__new__';render();return}
 if(b.dataset.pickDay!==undefined){day=Number(b.dataset.pickDay);render();return}
 if(b.dataset.swatch){const inp=document.querySelector('#section [name=color]');if(inp)inp.value=b.dataset.swatch;document.querySelectorAll('.swatch').forEach(sw=>sw.setAttribute('aria-pressed',sw===b));return}
 if(b.dataset.cell){const [pid,d,h]=b.dataset.cell.split('|');openShiftModal(pid,Number(d),h!==undefined?Number(h):undefined);return}
 if(b.dataset.tab){proposal=null;tab=b.dataset.tab;render();if(tab==='Coberturas')save('read');return}
 const op=b.dataset.op,id=b.dataset.id;if(!op)return;

 if(op==='learn-sections'){
  if(!data.state.shifts.length){flash('Primero carga o arma una semana para aprender la dotación.');return}
  const learned=inferSectionsFromWeek(data.state,sections(data.state));
  if(sectionId==='__new__')sectionId='';
  return save('batch_sections',{sections:learned});
 }
 if(op==='apply-kfc-presets'){
  sectionId='';
  return save('batch_sections',{sections:kfcSectionPresets});
 }
 if(op==='add-section-slot'){
  const group=b.dataset.group||'weekday';
  const list=app.querySelector(`#section [data-slot-group="${group}"]`);
  if(!list||list.querySelectorAll('.slot-row').length>=8)return;
  const last=list.querySelector('.slot-row:last-of-type');
  const nextA=last?Number(last.querySelector('[name=slot_b]').value):12;
  const a=nextA>=24?12:nextA,endB=Math.min(24,a+4);
  list.querySelector('.actions').insertAdjacentHTML('beforebegin',slotRow({a,b:endB,min:1},true,group));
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
 if(op==='add-section-template'){
  const box=app.querySelector('#template-rows');
  if(!box||box.querySelectorAll('.template-row').length>=12)return;
  box.insertAdjacentHTML('beforeend',templateRow({name:'Turno',a:10,b:18}));
  return;
 }
 if(op==='del-section-template'){b.closest('.template-row')?.remove();return}
 if(op==='preset-kfc-templates'){
  const box=app.querySelector('#template-rows');if(!box)return;
  box.innerHTML=[
   {name:'Apertura',a:7,b:15},
   {name:'Intermedio',a:10,b:18},
   {name:'Cierre',a:15,b:23},
   {name:'Refuerzo noche',a:19,b:23}
  ].map(templateRow).join('');
  return;
 }
 if(op==='open-profile'){openProfile(id,b,'data');return}
 if(op==='open-profile-leaves'){openProfile(id,b,'leaves');return}
 if(op==='quick-open-leaves'){const sel=app.querySelector('#quick-leave-person');if(sel?.value)openProfile(sel.value,b,'leaves');return}
 if(op==='manage-users'){openUserManagement(init);return}
 if(op==='prev-week')return switchWeek(shiftIso(weekStart(),-7));
 if(op==='next-week')return switchWeek(shiftIso(weekStart(),7));
 if(op==='copy-prev-week')return save('copy_week',{from_week:shiftIso(weekStart(),-7),clean_events:true});
 if(op==='open-import'){openImportModal(b);return}
 if(op==='open-day-event'){openDayEventModal(b);return}
 if(op==='leave-approve-replan')return decidePermission(b.dataset.ids||id,'approve',b.dataset.date,true);
 if(op==='leave-approve'||op==='leave-deny')return decidePermission(b.dataset.ids||id,op==='leave-approve'?'approve':'deny',b.dataset.date,false);
 if(op==='whatsapp-employee-access'){shareEmployeeWhatsApp(id,b);return}
 if(op==='copy-employee-access'){copyEmployeeAccess(id,b);return}
 if(op==='draft'){openPlanModal();return}
 if(op==='open-audit'){showAudit('inspect',b);return}
 if(op==='whatsapp-schedule'){
  if(auditWeek(data.state,sections(data.state)).level==='critical'){showAudit('whatsapp',b);return}
  shareWeeklySchedule(data.state,weekStart(),b,flash,{onPublish:silentPublish});
  return;
 }
 if(op==='png'){
  if(auditWeek(data.state,sections(data.state)).level==='critical'){showAudit('png',b);return}
  runPngDownload(b);
  return;
 }

 save(op,{shift:id,person:op==='offer'?document.getElementById('cand-'+id).value:undefined});
};

app.onchange=e=>{
 if(e.target.id==='toggle-archived'){showArchived=e.target.checked;render();return}
 if(e.target.id==='split-weekend-toggle'){
  const wk=app.querySelector('#section [data-slot-group="weekend"]');
  const lg=app.querySelector('#weekday-slots-legend');
  const splitBox=app.querySelector('#cfg-slots-split');
  if(wk)wk.hidden=!e.target.checked;
  if(splitBox)splitBox.setAttribute('data-split',String(e.target.checked));
  if(lg)lg.textContent=e.target.checked?'Entre semana (Lun–Jue)':'Horario y mínimo diario';
  return;
 }
 if(e.target.matches('#section [name=color]')){document.querySelectorAll('.swatch').forEach(sw=>sw.setAttribute('aria-pressed',sw.dataset.swatch===e.target.value));return}
 if(e.target.id==='roster-area'){rosterArea=e.target.value;render();app.querySelector('#roster-area')?.focus();return}
 if(e.target.id==='day'){day=Number(e.target.value);render()}
};

app.addEventListener('keydown',e=>{
 const pTab=e.target.closest('[data-payroll-view]');
 if(pTab&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
  e.preventDefault();payrollView=e.key==='Home'?'week':e.key==='End'?'day':payrollView==='week'?'day':'week';render();app.querySelector('[data-payroll-view="'+payrollView+'"]')?.focus();return;
 }
 const cTab=e.target.closest('[data-cfg-view]');
 if(cTab&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
  e.preventDefault();configView=e.key==='Home'?'sections':e.key==='End'?'rules':configView==='sections'?'rules':'sections';render();app.querySelector('[data-cfg-view="'+configView+'"]')?.focus();
 }
});

app.onsubmit=async e=>{
 e.preventDefault();const f=e.target,form=new FormData(f),fields=Object.fromEntries(form);
 try{
  if(f.id==='section'){
   const readSlots=sel=>[...f.querySelectorAll(sel)].map(r=>({a:Number(r.querySelector('[name=slot_a]').value),b:Number(r.querySelector('[name=slot_b]').value),min:Number(r.querySelector('[name=slot_min]').value)}));
   const slots=readSlots('[data-slot-group="weekday"] .slot-row');
   const splitWk=f.querySelector('#split-weekend-toggle')?.checked;
   const weekendSlots=splitWk?readSlots('[data-slot-group="weekend"] .slot-row'):[];
   if(!slots.length||slots.some(sl=>sl.b<=sl.a||sl.min<1))throw Error('Revisa que cada tramo tenga salida posterior a la entrada y al menos 1 persona.');
   if(splitWk&&(!weekendSlots.length||weekendSlots.some(sl=>sl.b<=sl.a||sl.min<1)))throw Error('Revisa los tramos de fin de semana (Vie–Dom).');
   const templates=[...f.querySelectorAll('#template-rows .template-row')].map(r=>({name:r.querySelector('[name=tpl_name]').value.trim(),a:Number(r.querySelector('[name=tpl_a]').value),b:Number(r.querySelector('[name=tpl_b]').value)}));
   if(templates.some(tp=>!tp.name||tp.b<=tp.a))throw Error('Revisa que cada plantilla de turno tenga nombre y salida posterior a la entrada.');
   const allSlots=[...slots,...weekendSlots];
   const prevSection=sectionId,targetSection=fields.name.trim();
   sectionId=targetSection;
   const ok=await save('section',{
    name:targetSection,
    relay:fields.relay==='1',
    slots,
    weekendSlots,
    templates,
    a:Math.min(...allSlots.map(x=>x.a)),
    b:Math.max(...allSlots.map(x=>x.b)),
    min:Math.max(...allSlots.map(x=>x.min)),
    days:form.getAll('days').map(Number),
    color:fields.color
   });
   if(!ok){sectionId=prevSection;render()}
   return ok;
  }
  if(f.id==='class-buffer-form')return save('settings',{
   classBuffer:Number(fields.classBuffer),
   exceptionMaxExtraH:Number(fields.exceptionMaxExtraH),
   exceptionAllowExtraDay:f.elements.namedItem('exceptionAllowExtraDay').checked,
   exceptionAllowLength:f.elements.namedItem('exceptionAllowLength').checked
  });
  if(f.dataset.rule){
   const lengths=fields.lengths.split(',').map(v=>Number(v.trim())).filter(n=>!Number.isNaN(n));
   if(!lengths.length||lengths.some(v=>v<1||v>14||(v*2)%1!==0))throw Error('Las duraciones deben ser números entre 1 y 14 en pasos de 0.5 (ej. 4, 4.5, 5, 6, 8).');
   return save('rule',{contract:f.dataset.rule,rule:{minH:+fields.minH,maxH:+fields.maxH,minD:+fields.minD,maxD:+fields.maxD,lengths}});
  }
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
