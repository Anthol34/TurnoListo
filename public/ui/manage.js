import {sections,esc,sectionColor,palette} from './roster.js';
import {days,clock,sectionSlots,sectionTemplates} from '../domain/week.js';

function halfHourOpts(from,to,sel){
 const out=[];
 for(let h=from;h<=to;h+=0.5)out.push(`<option value="${h}" ${Number(sel)===h?'selected':''}>${clock(h)}</option>`);
 return out.join('');
}

export function slotRow(slot={a:12,b:16,min:1},canDelete=false,group='weekday'){
 return `<div class="slot-row" data-slot-item="${group}"><label>Desde<select name="slot_a">${halfHourOpts(6,23.5,slot.a)}</select></label><label>Hasta<select name="slot_b">${halfHourOpts(6.5,24,slot.b)}</select></label><label>Mín.<input type="number" name="slot_min" value="${slot.min}" min="1" max="50" required></label><button type="button" class="soft slot-del" data-op="del-section-slot" title="Quitar tramo" aria-label="Quitar tramo" ${canDelete?'':'disabled'}>×</button></div>`;
}

export function templateRow(tp={name:'Apertura',a:7,b:15}){
 return `<div class="slot-row template-row"><label>Nombre<input name="tpl_name" maxlength="28" value="${esc(tp.name||'')}" placeholder="Ej. Apertura" required></label><label>Entrada<select name="tpl_a">${halfHourOpts(6,23.5,tp.a)}</select></label><label>Salida<select name="tpl_b">${halfHourOpts(6.5,24,tp.b)}</select></label><button type="button" class="soft slot-del" data-op="del-section-template" title="Quitar plantilla" aria-label="Quitar plantilla">×</button></div>`;
}

function summarizeSection(z){
 const wd=sectionSlots(z,0);
 const hasWk=Array.isArray(z.weekendSlots)&&z.weekendSlots.length>0;
 const wk=hasWk?sectionSlots(z,5):[];
 const wdTxt=`${hasWk?'L–J':'Horario'}: ${clock(wd[0].a)}–${clock(wd.at(-1).b)} · mín ${Math.max(...wd.map(x=>x.min))}`;
 const wkTxt=hasWk?`V–D: ${clock(wk[0].a)}–${clock(wk.at(-1).b)} · mín ${Math.max(...wk.map(x=>x.min))}`:'';
 return {wdTxt,wkTxt,tplCount:sectionTemplates(z).length,dayCount:(z.days||[]).length};
}

export function sectionForm(s,selectedArg=''){
 const all=sections(s);
 const selected=selectedArg==='__new__'?'':(all.some(t=>t.name===selectedArg)?selectedArg:(all[0]?.name||''));
 const z=all.find(t=>t.name===selected)||{name:'',a:12,b:16,min:1,days:[0,1,2,3,4,5,6],relay:false,weekendSlots:[],templates:[]};
 const weekdaySlots=sectionSlots(z,0);
 const hasWeekend=Array.isArray(z.weekendSlots)&&z.weekendSlots.length>0;
 const weekendSlots=hasWeekend?sectionSlots(z,5):weekdaySlots;
 const templates=sectionTemplates(z);
 const curColor=selected?sectionColor(s,selected):palette[all.length%palette.length];
 const swatches=palette.map(c=>`<button type="button" class="swatch sec-badge" data-swatch="${c}" style="--sec:${c}" aria-label="Elegir color ${c}" aria-pressed="${c===curColor}"></button>`).join('');
 const meta=summarizeSection(z);

 const sidebarCards=all.map(t=>{
  const col=sectionColor(s,t.name),active=t.name===selected,info=summarizeSection(t);
  return `<button type="button" class="cfg-sec-item" data-pick-section="${esc(t.name)}" style="--sec:${esc(col)}" aria-current="${active?'true':'false'}">`+
   `<span class="cfg-sec-top"><strong>${esc(t.name)}</strong><span class="pill ${t.relay?'':'soft-pill'}">${t.relay?'Relevo':'Equipo'}</span></span>`+
   `<span class="cfg-sec-meta">${esc(info.wdTxt)}${info.wkTxt?'<br>'+esc(info.wkTxt):''}</span>`+
   `<span class="cfg-sec-foot">${info.dayCount} día${info.dayCount===1?'':'s'}${info.tplCount?` · ${info.tplCount} plantilla${info.tplCount===1?'':'s'}`:''}</span>`+
  `</button>`;
 }).join('');

 return `<div class="cfg-workbench">`+
  `<aside class="panel cfg-sidebar" aria-label="Lista de secciones">`+
   `<div class="line cfg-side-head"><h2>Secciones (${all.length})</h2><button type="button" class="soft" data-pick-section="__new__" aria-pressed="${!selected}">+ Nueva</button></div>`+
   `<div class="cfg-sec-list">${sidebarCards||'<p class="muted">Sin secciones todavía.</p>'}</div>`+
  `</aside>`+
  `<section class="panel cfg-editor">`+
   `<div class="cfg-editor-head">`+
    `<div><div class="cfg-editor-title-row"><span class="pill sec-badge" style="--sec:${esc(curColor)}">${selected?esc(selected):'Nueva'}</span><h2 id="cfg-editor-title">${selected?'Editar sección':'Crear nueva sección'}</h2></div>`+
    `<p class="muted">${selected?esc(meta.wdTxt+(meta.wkTxt?' · '+meta.wkTxt:'')):'Define horario, color, días activos y plantillas de turno.'}</p></div>`+
    `<button type="submit" form="section">Guardar sección</button>`+
   `</div>`+
   `<form id="section" class="cfg-form" aria-labelledby="cfg-editor-title">`+
    `<div class="cfg-card">`+
     `<div class="cfg-identity-grid">`+
      `<label>Nombre de sección<input name="name" maxlength="32" value="${esc(z.name)}" ${selected?'readonly':''} placeholder="Ej. Cocina, Caja" required></label>`+
      `<label>Modo de operación<select name="relay"><option value="0">Equipo simultáneo (ej. Caja, Barra)</option><option value="1" ${z.relay?'selected':''}>Relevo continuo (ej. Cocina, Heladería, Apoyo)</option></select></label>`+
     `</div>`+
     `<div class="cfg-color-row"><label class="cfg-color-picker">Color<input type="color" name="color" value="${esc(curColor)}"></label><div class="swatches" role="group" aria-label="Colores sugeridos">${swatches}</div></div>`+
     `<fieldset class="cfg-days-field"><legend>Días activos de la sección</legend><div class="cfg-days-row">${days.map((d,i)=>`<label class="day-check" title="${d}"><input type="checkbox" name="days" value="${i}" ${z.days.includes(i)?'checked':''}><span>${d.slice(0,3)}</span></label>`).join('')}</div></fieldset>`+
    `</div>`+
    `<div class="cfg-card">`+
     `<div class="line cfg-card-head"><div><h3>Cobertura y personal mínimo</h3><p class="muted">Define cuántas personas se necesitan por franja horaria.</p></div>`+
     `<label class="checkbox-inline"><input type="checkbox" name="split_weekend" id="split-weekend-toggle" ${hasWeekend?'checked':''}> Diferenciar Vie–Dom</label></div>`+
     `<div class="cfg-slots-split" id="cfg-slots-split" data-split="${hasWeekend?'true':'false'}">`+
      `<fieldset class="slot-list" data-slot-group="weekday"><legend id="weekday-slots-legend">${hasWeekend?'Entre semana (Lun–Jue)':'Horario y mínimo diario'}</legend>${weekdaySlots.map(sl=>slotRow(sl,weekdaySlots.length>1,'weekday')).join('')}<div class="actions"><button type="button" class="soft" data-op="add-section-slot" data-group="weekday">+ Añadir tramo</button></div></fieldset>`+
      `<fieldset class="slot-list" data-slot-group="weekend" ${hasWeekend?'':'hidden'}><legend>Fin de semana (Vie–Dom)</legend>${weekendSlots.map(sl=>slotRow(sl,weekendSlots.length>1,'weekend')).join('')}<div class="actions"><button type="button" class="soft" data-op="add-section-slot" data-group="weekend">+ Añadir tramo fin de semana</button></div></fieldset>`+
     `</div>`+
    `</div>`+
    `<fieldset class="slot-list template-list cfg-card"><legend>Plantillas de turno rápido</legend><p class="muted">Sugiere turnos fijos (como Apertura 07–15 o Cierre 15–23) para elegir con 1 clic en Nómina.</p><div id="template-rows">${templates.map(templateRow).join('')}</div><div class="actions"><button type="button" class="soft" data-op="add-section-template">+ Añadir plantilla</button><button type="button" class="soft" data-op="preset-kfc-templates">Cargar turnos Cocina (07–15 / 10–18 / 15–23 / 19–23)</button></div></fieldset>`+
    `<div class="actions cfg-editor-foot"><button type="submit">Guardar sección</button></div>`+
   `</form>`+
  `</section>`+
 `</div>`;
}

export const contractOrder=['FT','75','PT'];
export const contractLabels={FT:'Jornada 100%','75':'Jornada 75%',PT:'Jornada 50%'};

export function employeeForm(s,id='',showPicker=true){
 const p=s.people.find(x=>x.id===id)||{name:'',contract:'PT',skills:[],active:true},all=sections(s);
 const isActive=p.active!==false;
 return '<div class="panel"><h2>'+(showPicker?'Administrar empleados':'Datos laborales')+'</h2>'+
  (showPicker?'<label>Empleado<select id="employee-picker"><option value="">Añadir empleado</option>'+s.people.map(t=>'<option value="'+esc(t.id)+'" '+(id===t.id?'selected':'')+'>'+esc(t.name)+(t.active===false?' (Archivado)':'')+'</option>').join('')+'</select></label>':'')+
  '<form id="employee"><div class="filters"><label>Nombre<input name="name" required maxlength="50" value="'+esc(p.name)+'"></label><label>Jornada<select name="contract">'+contractOrder.map(k=>'<option value="'+k+'" '+(p.contract===k?'selected':'')+'>'+contractLabels[k]+'</option>').join('')+'</select></label><label>Sección principal<select name="home">'+all.map(t=>'<option '+(p.skills[0]===t.name?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label></div>'+
  '<fieldset><legend>También puede cubrir</legend>'+all.map(t=>'<label><input type="checkbox" name="extra" value="'+esc(t.name)+'" '+(p.skills.slice(1).includes(t.name)?'checked':'')+'>'+esc(t.name)+'</label>').join('')+'</fieldset>'+
  (id?`<label class="checkbox-inline archive-toggle"><input type="checkbox" name="active" ${isActive?'checked':''}> Empleado activo en nómina actual (desmarca para archivar ex-compañeros sin perder su historial)</label>`:'')+
  '<div class="actions"><button>Guardar empleado</button></div></form></div>';
}
