import {weeklyPlan} from '../domain/planner.js';
import {imagePanel,handleImage} from './class-image.js';
import {roster,exportPng,staffing,sections} from './roster.js';
import {sectionForm,employeeForm} from './manage.js';
import {days,stations,clock,hour,hours,candidates,overlaps,parseClasses} from '../domain/week.js';
import {openRoom,action,workerLink} from '../data/room.js';

const app=document.querySelector('#app'),notice=document.querySelector('#notice');
let proposal=null,rosterArea='',editOpen=false;
let sectionId='',employeeId='',builderPerson='',builderSection='',manualHours={};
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
function title(h,sub,tag){return `<section class="hero"><div><small>Semana del 7 al 13 dic 2026</small><h1>${h}</h1><p>${sub}</p></div><div class="ticket">${tag}</div></section>`}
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
 (admin()?'<section class="panel"><h2>Armar semana por persona</h2>'+buildWeekPanel(s)+'</section><section class="panel"><h2>Rellenar semana automáticamente</h2>'+planPanel()+'</section>':'')+(admin()?`<details class="panel"><summary>Añadir turno puntual</summary><form id="assign"><div class="filters"><label>Sección<select name="section">${opts(sections(s).map(x=>[x.name,x.name]))}</select></label><label>Desde<input type="time" name="a" value="12:00" required></label><label>Hasta<input type="time" name="b" value="16:00" required></label><label>Trabajador<select name="person"></select></label></div><button>Asignar turno</button></form></details>`:'');
}
function draftShifts(){
 const byDay=new Map();
 for(const [key,sec] of Object.entries(manualHours)){
  const [p,d,h]=key.split('|'),k=p+'|'+d;
  if(!byDay.has(k))byDay.set(k,[]);
  byDay.get(k).push({h:Number(h),sec});
 }
 const out=[];
 for(const [k,list] of byDay){
  const [p,d]=k.split('|');list.sort((a,b)=>a.h-b.h);
  for(const item of list){
   const prev=out.at(-1);
   if(prev&&prev.p===p&&prev.d===Number(d)&&prev.sec===item.sec&&prev.b===item.h)prev.b=item.h+0.5;
   else out.push({p,sec:item.sec,d:Number(d),a:item.h,b:item.h+0.5});
  }
 }
 return out;
}
function buildWeekPanel(s){
 if(!s.people.length)return '<p>Añade empleados en Equipo para armar sus turnos.</p>';
 if(!s.people.some(p=>p.id===builderPerson))builderPerson=s.people[0].id;
 const p=person(builderPerson),skills=p.skills.length?p.skills:sections(s).map(z=>z.name);
 if(!skills.includes(builderSection))builderSection=skills[0]||'';
 const r=s.rules[p.contract],draft=draftShifts(),pDraft=draft.filter(t=>t.p===p.id);
 const baseH=hours(s,p.id),addH=pDraft.reduce((n,t)=>n+t.b-t.a,0);
 const usedDays=new Set([...s.shifts.filter(t=>t.p===p.id),...pDraft].map(t=>t.d)).size;
 const minH=Math.min(7,...sections(s).map(z=>Math.floor(z.a))),maxH=Math.max(24,...sections(s).map(z=>Math.ceil(z.b)));
 const hoursList=Array.from({length:(maxH-minH)*2},(_,i)=>minH+i*0.5);
 const grid=days.map((dName,d)=>{
  const dayDraft=pDraft.filter(t=>t.d===d).map(t=>`${clock(t.a)}–${clock(t.b)} (${t.b-t.a}h)`).join(', ');
  const btns=hoursList.map(h=>{
   const slot={d,a:h,b:h+0.5};
   const assigned=s.shifts.some(t=>t.p===p.id&&overlaps(t,slot));
   const hasClass=s.classes.some(c=>c.p===p.id&&overlaps(c,slot));
   const key=`${p.id}|${d}|${h}`,picked=Boolean(manualHours[key]);
   const cls=assigned?'assigned':hasClass?'class':picked?'picked':'';
   const label=clock(h);
   return `<button type="button" class="hbtn ${cls}" data-hour="${d}|${h}" ${assigned||hasClass?'disabled':''} aria-pressed="${picked}" title="${assigned?'Turno ya asignado':hasClass?'Choca con clase':label+'–'+clock(h+0.5)}">${label}</button>`;
  }).join('');
  return `<div class="day-row"><div class="day-head"><strong>${dName.slice(0,3)}</strong>${dayDraft?`<span class="pill">${safe(dayDraft)}</span>`:''}</div><div class="hour-grid">${btns}</div></div>`;
 }).join('');
 return `<div class="filters"><label>Persona<select id="builder-person">${opts(s.people.map(x=>{const dh=draft.filter(t=>t.p===x.id).reduce((n,t)=>n+t.b-t.a,0);return [x.id,`${x.name} (${hours(s,x.id)+(dh?'+'+dh:'')}/${s.rules[x.contract].maxH}h)`]}),p.id)}</select></label><label>Sección<select id="builder-section">${opts(skills.map(x=>[x,x]),builderSection)}</select></label></div><p class="muted"><strong>${safe(p.name)}</strong>: ${baseH+addH}/${r.maxH} h · ${usedDays}/${r.maxD} días · Duraciones válidas: ${r.lengths.join(', ')} h</p><div class="legend"><span class="pill">Disponible</span><span class="pill picked-tag">Seleccionado</span><span class="pill assigned-tag">Ya asignado</span><span class="pill warm">Clase</span></div><div class="week-builder">${grid}</div><div class="actions">${button('save-manual',`Guardar turnos (${draft.length})`)} ${draft.length?button('clear-manual','Limpiar selección','',true):''}</div>`;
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
function render(){const screens={Coberturas:coverage,Semana:week,...(admin()?{Nómina:()=>roster(data.state,rosterArea),Equipo:()=>team(),Configuración:()=>title('Configuración','Ajusta la dotación por sección y las jornadas del equipo.','Ajustes')+sectionForm(data.state,sectionId)+rules()}:{Clases:classes})};
 document.querySelector('#identity').textContent=admin()?'Encargado':name(data.role);
 const legacy=admin()&&localStorage.getItem('tl.room')?(new URLSearchParams(location.search).has('anterior')?'<a href="./">Abrir nómina importada</a>':'<a href="?anterior=1">Sala anterior</a>'):'';
 app.innerHTML='<nav aria-label="Secciones">'+Object.keys(screens).map(k=>`<button data-tab="${k}" aria-current="${tab===k}">${k}</button>`).join('')+legacy+'</nav>'+screens[tab]();suggestShift();
}
async function save(op,args={}){
 if(busy)return;busy=true;
 const trigger=document.activeElement?.closest('button'),old=trigger?.textContent;
 const label=({read:'Actualizando la semana…',plan:'Asignando turnos…',offer:'Enviando propuesta…',classes:'Guardando horario…'})[op]||'Guardando cambios…';
 clearTimeout(timer);notice.textContent=label;notice.classList.add('pending');app.setAttribute('aria-busy','true');app.inert=true;
 if(trigger){trigger.textContent=label;trigger.disabled=true}
 try{data=await action(op,args);proposal=null;if(op==='plan')manualHours={};render();flash(op==='read'?'Semana actualizada':op==='plan'?(args.plan.length===1?'1 turno asignado':args.plan.length+' turnos asignados'):'Cambio guardado')}
 catch(e){flash(e.message);if(op==='plan'){proposal=null;render()}}
 finally{busy=false;app.inert=false;app.removeAttribute('aria-busy');notice.classList.remove('pending');if(trigger?.isConnected){trigger.textContent=old;trigger.disabled=false}}
}
app.addEventListener('toggle',e=>{if(e.target.id==='team-edit')editOpen=e.target.open},true);
app.onclick=e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.hour){const k=builderPerson+'|'+b.dataset.hour;if(manualHours[k])delete manualHours[k];else manualHours[k]=builderSection;render();return}
 if(b.id==='show-image'||b.id==='remove-image'){handleImage(b.id==='show-image'?'read':'remove').catch(e=>flash(e.message));return}
 if(b.dataset.tab){proposal=null;tab=b.dataset.tab;render();return}const op=b.dataset.op,id=b.dataset.id;if(!op)return;
 if(op==='clear-manual'){manualHours={};render();return}
 if(op==='save-manual'){const plan=draftShifts();if(!plan.length)return flash('Selecciona al menos una hora.');const bad=plan.find(t=>!data.state.rules[person(t.p).contract].lengths.includes(t.b-t.a));if(bad)return flash(`${name(bad.p)} (${days[bad.d]}): duración de ${bad.b-bad.a} h no permitida; usa ${data.state.rules[person(bad.p).contract].lengths.join(', ')} h.`);return save('plan',{expected:data.state,plan})}
 if(op==='edit-person'){employeeId=id;editOpen=true;render();const field=document.querySelector('#employee [name=name]');field.focus();field.scrollIntoView({block:'center'});return}
 if(op==='draft'){b.disabled=true;b.textContent='Armando semana…';requestAnimationFrame(()=>setTimeout(()=>{if(b.isConnected){proposal=weeklyPlan(data.state,sections(data.state));render();document.querySelector('#plan')?.scrollIntoView({block:'nearest'})}},0));return}
 if(op==='discard'){proposal=null;render();return}
 if(op==='png'){b.disabled=true;const label=b.textContent;b.textContent='Preparando PNG…';requestAnimationFrame(()=>setTimeout(()=>exportPng(data.state).then(()=>flash('PNG listo para descargar')).catch(e=>flash(e.message)).finally(()=>{b.disabled=false;b.textContent=label}),0));return}
 if(op==='remove')return save('classes',{blocks:data.state.classes.filter((_,i)=>i!==Number(id))});
 save(op,{shift:id,person:op==='offer'?document.getElementById('cand-'+id).value:undefined});};
app.onchange=e=>{if(e.target.id==='builder-person'){builderPerson=e.target.value;builderSection='';render();return}if(e.target.id==='builder-section'){builderSection=e.target.value;render();return}if(e.target.id==='roster-area'){rosterArea=e.target.value;render();document.querySelector('#roster-area')?.focus();return}if(e.target.id==='employee-picker'){employeeId=e.target.value;render();return}if(e.target.id==='section-picker'){sectionId=e.target.value;render();return}if(e.target.id==='day'){day=Number(e.target.value);render()}else if(e.target.closest('#assign')&&e.target.name!=='person')suggestShift()};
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
