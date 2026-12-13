import {days,clock} from '../domain/week.js';
import {classImage} from '../data/room.js';
import {esc} from './roster.js';

export function imagePanel(personName=''){
 return `<details class="panel class-import"><summary><svg class="import-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/></svg><span>Importar desde imagen${personName?' · '+esc(personName):''}</span><span class="import-chevron" aria-hidden="true">⌄</span></summary><div class="class-import-content"><p>Sube la cuadrícula completa con los días arriba y las horas a la izquierda. Revisa las franjas detectadas antes de guardar.</p><form id="class-image"><label>Captura JPG, PNG o WebP (hasta 8 MB)<input name="file" type="file" accept="image/jpeg,image/png,image/webp" required></label><div class="actions"><button>Escanear y guardar captura</button><button type="button" class="soft" id="show-image">Ver imagen guardada</button></div></form><div id="image-result" aria-live="polite"></div></div></details>`;
}
async function compress(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('Elige una captura JPG, PNG o WebP de hasta 8 MB.');
 const img=await createImageBitmap(file);
 try{
 const c=document.createElement('canvas');
 for(const longest of [1800,1450,1100]){
 const scale=Math.min(1,longest/Math.max(img.width,img.height));c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
 const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
 for(const quality of [.88,.72,.55]){
 const src=c.toDataURL('image/jpeg',quality).split(',')[1];if(src.length<=400000)return src;
 }}
 throw Error('Recorta la captura e inténtalo de nuevo.');
 }finally{img.close()}
}
export async function handleImage(op,file,personId=''){
 const form=document.querySelector('#class-image'),out=document.querySelector('#image-result');form.inert=true;out.inert=true;
 const trigger=op==='save'?form.querySelector('button'):document.getElementById(op==='read'?'show-image':'remove-image');const original=trigger?.textContent;
 const status=op==='save'?'Preparando captura…':op==='read'?'Cargando imagen…':'Eliminando imagen…';out.textContent=status;out.classList.add('pending');if(trigger){trigger.disabled=true;trigger.textContent=status}
 try{let payload;
 if(op==='save'){payload=await compress(file);out.textContent='Guardando la captura…';await classImage('save',payload,personId);form.reset()}
 else if(op==='read'){payload=await classImage('read',null,personId)}
 else {await classImage('remove',null,personId)}
 out.classList.remove('pending');out.replaceChildren();if(!payload){out.textContent=op==='remove'?'Imagen eliminada.':'Todavía no hay una imagen guardada para este empleado.';return}
 const img=new Image();img.alt='Captura de horario de clases';img.src='data:image/jpeg;base64,'+payload;img.style.cssText='display:block;width:100%;height:auto;margin:1rem 0';
 const remove=document.createElement('button');remove.type='button';remove.className='soft';remove.id='remove-image';remove.textContent='Eliminar imagen';
 const scan=document.createElement('button');scan.type='button';scan.textContent='Volver a escanear';
 const actions=document.createElement('div');actions.className='actions';actions.append(remove,scan);
 out.append(img,actions);
 async function detect(){
 out.querySelector('#scan-review')?.remove();out.querySelector('.scan-status')?.remove();
 const msg=document.createElement('p');msg.className='scan-status pending';out.prepend(msg);msg.textContent='Leyendo días y horas en tu dispositivo…';scan.disabled=true;form.inert=true;remove.disabled=true;
 try{const {scanGrid}=await import('../domain/scan-grid.js');const blocks=await scanGrid(img,text=>msg.textContent=text);
 const review=document.createElement('form');review.id='scan-review';review.className='panel';
 review.innerHTML='<h3>Revisar horas de clase</h3><p>Se han unido las clases consecutivas. Marca las franjas que quieres guardar.</p>'+blocks.map(x=>'<div class="filters"><label><input type="checkbox" name="use" checked> Incluir</label><label>Día<select name="d">'+days.map((n,i)=>'<option value="'+i+'" '+(i===x.d?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label>Inicio<input required type="time" name="a" value="'+clock(x.a)+'"></label><label>Fin<input required type="time" name="b" value="'+clock(x.b)+'"></label></div>').join('')+'<button>Reemplazar franjas con estas horas</button>';
 msg.textContent='Lectura completada.';msg.after(review);
 }catch(e){msg.textContent='No se aplicaron cambios al horario. '+e.message}finally{msg.classList.remove('pending');scan.disabled=false;remove.disabled=false;form.inert=false}
 }
 scan.onclick=detect;if(op==='save')await detect();
 }catch(e){out.textContent=e.message;throw e}finally{form.inert=false;out.inert=false;out.classList.remove('pending');if(trigger?.isConnected){trigger.disabled=false;trigger.textContent=original}}
}
