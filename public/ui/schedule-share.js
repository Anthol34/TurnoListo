import {weeklyPngFile,downloadWeeklyPng,weekMeta} from './roster.js';

export async function shareWeeklySchedule(state,startIso,trigger,notify){
 const label=trigger.textContent;
 trigger.disabled=true;trigger.textContent='Preparando imagen…';trigger.setAttribute('aria-busy','true');
 try{
  const file=await weeklyPngFile(state,startIso),title='Horario semanal · '+weekMeta(startIso).label;
  if(navigator.share&&navigator.canShare?.({files:[file]})){
   try{
    notify('Elige WhatsApp en el menú para compartir.');
    await navigator.share({files:[file],title,text:title});
    notify('Imagen preparada para compartir.');
    return;
   }catch(e){if(e.name==='AbortError')return}
  }
  openShareDialog(file,title,trigger);
 }catch(e){notify(e.message)}
 finally{trigger.disabled=false;trigger.textContent=label;trigger.removeAttribute('aria-busy')}
}
function openShareDialog(file,title,trigger){
 const dialog=document.createElement('dialog');dialog.id='schedule-share-modal';dialog.setAttribute('aria-labelledby','schedule-share-title');
 dialog.innerHTML='<div class="schedule-share-head"><h2 id="schedule-share-title" tabindex="-1">Compartir horario por WhatsApp</h2><button type="button" class="soft" data-close>Cerrar</button></div><p>Descarga la imagen y adjúntala en el chat o grupo de WhatsApp que elijas.</p><img alt="Horario semanal para compartir"><div class="actions"><button type="button" data-download>Descargar PNG</button><a class="button soft" target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a></div><p class="muted" role="status" aria-live="polite"></p>';
 const url=URL.createObjectURL(file);dialog.querySelector('img').src=url;
 dialog.querySelector('a').href='https://wa.me/?text='+encodeURIComponent(title);
 dialog.querySelector('[data-download]').onclick=()=>{downloadWeeklyPng(file);dialog.querySelector('[role=status]').textContent='PNG listo. Abre WhatsApp y adjunta la imagen descargada.'};
 dialog.querySelector('[data-close]').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{URL.revokeObjectURL(url);dialog.remove();if(trigger.isConnected)trigger.focus()},{once:true});
 dialog.addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const controls=[...dialog.querySelectorAll('button,a[href]')],first=controls[0],last=controls.at(-1),active=document.activeElement;
  if(e.shiftKey&&(active===first||!controls.includes(active))){e.preventDefault();last.focus()}
  else if(!e.shiftKey&&(active===last||!controls.includes(active))){e.preventDefault();first.focus()}
 });
 document.body.append(dialog);dialog.showModal();dialog.querySelector('h2').focus();
}
