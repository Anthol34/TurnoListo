import {sections,esc,sectionColor,palette} from './roster.js';
import {days,clock,sectionSlots} from '../domain/week.js';
function halfHourOpts(from,to,sel){
 const out=[];
 for(let h=from;h<=to;h+=0.5)out.push(`<option value="${h}" ${Number(sel)===h?'selected':''}>${clock(h)}</option>`);
 return out.join('');
}
export function slotRow(slot={a:12,b:16,min:1},canDelete=false){
 return `<div class="slot-row"><label>Desde<select name="slot_a">${halfHourOpts(6,23.5,slot.a)}</select></label><label>Hasta<select name="slot_b">${halfHourOpts(6.5,24,slot.b)}</select></label><label>Mínimo<input type="number" name="slot_min" value="${slot.min}" min="1" max="50" required></label><button type="button" class="soft slot-del" data-op="del-section-slot" aria-label="Quitar tramo" ${canDelete?'':'disabled'}>×</button></div>`;
}
export function sectionForm(s,selected=''){
 const all=sections(s),z=all.find(t=>t.name===selected)||{name:'',a:12,b:16,min:1,days:[0,1,2,3,4,5,6],relay:false};
 const slots=sectionSlots(z);
 const curColor=selected?sectionColor(s,selected):palette[all.length%palette.length];
 const swatches=palette.map(c=>`<button type="button" class="swatch sec-badge" data-swatch="${c}" style="--sec:${c}" aria-label="Elegir color ${c}" aria-pressed="${c===curColor}"></button>`).join('');
 return '<div class="panel"><h2>Dotación por sección</h2><label>Configurar<select id="section-picker"><option value="">Crear sección</option>'+all.map(t=>'<option '+(t.name===selected?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label><form id="section"><div class="filters"><label>Nombre<input name="name" maxlength="32" value="'+esc(z.name)+'" '+(selected?'readonly':'')+' required></label><label>Operación<select name="relay"><option value="0">Equipo simultáneo (ej. Caja)</option><option value="1" '+(z.relay?'selected':'')+'>Relevo continuo (ej. Cocina)</option></select></label><label>Color<input type="color" name="color" value="'+esc(curColor)+'"></label></div><div class="swatches" role="group" aria-label="Colores sugeridos">'+swatches+'</div><fieldset class="slot-list"><legend>Tramos horarios y personas mínimas</legend>'+slots.map(sl=>slotRow(sl,slots.length>1)).join('')+'<div class="actions"><button type="button" class="soft" data-op="add-section-slot">+ Añadir tramo horario</button></div></fieldset><fieldset><legend>Días de cobertura</legend>'+days.map((d,i)=>'<label><input type="checkbox" name="days" value="'+i+'" '+(z.days.includes(i)?'checked':'')+'>'+d+'</label>').join('')+'</fieldset><button>Guardar sección</button></form></div>';
}
export const contractOrder=['FT','75','PT'];
export const contractLabels={FT:'Jornada 100%','75':'Jornada 75%',PT:'Jornada 50%'};
export function employeeForm(s,id='',showPicker=true){
 const p=s.people.find(x=>x.id===id)||{name:'',contract:'PT',skills:[]},all=sections(s);
 return '<div class="panel"><h2>'+(showPicker?'Administrar empleados':'Datos laborales')+'</h2>'+(showPicker?'<label>Empleado<select id="employee-picker"><option value="">Añadir empleado</option>'+s.people.map(t=>'<option value="'+esc(t.id)+'" '+(id===t.id?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label>':'')+'<form id="employee"><div class="filters"><label>Nombre<input name="name" required maxlength="50" value="'+esc(p.name)+'"></label><label>Jornada<select name="contract">'+contractOrder.map(k=>'<option value="'+k+'" '+(p.contract===k?'selected':'')+'>'+contractLabels[k]+'</option>').join('')+'</select></label><label>Sección principal<select name="home">'+all.map(t=>'<option '+(p.skills[0]===t.name?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label></div><fieldset><legend>También puede cubrir</legend>'+all.map(t=>'<label><input type="checkbox" name="extra" value="'+esc(t.name)+'" '+(p.skills.slice(1).includes(t.name)?'checked':'')+'>'+esc(t.name)+'</label>').join('')+'</fieldset><button>Guardar empleado</button></form></div>';
}
