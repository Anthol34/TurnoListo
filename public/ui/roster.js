import {days,clock,hours,overlaps,sectionSlots} from '../domain/week.js';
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
export function gridRows(s){
 const rows=[];
 for(const area of sections(s)){
 const people=s.people.filter(p=>p.skills[0]===area.name);
 if(!people.length)continue;
 rows.push({area:area.name,color:sectionColor(s,area.name)});
 for(const p of people){
 const dayLists=days.map((_,d)=>s.shifts.filter(t=>t.d===d&&t.p===p.id).sort((x,y)=>x.a-y.a));
 const cells=dayLists.map(list=>list.map(t=>clock(t.a)+'–'+clock(t.b)+(t.sec!==area.name?' · '+t.sec:'')));
 const secColors=dayLists.map(list=>list[0]?sectionColor(s,list[0].sec):'');
 const conflicts=dayLists.map(list=>list.some(t=>s.classes.some(c=>c.p===p.id&&overlaps(c,t))));
 const totalH=hours(s,p.id),r=ruleOf(s,p.contract),overH=totalH>r.maxH?totalH-r.maxH:0;
 rows.push({id:p.id,name:p.name,cells,secColors,conflicts,totalH,maxH:r.maxH,overH});
 }}
 return rows;
}
export function roster(s,area='',editable=false,startIso='2026-12-07'){
 const w=weekMeta(startIso);
 const visible=area?{...s,people:s.people.filter(p=>p.skills[0]===area)}:s;
 const rows=gridRows(visible),head=days.map((d,i)=>d.slice(0,3)+' '+String(w.dates[i].getUTCDate()).padStart(2,'0'));
 const copyBtn=editable&&!s.shifts.length?'<button type="button" class="soft" data-op="copy-prev-week">Copiar semana anterior</button>':'';
 const legend='<div class="legend">'+sections(s).map(z=>`<span class="pill sec-badge" style="--sec:${esc(sectionColor(s,z.name))}">${esc(z.name)}</span>`).join('')+'<span class="pill conflict-tag">⚠ Cruce clase/turno</span></div>';
 return '<section class="panel"><div class="line"><h2>Nómina semanal</h2><div class="actions">'+copyBtn+(editable?'<button type="button" class="soft" data-op="draft" aria-haspopup="dialog" aria-controls="plan-modal">Rellenar semana automáticamente</button>':'')+'<button data-op="png">PNG de la semana</button><button type="button" class="soft" data-op="whatsapp-schedule" aria-label="Compartir imagen del horario semanal por WhatsApp">WhatsApp</button></div></div><div class="roster-tools"><span>'+w.label+' · '+visible.people.length+' empleados'+(editable?' · Pulsa un cuadro para asignar o editar':'')+'</span><label>Sección <select id="roster-area"><option value="">Todas</option>'+sections(s).map(z=>'<option '+(z.name===area?'selected':'')+'>'+esc(z.name)+'</option>').join('')+'</select></label></div>'+legend+'<div class="scrollgrid" tabindex="0" role="region" aria-label="Nómina semanal"><table><thead><tr><th>Empleado</th>'+head.map(d=>'<th>'+d+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>r.area?'<tr><th class="group sec-badge" style="--sec:'+esc(r.color)+'" colspan="8">'+esc(r.area)+'</th></tr>':'<tr><th>'+esc(r.name)+(r.overH?' <span class="over-tag" title="Supera regla ('+r.totalH+'/'+r.maxH+' h)">+'+r.overH+'h ⚠</span>':'')+'</th>'+r.cells.map((c,d)=>{const bad=r.conflicts[d],content=(c.map(esc).join('<br>')||'—')+(bad?'<span class="conflict-label">⚠ Cruce clase</span>':'');const col=r.secColors[d];const tdCls=c.length?(bad?'work conflict-overlap':'work sec-cell'):'off';return '<td class="'+tdCls+'"'+(col&&!bad?' style="--sec:'+esc(col)+'"':'')+'>'+(editable?'<button type="button" class="cell-btn" data-cell="'+esc(r.id)+'|'+d+'" aria-label="Asignar o editar turno de '+esc(r.name)+' el '+days[d]+'">'+content+'</button>':content)+'</td>'}).join('')+'</tr>').join('')+(rows.length?'':'<tr><td colspan="8">Sin empleados en esta sección.</td></tr>')+'</tbody></table></div></section>';
}
export async function weeklyPngFile(s,startIso='2026-12-07'){
 const w=weekMeta(startIso),rows=gridRows(s),cell=188,left=240,width=left+7*cell;
 const height=r=>r.area?34:Math.max(42,12+20*Math.max(...r.cells.map(c=>c.length)));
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
    const x=left+i*cell,col=r.secColors[i];
    box(x,y,cell,h,list.length?tintHex(col,0.16):'#dce5ec',list.length?'':'—');
    if(list.length){c.fillStyle=col;c.fillRect(x,y,6,h-1)}
    list.forEach((v,j)=>{c.fillStyle='#10231e';c.font='16px system-ui';c.fillText(v,x+12,y+h/2+(j-(list.length-1)/2)*20,cell-18)});
   });
  }
  y+=h;
 }
 box(0,y,width,36,'#edf1e7','—  Sin turno asignado');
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
export function dayTimeline(s,day,area='',startIso='2026-12-07'){
 const w=weekMeta(startIso),dateNum=String(w.dates[day].getUTCDate()).padStart(2,'0');
 const visible=area?s.people.filter(p=>p.skills[0]===area):s.people;
 const dayShiftsAll=s.shifts.filter(t=>t.d===day),dayClassesAll=s.classes.filter(c=>c.d===day);
 const minH=Math.max(0,Math.min(7,...dayShiftsAll.map(t=>Math.floor(t.a)),...dayClassesAll.map(c=>Math.floor(c.a))));
 const maxH=24;
 const totalCols=(maxH-minH)*2;
 const headHours=Array.from({length:maxH-minH},(_,i)=>{const a=minH+i,b=a+1;return `<th colspan="2" class="${i%2?'hr-alt':''}" title="${clock(a)} - ${clock(b)}">${String(a).padStart(2,'0')}:00–<br>${String(b).padStart(2,'0')}:00</th>`}).join('');
 const dayTabs=days.map((d,i)=>`<button type="button" class="day-pill${i===day?' active':''}" data-pick-day="${i}" aria-pressed="${i===day}">${d.slice(0,2)} ${String(w.dates[i].getUTCDate()).padStart(2,'0')}</button>`).join('');
 const body=[];
 for(const areaObj of sections(s)){
  const people=visible.filter(p=>p.skills[0]===areaObj.name);
  if(!people.length)continue;
  body.push(`<tr><th class="group sec-badge" style="--sec:${esc(sectionColor(s,areaObj.name))}" colspan="${totalCols+1}">${esc(areaObj.name)}</th></tr>`);
  for(const p of people){
   const shifts=dayShiftsAll.filter(t=>t.p===p.id).sort((a,b)=>a.a-b.a);
   const classes=dayClassesAll.filter(c=>c.p===p.id).sort((a,b)=>a.a-b.a);
   const cells=[];
   let slot=minH;
   while(slot<maxH){
    const sh=shifts.find(t=>t.a<slot+0.5&&t.b>slot);
    if(sh){
     let end=Math.min(maxH,Math.max(slot+0.5,Math.ceil(sh.b*2)/2));
     const next=shifts.find(t=>t!==sh&&t.a>slot);
     if(next)end=Math.min(end,Math.max(slot+0.5,Math.floor(next.a*2)/2));
     const span=Math.round((end-slot)*2);
     const conflict=classes.some(c=>c.a<sh.b&&sh.a<c.b);
     const col=sectionColor(s,sh.sec);
     const label=clock(sh.a)+' - '+clock(sh.b)+(sh.sec!==areaObj.name?' · '+esc(sh.sec):'')+(conflict?' ⚠ Clase':'');
     const tdCls=conflict?'work conflict-overlap':'work sec-cell';
     cells.push(`<td colspan="${span}" class="${tdCls}"${conflict?'':` style="--sec:${esc(col)}"`}><button type="button" class="cell-btn" data-cell="${esc(p.id)}|${day}" title="${esc(p.name)}: ${clock(sh.a)} - ${clock(sh.b)} (${esc(sh.sec)})${conflict?' · ⚠ Solapado con clase':''}">${label}</button></td>`);
     slot=end;
     continue;
    }
    const cl=classes.find(c=>c.a<slot+0.5&&c.b>slot);
    if(cl){
     let end=Math.min(maxH,Math.max(slot+0.5,Math.ceil(cl.b*2)/2));
     const nextSh=shifts.find(t=>t.a>slot);
     if(nextSh)end=Math.min(end,Math.max(slot+0.5,Math.floor(nextSh.a*2)/2));
     const span=Math.round((end-slot)*2);
     cells.push(`<td colspan="${span}" class="day-class" title="Clase: ${clock(cl.a)} - ${clock(cl.b)}">${span>=2?'Clase':'Cl.'}</td>`);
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
 return `<section class="panel"><div class="line"><h2>Horario del ${days[day].toLowerCase()} ${dateNum}</h2><label>Sección <select id="roster-area"><option value="">Todas</option>${sections(s).map(z=>`<option ${z.name===area?'selected':''}>${esc(z.name)}</option>`).join('')}</select></label></div><div class="day-pills" role="group" aria-label="Elegir día">${dayTabs}</div><div class="legend"><span class="pill">Turno (color de sección)</span><span class="pill class-tag">Clase</span><span class="pill conflict-tag">⚠ Cruce turno/clase</span><span class="pill off-tag">Libre (pulsa para asignar)</span></div><div class="scrollgrid daygrid" tabindex="0" role="region" aria-label="Ocupación por hora del ${days[day]}"><table><thead><tr><th>Empleado</th>${headHours}</tr></thead><tbody>${body.join('')||`<tr><td colspan="${totalCols+1}">Sin empleados en esta sección.</td></tr>`}</tbody></table></div></section>`;
}
export function classGrid(blocks){
 const indexed=blocks.map((b,i)=>({...b,i}));
 const minH=Math.max(0,Math.min(7,...indexed.map(b=>Math.floor(b.a))));
 const maxH=24;
 const shortDays=['Lu','Ma','Mi','Ju','Vi','Sá','Do'];
 const skip=Array(7).fill(0),placed=new Set(),rows=[];
 for(let h=minH;h<maxH;h+=1){
  const tds=[];
  for(let d=0;d<7;d++){
   if(skip[d]>0){skip[d]--;continue}
   const match=indexed.find(b=>!placed.has(b.i)&&b.d===d&&Math.floor(b.a)===h);
   if(match){
    placed.add(match.i);
    let span=Math.max(1,Math.ceil(Math.min(maxH,match.b))-h);
    const next=indexed.find(b=>!placed.has(b.i)&&b.d===d&&Math.floor(b.a)>h);
    if(next)span=Math.min(span,Math.max(1,Math.floor(next.a)-h));
    skip[d]=span-1;
    const alt=match.i%2?' class-alt':'';
    tds.push(`<td rowspan="${span}" class="class-block${alt}"><div class="class-item"><span>${clock(match.a)} - ${clock(match.b)}</span><button type="button" class="class-del" data-op="remove-class" data-id="${match.i}" aria-label="Quitar clase ${days[d]} ${clock(match.a)}–${clock(match.b)}" title="Quitar">×</button></div></td>`);
   }else{
    tds.push(`<td class="class-off"><button type="button" class="cell-btn class-empty" data-class-slot="${d}|${h}" aria-label="Elegir ${days[d]} ${clock(h)} - ${clock(h+1)}"></button></td>`);
   }
  }
  rows.push(`<tr><th>${clock(h)} - ${clock(h+1)}</th>${tds.join('')}</tr>`);
 }
 const extra=indexed.filter(b=>!placed.has(b.i));
 const extraHtml=extra.length?`<div class="legend">${extra.map(b=>`<span class="pill warm">${days[b.d].slice(0,3)} ${clock(b.a)} - ${clock(b.b)} <button type="button" class="class-del" data-op="remove-class" data-id="${b.i}" aria-label="Quitar">×</button></span>`).join('')}</div>`:'';
 return `<div class="scrollgrid classgrid" tabindex="0" role="region" aria-label="Horario universitario semanal"><table><thead><tr><th></th>${shortDays.map(d=>`<th>${d}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>${extraHtml}`;
}
export function staffing(s,day){
 const active=sections(s).filter(z=>z.days.includes(day));
 if(!active.length)return '<p class="muted">Sin dotación configurada para este día.</p>';
 const metrics=active.map(z=>{
  const bands=sectionSlots(z);
  const minA=Math.min(...bands.map(x=>x.a)),maxB=Math.max(...bands.map(x=>x.b));
  const shifts=s.shifts.filter(t=>t.sec===z.name&&t.d===day&&t.a<maxB&&t.b>minA);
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
  const detail=bands.length>1?`${clock(minA)}–${clock(maxB)} · ${bands.length} tramos`:`${clock(minA)}–${clock(maxB)}${z.relay?' · Relevo':''}`;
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
  const head='<div class="staff-card-head"><h3>'+esc(z.name)+'</h3><span class="staff-status">'+(ok?'✓ Cubierta':'⚠ Falta personal')+'</span></div><div class="staff-count"><strong>'+m.minimum+'</strong><span>/ '+m.target+' personas mínimas</span></div><p class="staff-window">'+m.detail+'</p>';
  if(ok)return '<article class="staff-card staff-complete" style="--sec:'+esc(sectionColor(s,z.name))+'">'+head+'<p class="staff-ok">Cobertura completa</p></article>';
  const choices=gaps.map(g=>{
   const workers=staffingWorkers(s,z.name,day,g.a,g.b);
   return '<section class="staff-gap"><h4>'+clock(g.a)+'–'+clock(g.b)+' · Faltan '+g.lack+'</h4>'+ (workers.length?workers.map(({p,warnings})=>'<div class="staff-worker"><div><strong>'+esc(p.name)+'</strong><small>'+hours(s,p.id)+' h esta semana'+(warnings.length?' · ⚠ '+esc(warnings.join(' · ')):' · Dentro de las reglas')+'</small></div><button type="button" class="'+(warnings.length?'warn-btn':'')+'" data-staff-person="'+esc(p.id)+'" data-staff-section="'+esc(z.name)+'" data-staff-day="'+day+'" data-staff-a="'+g.a+'" data-staff-b="'+g.b+'">'+(warnings.length?'Asignar con alerta':'Asignar')+'</button></div>').join(''):'<p class="muted">Nadie puede cubrir toda esta franja con la sección y disponibilidad actuales.</p>')+'</section>';
  }).join('');
  return '<details class="staff-card staff-short staff-select" data-staff-area="'+esc(z.name)+'" style="--sec:'+esc(sectionColor(s,z.name))+'"><summary>'+head+'<span class="staff-open-label">'+number(m.missing)+' h por cubrir · Ver disponibles ⌄</span></summary><div class="staff-options"><p class="muted">Personal capacitado y libre durante toda la franja. Asignación directa del encargado.</p>'+choices+'</div></details>';
 }).join('');
 return summary+'<div class="staff-sections">'+cards+'</div>';
}

// Keep manual assignments available with the same contract warnings as the shift editor.
export function staffingWorkers(s,section,day,a,b){
 const probe={d:day,a,b};
 const leaveOwners=new Set(s.requests.filter(r=>r.state==='accepted'&&s.shifts.some(t=>t.id===r.id&&overlaps(t,probe))).map(r=>r.owner));
 return s.people.filter(p=>!(s.time_off||[]).some(x=>x.p===p.id&&x.d===day)&&p.skills.includes(section)&&!leaveOwners.has(p.id)&&![...s.shifts,...s.classes].some(t=>t.p===p.id&&overlaps(t,probe))).map(p=>{
  const rule=ruleOf(s,p.contract),warnings=[],cur=hours(s,p.id),total=cur+b-a;
  if(s.shifts.some(t=>t.p===p.id&&t.d===day))warnings.push('Ya tiene turno hoy');
  if(total>rule.maxH)warnings.push('+'+(total-rule.maxH)+' h sobre el máximo');
  if(!rule.lengths.includes(b-a))warnings.push('Duración fuera de regla');
  if(new Set([...s.shifts.filter(t=>t.p===p.id),probe].map(t=>t.d)).size>rule.maxD)warnings.push('Supera días máximos');
  return {p,warnings,secondary:p.skills[0]===section?0:1,belowMin:cur<rule.minH?0:1,ratio:cur/(rule.maxH||40),cur};
 }).sort((a,b)=>a.warnings.length-b.warnings.length||a.secondary-b.secondary||a.belowMin-b.belowMin||a.ratio-b.ratio||a.cur-b.cur||a.p.name.localeCompare(b.p.name,'es'));
}