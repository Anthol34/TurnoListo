import {
 days,
 clock,
 shortClock,
 hours,
 overlaps,
 blocksCommitment,
 sectionSlots,
 blocksTimeOff,
 commitmentLabel,
 shiftLabel,
 shiftKind,
 isDayStatus,
 isLocalWorkShift,
 isActivePerson
} from '../domain/week.js';
import {shortages} from '../domain/planner.js';
import {auditWeek,diffSchedules} from '../domain/audit.js';

const defaults=[{"name":"Cajeros","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Barreros","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Cocina","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Apoyo","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Heladores","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Anfitriones","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]}];
export const palette=['#0f766e','#b45309','#be123c','#1d4ed8','#7e22ce','#15803d','#0369a1','#c2410c','#0e7490','#a21caf'];
const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
export const sections=s=>s.sections||defaults;
export const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function sectionColor(s,name){
 const all=sections(s),idx=all.findIndex(z=>z.name===name);
 if(idx>=0&&/^#[0-9a-f]{6}$/i.test(all[idx].color||''))return all[idx].color.toLowerCase();
 if(idx>=0)return palette[idx%palette.length];
 const hash=[...String(name||'')].reduce((n,ch)=>n+ch.charCodeAt(0),0);
 return palette[hash%palette.length];
}
function hexRgb(hex){const n=parseInt(hex.slice(1),16);return [(n>>16)&255,(n>>8)&255,n&255]}
function contrastInk(hex){
 const [r,g,b]=hexRgb(hex).map(v=>{const c=v/255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4});
 return 0.2126*r+0.7152*g+0.0722*b>0.17913?'#10231e':'#ffffff';
}
function tintHex(hex,mix=0.16){
 const [r,g,b]=hexRgb(hex).map(v=>Math.round(255+(v-255)*mix));
 return `rgb(${r},${g},${b})`;
}
export function shiftIso(iso,deltaDays){
 const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+deltaDays);return d.toISOString().slice(0,10);
}
export function weekMeta(startIso='2026-12-07'){
 const dates=Array.from({length:7},(_,i)=>new Date(shiftIso(startIso,i)+'T00:00:00Z'));
 const a=dates[0],b=dates[6];
 const label=a.getUTCMonth()===b.getUTCMonth()
  ?`${a.getUTCDate()}–${b.getUTCDate()} ${months[b.getUTCMonth()]} ${b.getUTCFullYear()}`
  :`${a.getUTCDate()} ${months[a.getUTCMonth()]} – ${b.getUTCDate()} ${months[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
 return {startIso,dates,label};
}
const ruleOf=(s,c)=>s.rules?.[c]||{minH:30,maxH:30,minD:4,maxD:5,lengths:[4,5,6,8]};

const statusColors={
 pendiente:{bg:'#fef3c7',border:'#d97706',fg:'#78350f',cls:'pending-cell'},
 vacaciones:{bg:'#dbeafe',border:'#2563eb',fg:'#1e3a8a',cls:'status-vacaciones'},
 cumpleanos:{bg:'#fce7f3',border:'#db2777',fg:'#831843',cls:'status-cumpleanos'},
 paseo:{bg:'#e0e7ff',border:'#4f46e5',fg:'#312e81',cls:'status-paseo'},
 permiso:{bg:'#ede9fe',border:'#7c3aed',fg:'#4c1d95',cls:'leave-cell'},
 oficina:{bg:'#e2e8f0',border:'#475569',fg:'#0f172a',cls:'status-especial'},
 tejedora:{bg:'#e2e8f0',border:'#475569',fg:'#0f172a',cls:'status-especial'},
 otro_local:{bg:'#fef9c3',border:'#ca8a04',fg:'#713f12',cls:'status-ext'}
};

function visiblePeopleForSection(s,areaName){
 return s.people.filter(p=>p.skills[0]===areaName&&(isActivePerson(p)||s.shifts.some(t=>t.p===p.id)));
}

export function gridRows(s){
 const rows=[];
 const pubDiff=Array.isArray(s.published_shifts)?diffSchedules(s,s.published_shifts,s.shifts):null;
 for(const area of sections(s)){
  const people=visiblePeopleForSection(s,area.name);
  if(!people.length)continue;
  rows.push({area:area.name,color:sectionColor(s,area.name)});
  for(const p of people){
   const dayLists=days.map((_,d)=>s.shifts.filter(t=>t.d===d&&t.p===p.id).sort((x,y)=>(isDayStatus(x)?1:0)-(isDayStatus(y)?1:0)||x.a-y.a));
   const cells=dayLists.map(list=>list.map(t=>shiftLabel(t)+(!isDayStatus(t)&&shiftKind(t)==='shift'&&t.sec!==area.name?' '+t.sec.slice(0,4).toUpperCase():'')));
   const kinds=dayLists.map(list=>list[0]?shiftKind(list[0]):'');
   const statuses=dayLists.map(list=>Boolean(list[0]&&isDayStatus(list[0])));
   const locks=dayLists.map(list=>list.some(t=>t.locked));
   const leaves=days.map((_,d)=>!dayLists[d].length&&(s.time_off||[]).some(x=>x.p===p.id&&x.d===d&&x.a==null));
   const secColors=dayLists.map(list=>list[0]?sectionColor(s,list[0].sec):'');
   const conflicts=dayLists.map(list=>list.some(t=>s.classes.some(c=>c.p===p.id&&blocksCommitment(c,t,0))||(!['vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))&&blocksTimeOff(s,p.id,t))));
   const changed=days.map((_,d)=>Boolean(pubDiff?.changedCells.has(`${p.id}|${d}`)));
   const totalH=hours(s,p.id),r=ruleOf(s,p.contract),overH=totalH>r.maxH?totalH-r.maxH:0;
   const usedDays=new Set(s.shifts.filter(t=>t.p===p.id&&!['pendiente','vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))).map(t=>t.d)).size;
   const overD=usedDays>r.maxD?usedDays-r.maxD:0;
   rows.push({id:p.id,name:p.name,archived:!isActivePerson(p),cells,kinds,statuses,locks,leaves,secColors,conflicts,changed,totalH,maxH:r.maxH,overH,usedDays,maxD:r.maxD,overD});
  }
 }
 return rows;
}

export function weekGapsSummary(s){
 const secs=sections(s);
 const all=[];
 for(let d=0;d<7;d++){
  for(const z of secs.filter(x=>x.days.includes(d))){
   for(const g of shortages(s,z,d)){
    all.push({d,sec:z.name,a:g.a,b:g.b,lack:g.lack||1});
   }
  }
 }
 return all;
}

export function roster(s,area='',editable=false,startIso='2026-12-07'){
 const w=weekMeta(startIso);
 const visible=area?{...s,people:s.people.filter(p=>p.skills[0]===area)}:s;
 const rows=gridRows(visible),head=days.map((d,i)=>d.slice(0,3)+' '+String(w.dates[i].getUTCDate()).padStart(2,'0'));
 const audit=auditWeek(s,sections(s));
 const gaps=weekGapsSummary(s);
 const pubDiff=Array.isArray(s.published_shifts)?diffSchedules(s,s.published_shifts,s.shifts,w.label):null;
 const auditCls=audit.level==='critical'?'audit-pill-critical':audit.level==='warn'?'audit-pill-warn':'audit-pill-ok';
 const auditIcon=audit.level==='critical'?'🔴':audit.level==='warn'?'🟡':'🟢';
 const auditBtn=`<button type="button" class="soft ${auditCls}" data-op="open-audit" aria-haspopup="dialog">${auditIcon} ${audit.level==='critical'?audit.critical.length+' críticas':audit.level==='warn'?audit.warnings.length+' avisos':'Verificado'}</button>`;
 const copyBtn=editable&&!s.shifts.length?'<button type="button" class="soft" data-op="copy-prev-week">Copiar semana anterior</button>':'';
 const diffBanner=pubDiff?.hasChanges?`<div class="diff-banner"><span><strong>${pubDiff.counts.people} persona${pubDiff.counts.people===1?'':'s'} cambiada${pubDiff.counts.people===1?'':'s'}</strong> (${pubDiff.counts.cells} celdas con ★) frente a la versión enviada.</span><button type="button" class="soft" data-op="open-audit">Ver corrección WhatsApp</button></div>`:'';
 const gapsBanner=editable&&gaps.length?`<details class="gaps-strip"><summary>⚠ Faltan ${gaps.length} tramo${gaps.length===1?'':'s'} por cubrir esta semana (pulsa para resolver)</summary><div class="gaps-chips">${gaps.slice(0,12).map(g=>`<button type="button" class="soft gap-jump-btn" data-jump-day="${g.d}">${days[g.d].slice(0,3)} · ${esc(g.sec)} ${clock(g.a)}–${clock(g.b)} (-${g.lack})</button>`).join('')}${gaps.length>12?`<span class="muted">+${gaps.length-12} más en auditoría</span>`:''}</div></details>`:'';
 const activeCount=rows.filter(r=>r.id&&!r.archived).length;
 const legend='<div class="legend">'+sections(s).map(z=>`<span class="pill sec-badge" style="--sec:${esc(sectionColor(s,z.name))}">${esc(z.name)}</span>`).join('')+'<span class="pill pending-tag">PENDIENTE</span><span class="pill status-vacaciones">VACACIONES</span><span class="pill status-cumpleanos">CUMPLEAÑOS</span><span class="pill status-paseo">PASEO</span><span class="pill leave-tag">Permiso</span><span class="pill conflict-tag">⚠ Cruce</span></div>';

 return '<section class="panel"><div class="line"><h2>Nómina semanal</h2><div class="actions">'+copyBtn+(editable?'<button type="button" data-op="draft" aria-haspopup="dialog" aria-controls="plan-modal">Completar / Reacomodar</button><button type="button" class="soft" data-op="open-import">Pegar desde Excel</button><button type="button" class="soft" data-op="open-day-event">Evento del día</button>':'')+auditBtn+'<button type="button" class="soft" data-op="png">PNG</button><button type="button" class="soft" data-op="whatsapp-schedule" aria-label="Compartir horario por WhatsApp">WhatsApp</button></div></div>'+
  diffBanner+gapsBanner+
  '<div class="roster-tools"><span>'+w.label+' · '+activeCount+' activos'+(editable?' · Pulsa una celda para asignar, partir o copiar a varios días':'')+'</span><label>Sección <select id="roster-area"><option value="">Todas</option>'+sections(s).map(z=>'<option '+(z.name===area?'selected':'')+'>'+esc(z.name)+'</option>').join('')+'</select></label></div>'+
  legend+
  '<div class="scrollgrid" tabindex="0" role="region" aria-label="Nómina semanal"><table><thead><tr><th>Empleado</th>'+head.map(d=>'<th>'+d+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>r.area?'<tr><th class="group sec-badge" style="--sec:'+esc(r.color)+'" colspan="8">'+esc(r.area)+'</th></tr>':'<tr><th><div class="emp-cell-head"><span>'+esc(r.name)+(r.archived?' <small class="muted">(Arch.)</small>':'')+'</span><small class="muted">'+r.totalH+'/'+r.maxH+'h</small></div>'+(r.overH?'<span class="over-tag" title="Supera regla ('+r.totalH+'/'+r.maxH+' h)">+'+r.overH+'h ⚠</span>':'')+(r.overD?' <span class="over-tag" title="Supera días trabajados ('+r.usedDays+'/'+r.maxD+' d)">'+r.usedDays+'d ⚠</span>':'')+'</th>'+r.cells.map((c,d)=>{
   const bad=r.conflicts[d],kind=r.kinds[d],isSt=r.statuses[d],isLock=r.locks[d],isLeave=r.leaves[d],isChg=r.changed[d];
   const stMeta=statusColors[kind];
   const lockMark=isLock?'<span class="lock-mark" title="Fijado con candado">🔒</span> ':'';
   const chgMark=isChg?'<span class="chg-mark" title="Cambiado frente a versión publicada">★</span> ':'';
   const content=c.length?(chgMark+lockMark+c.map(esc).join('<br>')+(bad?'<span class="conflict-label">⚠ Cruce</span>':'')):(isLeave?(chgMark+'<span class="leave-cell-label">PERMISO</span>'):(chgMark+'—'));
   const col=r.secColors[d];
   let tdCls='off';
   let styleAttr='';
   if(c.length){
    if(bad)tdCls='work conflict-overlap';
    else if(stMeta&&(isSt||kind==='otro_local'))tdCls='work '+stMeta.cls;
    else{tdCls='work sec-cell';if(col)styleAttr=` style="--sec:${esc(col)}"`}
   }else if(isLeave)tdCls='leave-cell';
   if(isChg)tdCls+=' changed-cell';
   return '<td class="'+tdCls+'"'+styleAttr+'>'+(editable?'<button type="button" class="cell-btn" data-cell="'+esc(r.id)+'|'+d+'" aria-label="Asignar o editar turno de '+esc(r.name)+' el '+days[d]+'">'+content+'</button>':content)+'</td>';
  }).join('')+'</tr>').join('')+(rows.length?'':'<tr><td colspan="8">Sin empleados en esta sección.</td></tr>')+'</tbody></table></div></section>';
}

export async function weeklyPngFile(s,startIso='2026-12-07'){
 const w=weekMeta(startIso),rows=gridRows(s),cell=188,left=240,width=left+7*cell;
 const height=r=>r.area?34:Math.max(42,12+20*Math.max(1,...r.cells.map(c=>c.length)));
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=106+rows.reduce((n,r)=>n+height(r),0)+36;
 const c=canvas.getContext('2d');c.textBaseline='middle';
 function box(x,y,w,h,bg,txt,color='#10231e',bold=false){c.fillStyle=bg;c.fillRect(x,y,w-1,h-1);c.fillStyle=color;c.font=(bold?'bold ':'')+'16px system-ui';c.fillText(txt,x+8,y+h/2,w-16)}
 c.fillStyle='#94a8a0';c.fillRect(0,0,width,canvas.height);box(0,0,width,64,'#124942','TurnoListo   /   Semana del '+w.label,'#fff',true);
 box(0,64,left,42,'#d2dee3','NÓMINA');days.forEach((d,i)=>box(left+i*cell,64,cell,42,'#d2dee3',d+' '+w.dates[i].getUTCDate(),'#10231e',true));
 let y=106;
 for(const r of rows){
  const h=height(r);
  if(r.area)box(0,y,width,h,r.color,r.area.toUpperCase(),contrastInk(r.color),true);
  else{
   box(0,y,left,h,'#f3f5ed',r.name,'#10231e',true);
   r.cells.forEach((list,i)=>{
    const x=left+i*cell,col=r.secColors[i],kind=r.kinds[i],st=statusColors[kind];
    let bg='#dce5ec',bar='',fg='#10231e',bold=false;
    if(list.length){
     if(st&&(r.statuses[i]||kind==='otro_local')){bg=st.bg;bar=st.border;fg=st.fg;bold=true}
     else{bg=tintHex(col,0.16);bar=col}
    }else if(r.leaves[i]){bg='#ede9fe';bar='#7c3aed';fg='#4c1d95';bold=true}
    box(x,y,cell,h,bg,list.length?'':(r.leaves[i]?'PERMISO':'LIBRE'),r.leaves[i]?fg:'#64748b',bold);
    if(bar){c.fillStyle=bar;c.fillRect(x,y,6,h-1)}
    list.forEach((v,j)=>{c.fillStyle=fg;c.font=(bold?'bold ':'')+'15px system-ui';c.fillText(v,x+12,y+h/2+(j-(list.length-1)/2)*20,cell-18)});
   });
  }
  y+=h;
 }
 box(0,y,width,36,'#edf1e7','LIBRE / Sin turno · Vacaciones, Cumpleaños, Paseo y Permisos resaltados por color');
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
 if(!blob)throw Error('No se pudo generar el PNG.');
 return new File([blob],'TurnoListo-'+w.startIso+'.png',{type:'image/png'});
}

export function downloadWeeklyPng(file){
 const u=URL.createObjectURL(file),a=document.createElement('a');a.href=u;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
}
export async function exportPng(s,startIso='2026-12-07'){
 downloadWeeklyPng(await weeklyPngFile(s,startIso));
}

export function staffing(s,day){
 const active=sections(s).filter(z=>z.days.includes(day));
 if(!active.length)return '<p class="muted">Sin dotación configurada para este día.</p>';
 const isWeekend=day>=4;
 const metrics=active.map(z=>{
  const bands=sectionSlots(z,day);
  const hasSplit=Array.isArray(z.weekendSlots)&&z.weekendSlots.length>0;
  const minA=Math.min(...bands.map(x=>x.a)),maxB=Math.max(...bands.map(x=>x.b));
  const shifts=s.shifts.filter(t=>isLocalWorkShift(t)&&t.sec===z.name&&t.d===day&&t.a<maxB&&t.b>minA);
  const cuts=[...new Set([...bands.flatMap(x=>[x.a,x.b]),...shifts.flatMap(t=>[Math.max(minA,t.a),Math.min(maxB,t.b)])])].sort((a,b)=>a-b);
  const gaps=[];let missing=0,worstLack=0,minCount=Infinity,maxReq=0,covered=0,required=0;
  cuts.slice(0,-1).forEach((a,i)=>{
   const b=cuts[i+1];
   const req=Math.max(0,...bands.filter(x=>x.a<=a&&b<=x.b).map(x=>x.min));
   if(!req)return;
   const count=new Set(shifts.filter(t=>t.a<=a&&t.b>a).map(t=>t.p)).size;
   const lack=Math.max(0,req-count);
   required+=req*(b-a);
   covered+=Math.min(count,req)*(b-a);
   missing+=lack*(b-a);
   if(lack>worstLack){worstLack=lack;minCount=count;maxReq=req}
   else if(!worstLack&&count<minCount){minCount=count;maxReq=req}
   if(lack){const last=gaps.at(-1);if(last&&last.b===a&&last.lack===lack)last.b=b;else gaps.push({a,b,lack})}
  });
  const profileTag=hasSplit?(isWeekend?' · Vie–Dom':' · Lun–Jue'):'';
  const detail=(bands.length>1?`${clock(minA)}–${clock(maxB)} · ${bands.length} tramos`:`${clock(minA)}–${clock(maxB)}`)+profileTag;
  return {z,gaps,missing,minimum:Number.isFinite(minCount)?minCount:0,target:maxReq||bands[0].min,detail,covered,required};
 });
 const total=metrics.reduce((n,m)=>n+m.required,0),covered=metrics.reduce((n,m)=>n+m.covered,0);
 const missing=metrics.reduce((n,m)=>n+m.missing,0),complete=metrics.filter(m=>!m.gaps.length).length;
 const number=n=>new Intl.NumberFormat('es',{maximumFractionDigits:1}).format(n);
 const percent=total?Math.round(100*covered/total):100;
 const kpi=(value,label,detail,cls='')=>'<div class="staff-kpi '+cls+'"><span class="staff-kpi-label">'+label+'</span><strong>'+value+'</strong><small>'+detail+'</small></div>';
 const summary='<div class="staff-kpis">'+kpi(percent+' %','Cobertura del día','Sobre la dotación configurada')+kpi(complete+' / '+active.length,'Secciones cubiertas','Durante toda su franja')+kpi(number(missing)+' h','Horas por cubrir','Suma de horas por persona',missing?'needs-staff':'')+'</div>';
 const cards=metrics.map(m=>{
  const {z,gaps}=m,ok=!gaps.length;
  const head='<div class="staff-card-head"><h3>'+esc(z.name)+'</h3><span class="staff-status">'+(ok?'✓ Cubierta':'⚠ Falta personal')+'</span></div><div class="staff-count"><strong>'+m.minimum+'</strong><span>/ '+m.target+' mín.</span></div><p class="staff-window">'+m.detail+'</p>';
  if(ok)return '<article class="staff-card staff-complete" style="--sec:'+esc(sectionColor(s,z.name))+'">'+head+'<p class="staff-ok">Cobertura completa</p></article>';
  const choices=gaps.map(g=>{
   const workers=staffingWorkers(s,z.name,day,g.a,g.b);
   return '<section class="staff-gap"><h4>'+clock(g.a)+'–'+clock(g.b)+' · Faltan '+g.lack+'</h4>'+(workers.length?workers.map(({p,warnings})=>'<div class="staff-worker"><div><strong>'+esc(p.name)+'</strong><small>'+hours(s,p.id)+' h esta semana'+(warnings.length?' · ⚠ '+esc(warnings.join(' · ')):' · Dentro de reglas')+'</small></div><button type="button" class="'+(warnings.length?'warn-btn':'')+'" data-staff-person="'+esc(p.id)+'" data-staff-section="'+esc(z.name)+'" data-staff-day="'+day+'" data-staff-a="'+g.a+'" data-staff-b="'+g.b+'">'+(warnings.length?'Asignar con alerta':'Asignar')+'</button></div>').join(''):'<p class="muted">Nadie libre toda la franja sin mover días libres. Prueba "Completar / Reacomodar".</p>')+'</section>';
  }).join('');
  return '<details class="staff-card staff-short staff-select" data-staff-area="'+esc(z.name)+'" style="--sec:'+esc(sectionColor(s,z.name))+'"><summary>'+head+'<span class="staff-open-label">'+number(m.missing)+' h por cubrir · Ver disponibles ⌄</span></summary><div class="staff-options"><p class="muted">Personal activo libre en toda la franja.</p>'+choices+'</div></details>';
 }).join('');
 return summary+'<div class="staff-sections">'+cards+'</div>';
}

export function dayTimeline(s,day,area='',startIso='2026-12-07'){
 const w=weekMeta(startIso),dateNum=String(w.dates[day].getUTCDate()).padStart(2,'0');
 const visible=area?s.people.filter(p=>p.skills[0]===area):s.people;
 const dayShiftsAll=s.shifts.filter(t=>t.d===day),dayClassesAll=s.classes.filter(c=>c.d===day);
 const timedShifts=dayShiftsAll.filter(t=>!isDayStatus(t));
 const minH=Math.max(0,Math.min(7,...timedShifts.map(t=>Math.floor(t.a)),...dayClassesAll.filter(c=>c.a>0||c.b<24).map(c=>Math.floor(c.a))));
 const maxH=24;
 const totalCols=(maxH-minH)*2;
 const headHours=Array.from({length:maxH-minH},(_,i)=>{const a=minH+i,b=a+1;return `<th colspan="2" class="${i%2?'hr-alt':''}" title="${clock(a)} - ${clock(b)}">${String(a).padStart(2,'0')}:00–<br>${String(b).padStart(2,'0')}:00</th>`}).join('');
 const dayTabs=days.map((d,i)=>`<button type="button" class="day-pill${i===day?' active':''}" data-pick-day="${i}" aria-pressed="${i===day}">${d.slice(0,2)} ${String(w.dates[i].getUTCDate()).padStart(2,'0')}</button>`).join('');
 const body=[];
 for(const areaObj of sections(s)){
  const people=visiblePeopleForSection({...s,people:visible},areaObj.name);
  if(!people.length)continue;
  body.push(`<tr><th class="group sec-badge" style="--sec:${esc(sectionColor(s,areaObj.name))}" colspan="${totalCols+1}">${esc(areaObj.name)}</th></tr>`);
  for(const p of people){
   const pShiftsAll=dayShiftsAll.filter(t=>t.p===p.id);
   const daySt=pShiftsAll.find(t=>isDayStatus(t));
   const fullLeave=(s.time_off||[]).find(x=>x.p===p.id&&x.d===day&&x.a==null);
   if(daySt){
    const k=shiftKind(daySt),meta=statusColors[k]||{cls:'pending-cell'};
    body.push(`<tr><th>${esc(p.name)}</th><td colspan="${totalCols}" class="work ${meta.cls}"><button type="button" class="cell-btn" data-cell="${esc(p.id)}|${day}">${daySt.locked?'🔒 ':''}${esc(shiftLabel(daySt))} · Pulsa para editar</button></td></tr>`);
    continue;
   }
   if(fullLeave&&!pShiftsAll.length){
    body.push(`<tr><th>${esc(p.name)}</th><td colspan="${totalCols}" class="leave-cell"><button type="button" class="cell-btn" data-cell="${esc(p.id)}|${day}">PERMISO aprobado todo el día${fullLeave.reason?' · '+esc(fullLeave.reason):''}</button></td></tr>`);
    continue;
   }
   const shifts=pShiftsAll.filter(t=>!isDayStatus(t)).sort((a,b)=>a.a-b.a);
   const classes=dayClassesAll.filter(c=>c.p===p.id).sort((a,b)=>a.a-b.a);
   const partLeaves=(s.time_off||[]).filter(x=>x.p===p.id&&x.d===day&&x.a!=null).map(x=>({a:Number(x.a),b:Number(x.b),label:'Permiso'}));
   const cells=[];
   let slot=minH;
   while(slot<maxH){
    const sh=shifts.find(t=>t.a<slot+0.5&&t.b>slot);
    if(sh){
     let end=Math.min(maxH,Math.max(slot+0.5,Math.ceil(sh.b*2)/2));
     const next=shifts.find(t=>t!==sh&&t.a>slot);
     if(next)end=Math.min(end,Math.max(slot+0.5,Math.floor(next.a*2)/2));
     const span=Math.round((end-slot)*2);
     const conflict=classes.some(c=>c.a<sh.b&&sh.a<c.b)||(!['vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(sh))&&blocksTimeOff(s,p.id,sh));
     const col=sectionColor(s,sh.sec);
     const k=shiftKind(sh);
     const label=(sh.locked?'🔒 ':'')+shiftLabel(sh)+(sh.sec!==areaObj.name&&k==='shift'?' · '+esc(sh.sec):'')+(conflict?' ⚠ Cruce':'');
     const tdCls=conflict?'work conflict-overlap':k==='otro_local'?'work status-ext':'work sec-cell';
     cells.push(`<td colspan="${span}" class="${tdCls}"${conflict||k==='otro_local'?'':` style="--sec:${esc(col)}"`}><button type="button" class="cell-btn" data-cell="${esc(p.id)}|${day}" title="${esc(p.name)}: ${esc(shiftLabel(sh))} (${esc(sh.sec)})">${label}</button></td>`);
     slot=end;
     continue;
    }
    const lv=partLeaves.find(l=>l.a<slot+0.5&&l.b>slot);
    if(lv){
     let end=Math.min(maxH,Math.max(slot+0.5,Math.ceil(lv.b*2)/2));
     const nextSh=shifts.find(t=>t.a>slot);
     if(nextSh)end=Math.min(end,Math.max(slot+0.5,Math.floor(nextSh.a*2)/2));
     const span=Math.round((end-slot)*2);
     cells.push(`<td colspan="${span}" class="leave-cell" title="Permiso: ${clock(lv.a)} - ${clock(lv.b)}">${span>=2?'Permiso':'P.'}</td>`);
     slot=end;
     continue;
    }
    const cl=classes.find(c=>c.a<slot+0.5&&c.b>slot);
    if(cl){
     let end=Math.min(maxH,Math.max(slot+0.5,Math.ceil(cl.b*2)/2));
     const nextSh=shifts.find(t=>t.a>slot);
     if(nextSh)end=Math.min(end,Math.max(slot+0.5,Math.floor(nextSh.a*2)/2));
     const span=Math.round((end-slot)*2);
     const cName=commitmentLabel(cl);
     cells.push(`<td colspan="${span}" class="day-class kind-${esc(cl.kind||'class')}" title="${esc(cName)}: ${clock(cl.a)} - ${clock(cl.b)}">${span>=3?esc(cName):esc(cName.slice(0,3)+'.')}</td>`);
     slot=end;
     continue;
    }
    const halfCls=(slot%1===0?'hour-start':'half-slot')+(Math.floor(slot-minH)%2?' hr-alt':'');
    cells.push(`<td class="class-off ${halfCls}"><button type="button" class="cell-btn class-empty" data-cell="${esc(p.id)}|${day}|${slot}" title="Asignar desde ${clock(slot)}" aria-label="Asignar turno a ${esc(p.name)} desde ${clock(slot)}"></button></td>`);
    slot+=0.5;
   }
   const dayH=shifts.reduce((n,t)=>n+t.b-t.a,0),totH=hours(s,p.id),ruleMaxH=ruleOf(s,p.contract).maxH;
   const overTag=totH>ruleMaxH?` <span class="over-tag" title="Supera regla semanal (${totH}/${ruleMaxH} h)">+${totH-ruleMaxH}h ⚠</span>`:'';
   body.push(`<tr><th>${esc(p.name)}${dayH?` <small class="muted">${dayH}h</small>`:''}${overTag}</th>${cells.join('')}</tr>`);
  }
 }
 return `<section class="panel"><div class="line"><h2>Horario del ${days[day].toLowerCase()} ${dateNum}</h2><label>Sección <select id="roster-area"><option value="">Todas</option>${sections(s).map(z=>`<option ${z.name===area?'selected':''}>${esc(z.name)}</option>`).join('')}</select></label></div><div class="day-pills" role="group" aria-label="Elegir día">${dayTabs}</div><details class="day-staffing-box"><summary>Cobertura y huecos del ${days[day].toLowerCase()} (pulsa para cubrir con disponibles)</summary>${staffing(s,day)}</details><div class="legend"><span class="pill">Turno</span><span class="pill class-tag">Ocupación fija</span><span class="pill leave-tag">Permiso</span><span class="pill pending-tag">PENDIENTE</span><span class="pill conflict-tag">⚠ Cruce</span></div><div class="scrollgrid daygrid" tabindex="0" role="region" aria-label="Ocupación por hora del ${days[day]}"><table><thead><tr><th>Empleado</th>${headHours}</tr></thead><tbody>${body.join('')||`<tr><td colspan="${totalCols+1}">Sin empleados en esta sección.</td></tr>`}</tbody></table></div></section>`;
}

export function classGrid(blocks){
 const indexed=blocks.map((b,i)=>({...b,i}));
 const fullDays=indexed.filter(b=>Number(b.a)<=0&&Number(b.b)>=24);
 const fullDaySet=new Set(fullDays.map(b=>b.d));
 const timed=indexed.filter(b=>!(Number(b.a)<=0&&Number(b.b)>=24));
 const minH=Math.max(0,Math.min(7,...timed.map(b=>Math.floor(b.a))));
 const maxH=24;
 const shortDays=['Lu','Ma','Mi','Ju','Vi','Sá','Do'];
 const skip=Array(7).fill(0),placed=new Set(),rows=[];

 if(fullDays.length){
  const allTds=[];
  for(let d=0;d<7;d++){
   const fd=fullDays.find(b=>!placed.has(b.i)&&b.d===d);
   if(fd){
    placed.add(fd.i);
    const kind=fd.kind||'unavailable',tag=commitmentLabel(fd);
    allTds.push(`<td class="class-block class-allday kind-${esc(kind)}"><div class="class-item"><span title="${esc(tag)} · Todo el día"><strong>${esc(tag)}</strong></span><button type="button" class="class-del" data-op="remove-class" data-id="${fd.i}" aria-label="Quitar ${esc(tag)} ${days[d]}" title="Quitar">×</button></div></td>`);
   }else{
    allTds.push('<td class="class-off class-allday-off"></td>');
   }
  }
  rows.push(`<tr class="class-allday-row"><th title="Todo el día">Todo día</th>${allTds.join('')}</tr>`);
 }

 for(let h=minH;h<maxH;h+=1){
  const tds=[];
  for(let d=0;d<7;d++){
   if(skip[d]>0){skip[d]--;continue}
   const match=timed.find(b=>!placed.has(b.i)&&b.d===d&&Math.floor(b.a)===h);
   if(match){
    placed.add(match.i);
    let span=Math.max(1,Math.ceil(Math.min(maxH,match.b))-h);
    const next=timed.find(b=>!placed.has(b.i)&&b.d===d&&Math.floor(b.a)>h);
    if(next)span=Math.min(span,Math.max(1,Math.floor(next.a)-h));
    skip[d]=span-1;
    const kind=match.kind||'class',tag=commitmentLabel(match);
    const shortSpan=`${shortClock(match.a)}–${shortClock(match.b)}`;
    tds.push(`<td rowspan="${span}" class="class-block kind-${esc(kind)}"><div class="class-item"><span title="${esc(tag)}: ${clock(match.a)}–${clock(match.b)}"><strong>${esc(tag)}</strong> <small>${shortSpan}</small></span><button type="button" class="class-del" data-op="remove-class" data-id="${match.i}" aria-label="Quitar ${esc(tag)} ${days[d]} ${clock(match.a)}–${clock(match.b)}" title="Quitar">×</button></div></td>`);
   }else{
    const blockedCls=fullDaySet.has(d)?' class-day-blocked':'';
    tds.push(`<td class="class-off${blockedCls}"><button type="button" class="cell-btn class-empty" data-class-slot="${d}|${h}" aria-label="Elegir ${days[d]} ${clock(h)} - ${clock(h+1)}" title="${days[d].slice(0,3)} ${clock(h)}–${clock(h+1)}"></button></td>`);
   }
  }
  rows.push(`<tr><th title="${clock(h)} – ${clock(h+1)}">${String(h).padStart(2,'0')}–${String(h+1).padStart(2,'0')}</th>${tds.join('')}</tr>`);
 }
 const extra=indexed.filter(b=>!placed.has(b.i));
 const extraHtml=extra.length?`<div class="legend">${extra.map(b=>`<span class="pill warm">${days[b.d].slice(0,3)} ${esc(commitmentLabel(b))} ${shortClock(b.a)}–${shortClock(b.b)} <button type="button" class="class-del" data-op="remove-class" data-id="${b.i}" aria-label="Quitar">×</button></span>`).join('')}</div>`:'';
 return `<div class="scrollgrid classgrid" tabindex="0" role="region" aria-label="Ocupaciones fijas semanales"><table><thead><tr><th>Hora</th>${shortDays.map(d=>`<th>${d}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>${extraHtml}`;
}

export function staffingWorkers(s,section,day,a,b){
 const probe={d:day,a,b};
 const leaveOwners=new Set(s.requests.filter(r=>r.state==='accepted'&&s.shifts.some(t=>t.id===r.id&&overlaps(t,probe))).map(r=>r.owner));
 return s.people.filter(p=>isActivePerson(p)&&!blocksTimeOff(s,p.id,probe)&&p.skills.includes(section)&&!leaveOwners.has(p.id)&&!s.shifts.some(t=>t.p===p.id&&(isDayStatus(t)?t.d===day:overlaps(t,probe)))&&!s.classes.some(c=>c.p===p.id&&blocksCommitment(c,probe,0))).map(p=>{
  const rule=ruleOf(s,p.contract),warnings=[],cur=hours(s,p.id),total=cur+b-a;
  if(s.shifts.some(t=>t.p===p.id&&t.d===day))warnings.push('Ya tiene turno hoy');
  if(total>rule.maxH)warnings.push('+'+(total-rule.maxH)+' h sobre el máximo');
  if(!rule.lengths.includes(b-a))warnings.push('Duración fuera de regla');
  if(new Set([...s.shifts.filter(t=>t.p===p.id),probe].map(t=>t.d)).size>rule.maxD)warnings.push('Supera días máximos');
  return {p,warnings,secondary:p.skills[0]===section?0:1,belowMin:cur<rule.minH?0:1,ratio:cur/(rule.maxH||40),cur};
 }).sort((a,b)=>a.warnings.length-b.warnings.length||a.secondary-b.secondary||a.belowMin-b.belowMin||a.ratio-b.ratio||a.cur-b.cur||a.p.name.localeCompare(b.p.name,'es'));
}
