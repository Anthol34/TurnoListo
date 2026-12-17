import {sections,esc,sectionColor,palette} from './roster.js';
import {days,clock,sectionSlots,sectionTemplates} from '../domain/week.js';

function halfHourOpts(from,to,sel){
 const out=[];
 for(let h=from;h<=to;h+=0.5)out.push(`<option value="${h}" ${Number(sel)===h?'selected':''}>${clock(h)}</option>`);
 return out.join('');
}

export function slotRow(slot={a:12,b:16,min:1},canDelete=false,group='weekday'){
 return `<div class="slot-row" data-slot-item="${group}"><label>Desde<select name="slot_a">${halfHourOpts(6,23.5,slot.a)}</select></label><label>Hasta<select name="slot_b">${halfHourOpts(6.5,24,slot.b)}</select></label><label>Mínimo<input type="number" name="slot_min" value="${slot.min}" min="1" max="50" required></label><button type="button" class="soft slot-del" data-op="del-section-slot" aria-label="Quitar tramo" ${canDelete?'':'disabled'}>×</button></div>`;
}

export function templateRow(tp={name:'Apertura',a:7,b:15}){
 return `<div class="slot-row template-row"><label>Nombre<input name="tpl_name" maxlength="28" value="${esc(tp.name||'')}" placeholder="Ej. Apertura" required></label><label>Entrada<select name="tpl_a">${halfHourOpts(6,23.5,tp.a)}</select></label><label>Salida<select name="tpl_b">${halfHourOpts(6.5,24,tp.b)}</select></label><button type="button" class="soft slot-del" data-op="del-section-template" aria-label="Quitar plantilla">×</button></div>`;
}

export function sectionForm(s,selected=''){
 const all=sections(s),z=all.find(t=>t.name===selected)||{name:'',a:12,b:16,min:1,days:[0,1,2,3,4,5,6],relay:false,weekendSlots:[],templates:[]};
 const weekdaySlots=sectionSlots(z,0);
 const hasWeekend=Array.isArray(z.weekendSlots)&&z.weekendSlots.length>0;
 const weekendSlots=hasWeekend?sectionSlots(z,5):weekdaySlots;
 const templates=sectionTemplates(z);
 const curColor=selected?sectionColor(s,selected):palette[all.length%palette.length];
 const swatches=palette.map(c=>`<button type="button" class="swatch sec-badge" data-swatch="${c}" style="--sec:${c}" aria-label="Elegir color ${c}" aria-pressed="${c===curColor}"></button>`).join('');
 const simpleSummary=`Lun–Jue: ${clock(weekdaySlots[0].a)}–${clock(weekdaySlots.at(-1).b)} (mín. ${Math.max(...weekdaySlots.map(x=>x.min))})`+(hasWeekend?` · Vie–Dom: ${clock(weekendSlots[0].a)}–${clock(weekendSlots.at(-1).b)} (mín. ${Math.max(...weekendSlots.map(x=>x.min))})`:'');

 return '<div class="panel"><div class="line"><div><h2>Dotación rápida por sección</h2><p class="muted">Aprende automáticamente desde una semana ya armada o usa los valores típicos del local sin configurar tramos uno a uno.</p></div><div class="actions"><button type="button" data-op="learn-sections">✨ Aprender de esta semana</button><button type="button" class="soft" data-op="apply-kfc-presets">Cargar base KFC</button></div></div>'+
  '<label>Sección a revisar o crear<select id="section-picker"><option value="">+ Crear nueva sección</option>'+all.map(t=>'<option '+(t.name===selected?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label>'+
  '<form id="section"><div class="filters"><label>Nombre<input name="name" maxlength="32" value="'+esc(z.name)+'" '+(selected?'readonly':'')+' required></label><label>Color<input type="color" name="color" value="'+esc(curColor)+'"></label></div><div class="swatches" role="group" aria-label="Colores sugeridos">'+swatches+'</div>'+
  (selected?`<p class="muted">Configuración actual: <strong>${esc(simpleSummary)}</strong>${templates.length?` · ${templates.length} plantillas`:''}</p>`:'')+
  '<fieldset class="slot-list" data-slot-group="weekday"><legend id="weekday-slots-legend">'+(hasWeekend?'Horario y mínimo entre semana (Lun–Jue)':'Horario de cobertura y personas mínimas')+'</legend>'+weekdaySlots.map(sl=>slotRow(sl,weekdaySlots.length>1,'weekday')).join('')+'<div class="actions"><button type="button" class="soft" data-op="add-section-slot" data-group="weekday">+ Añadir tramo horario</button></div></fieldset>'+
  '<details class="panel advanced-box" '+(hasWeekend||templates.length||z.relay?'open':'')+'><summary>Ajustes avanzados (fin de semana, plantillas de turno y relevo)</summary><div class="advanced-inner">'+
  '<div class="filters"><label>Modo de operación<select name="relay"><option value="0">Equipo simultáneo (ej. Caja, Barra)</option><option value="1" '+(z.relay?'selected':'')+'>Relevo continuo (ej. Cocina, Heladería, Apoyo)</option></select></label></div>'+
  '<label class="checkbox-inline"><input type="checkbox" name="split_weekend" id="split-weekend-toggle" '+(hasWeekend?'checked':'')+'> Diferenciar dotación de fin de semana (Viernes a Domingo)</label>'+
  '<fieldset class="slot-list" data-slot-group="weekend" '+(hasWeekend?'':'hidden')+'><legend>Tramos de fin de semana (Vie–Dom)</legend>'+weekendSlots.map(sl=>slotRow(sl,weekendSlots.length>1,'weekend')).join('')+'<div class="actions"><button type="button" class="soft" data-op="add-section-slot" data-group="weekend">+ Añadir tramo fin de semana</button></div></fieldset>'+
  '<fieldset class="slot-list template-list"><legend>Plantillas de turno sugeridas</legend><p class="muted">Permite elegir con un toque turnos como Apertura 07–15, Intermedio 10–18 o Cierre 15–23.</p><div id="template-rows">'+templates.map(templateRow).join('')+'</div><div class="actions"><button type="button" class="soft" data-op="add-section-template">+ Añadir plantilla</button><button type="button" class="soft" data-op="preset-kfc-templates">Cargar turnos Cocina (07–15 / 10–18 / 15–23 / 19–23)</button></div></fieldset>'+
  '<fieldset><legend>Días activos</legend>'+days.map((d,i)=>'<label><input type="checkbox" name="days" value="'+i+'" '+(z.days.includes(i)?'checked':'')+'>'+d+'</label>').join('')+'</fieldset>'+
  '</div></details><div class="actions"><button>Guardar sección</button></div></form></div>';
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
