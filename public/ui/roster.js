import {days,clock} from '../domain/week.js';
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
 rows.push({id:p.id,name:p.name,cells,secColors});
 }}
 return rows;
}
export function roster(s,area='',editable=false,startIso='2026-12-07'){
 const w=weekMeta(startIso);
 const visible=area?{...s,people:s.people.filter(p=>p.skills[0]===area)}:s;
 const rows=gridRows(visible),head=days.map((d,i)=>d.slice(0,3)+' '+String(w.dates[i].getUTCDate()).padStart(2,'0'));
 const copyBtn=editable&&!s.shifts.length?'<button type="button" class="soft" data-op="copy-prev-week">Copiar semana anterior</button>':'';
 const legend='<div class="legend">'+sections(s).map(z=>`<span class="pill sec-badge" style="--sec:${esc(sectionColor(s,z.name))}">${esc(z.name)}</span>`).join('')+'</div>';
 return '<section class="panel"><div class="line"><h2>Nómina semanal</h2><div class="actions">'+copyBtn+'<button data-op="png">PNG de la semana</button></div></div><div class="roster-tools"><span>'+w.label+' · '+visible.people.length+' empleados'+(editable?' · Pulsa un cuadro para asignar o editar':'')+'</span><label>Sección <select id="roster-area"><option value="">Todas</option>'+sections(s).map(z=>'<option '+(z.name===area?'selected':'')+'>'+esc(z.name)+'</option>').join('')+'</select></label></div>'+legend+'<div class="scrollgrid" tabindex="0" role="region" aria-label="Nómina semanal"><table><thead><tr><th>Empleado</th>'+head.map(d=>'<th>'+d+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>r.area?'<tr><th class="group sec-badge" style="--sec:'+esc(r.color)+'" colspan="8">'+esc(r.area)+'</th></tr>':'<tr><th>'+esc(r.name)+'</th>'+r.cells.map((c,d)=>{const content=c.map(esc).join('<br>')||'—';const col=r.secColors[d];return '<td class="'+(c.length?'work sec-cell':'off')+'"'+(col?' style="--sec:'+esc(col)+'"':'')+'>'+(editable?'<button type="button" class="cell-btn" data-cell="'+esc(r.id)+'|'+d+'" aria-label="Asignar o editar turno de '+esc(r.name)+' el '+days[d]+'">'+content+'</button>':content)+'</td>'}).join('')+'</tr>').join('')+(rows.length?'':'<tr><td colspan="8">Sin empleados en esta sección.</td></tr>')+'</tbody></table></div></section>';
}
export async function exportPng(s,startIso='2026-12-07'){
 const w=weekMeta(startIso),rows=gridRows(s),cell=188,left=240,width=left+7*cell;
 const height=r=>r.area?34:Math.max(42,12+20*Math.max(...r.cells.map(c=>c.length)));
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=106+rows.reduce((n,r)=>n+height(r),0)+36;
 const c=canvas.getContext('2d');c.textBaseline='middle';
 function box(x,y,w,h,bg,txt,color='#10231e',bold=false){c.fillStyle=bg;c.fillRect(x,y,w-1,h-1);c.fillStyle=color;c.font=(bold?'bold ':'')+'16px system-ui';c.fillText(txt,x+8,y+h/2,w-16)}
 c.fillStyle='#94a8a0';c.fillRect(0,0,width,canvas.height);box(0,0,width,64,'#124942','TurnoListo   /   Semana del '+w.label,'#fff',true);
 box(0,64,left,42,'#d2dee3','NÓMINA');days.forEach((d,i)=>box(left+i*cell,64,cell,42,'#d2dee3',d+' '+w.dates[i].getUTCDate(),'#10231e',true));
 let y=106;for(const r of rows){const h=height(r);if(r.area)box(0,y,width,h,r.color,r.area.toUpperCase(),contrastInk(r.color),true);else{box(0,y,left,h,'#f3f5ed',r.name,'#10231e',true);r.cells.forEach((list,i)=>{const x=left+i*cell,col=r.secColors[i];box(x,y,cell,h,list.length?tintHex(col,0.16):'#dce5ec',list.length?'':'—');if(list.length){c.fillStyle=col;c.fillRect(x,y,6,h-1)}list.forEach((v,j)=>{c.fillStyle='#10231e';c.fillText(v,x+12,y+h/2+(j-(list.length-1)/2)*20,cell-18)})})}y+=h}
 box(0,y,width,36,'#edf1e7','—  Sin turno asignado');const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('No se pudo generar el PNG.');const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='TurnoListo-'+w.startIso+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
}
export function staffing(s,day){
 return sections(s).filter(z=>z.days.includes(day)).map(z=>{
 const shifts=s.shifts.filter(t=>t.sec===z.name&&t.d===day&&t.a<z.b&&t.b>z.a);
 const cuts=[...new Set([z.a,z.b,...shifts.flatMap(t=>[Math.max(t.a,z.a),Math.min(t.b,z.b)])])].sort((a,b)=>a-b);
 const gaps=[];cuts.slice(0,-1).forEach((v,i)=>{const lack=z.min-new Set(shifts.filter(t=>t.a<=v&&t.b>v).map(t=>t.p)).size;if(lack>0)gaps.push(clock(v)+'–'+clock(cuts[i+1])+': faltan '+lack)});
 return '<div class="row"><span class="pill sec-badge" style="--sec:'+esc(sectionColor(s,z.name))+'">'+esc(z.name)+'</span> · mínimo '+z.min+' de '+clock(z.a)+' a '+clock(z.b)+'<br>'+ (gaps.join(' · ')||'Cobertura completa')+'</div>'
 }).join('')||'Sin dotación configurada para este día.';
}
