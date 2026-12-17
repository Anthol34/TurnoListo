import {weeklyPngFile,downloadWeeklyPng,weekMeta,sections,esc} from './roster.js';
import {auditWeek,diffSchedules} from '../domain/audit.js';

function attachLightDismissFallback(dialog){
 if(!('closedBy' in HTMLDialogElement.prototype)){
  dialog.addEventListener('click',e=>{
   if(e.target!==dialog)return;
   const r=dialog.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
 }
}

export async function shareWeeklySchedule(state,startIso,trigger,notify,{onPublish}={}){
 const label=trigger.textContent;
 trigger.disabled=true;trigger.textContent='Preparando imagen…';trigger.setAttribute('aria-busy','true');
 try{
  const w=weekMeta(startIso);
  const diff=Array.isArray(state.published_shifts)?diffSchedules(state,state.published_shifts,state.shifts,w.label):null;
  const file=await weeklyPngFile(state,startIso),title='Horario semanal · '+w.label;
  const shareText=diff?.hasChanges?diff.whatsappText:title;
  if(navigator.share&&navigator.canShare?.({files:[file]})&&!diff?.hasChanges){
   try{
    notify('Elige WhatsApp en el menú para compartir.');
    await navigator.share({files:[file],title,text:shareText});
    if(onPublish)await onPublish();
    notify('Horario compartido y guardado como versión publicada.');
    return;
   }catch(e){if(e.name==='AbortError')return}
  }
  openShareDialog({file,title,diff,trigger,onPublish,notify});
 }catch(e){notify(e.message)}
 finally{trigger.disabled=false;trigger.textContent=label;trigger.removeAttribute('aria-busy')}
}

function openShareDialog({file,title,diff,trigger,onPublish,notify}){
 const dialog=document.createElement('dialog');
 dialog.id='schedule-share-modal';
 dialog.setAttribute('closedby','any');
 dialog.setAttribute('aria-labelledby','schedule-share-title');
 const hasDiff=Boolean(diff?.hasChanges);
 dialog.innerHTML='<div class="schedule-share-head"><h1 id="schedule-share-title">Compartir horario por WhatsApp</h1><button type="button" class="soft" data-close>Cerrar</button></div>'+
  '<p>Descarga la imagen del horario y marca la semana como publicada para detectar futuras correcciones automáticamente.</p>'+
  (hasDiff?`<section class="audit-box audit-warn"><h2>Resumen de corrección detectado (${diff.counts.people} persona${diff.counts.people===1?'':'s'})</h2><label>Mensaje listo para WhatsApp<textarea rows="6" readonly data-diff-text>${esc(diff.whatsappText)}</textarea></label><div class="actions"><button type="button" class="soft" data-copy-diff>Copiar resumen de cambios</button><a class="button soft" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(diff.whatsappText)}">Enviar texto por WhatsApp</a></div></section>`:'')+
  '<img alt="Horario semanal para compartir">'+
  '<div class="actions"><button type="button" data-download-publish>Descargar PNG y marcar como enviado</button><a class="button soft" data-wa-link target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a></div>'+
  '<p class="muted" role="status" aria-live="polite"></p>';
 const url=URL.createObjectURL(file);
 dialog.querySelector('img').src=url;
 dialog.querySelector('[data-wa-link]').href='https://wa.me/?text='+encodeURIComponent(hasDiff?diff.whatsappText:title);
 const st=dialog.querySelector('[role=status]');
 dialog.querySelector('[data-copy-diff]')?.addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(diff.whatsappText);st.textContent='Resumen de cambios copiado al portapapeles.'}
  catch{const ta=dialog.querySelector('[data-diff-text]');ta.focus();ta.select();st.textContent='Usa Ctrl+C o mantén pulsado para copiar.'}
 });
 dialog.querySelector('[data-download-publish]').onclick=async()=>{
  downloadWeeklyPng(file);
  if(onPublish){await onPublish();st.textContent='PNG descargado y versión publicada actualizada.'}
  else st.textContent='PNG descargado. Adjunta la imagen en WhatsApp.';
  if(notify)notify('PNG descargado.');
 };
 dialog.querySelector('[data-close]').onclick=()=>dialog.close();
 attachLightDismissFallback(dialog);
 dialog.addEventListener('close',()=>{URL.revokeObjectURL(url);dialog.remove();if(trigger?.isConnected)trigger.focus()},{once:true});
 document.body.append(dialog);
 dialog.showModal();
}

export function openAuditModal({state,startIso,intent='inspect',opener,onRebalance,onExportPng,onShareWhatsApp,onPublish,notify}){
 const w=weekMeta(startIso);
 const audit=auditWeek(state,sections(state));
 const pubDate=state.published_at?new Date(state.published_at).toLocaleString('es',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
 const diff=Array.isArray(state.published_shifts)?diffSchedules(state,state.published_shifts,state.shifts,w.label):null;
 const dialog=document.createElement('dialog');
 dialog.id='audit-modal';
 dialog.setAttribute('closedby','any');
 dialog.setAttribute('aria-labelledby','audit-modal-title');

 const bannerCls=audit.level==='critical'?'audit-critical':audit.level==='warn'?'audit-warn':'audit-ok';
 const icon=audit.level==='critical'?'🔴':audit.level==='warn'?'🟡':'🟢';

 const critHtml=audit.critical.length
  ?`<section class="audit-section"><h2>Bloqueos críticos (${audit.critical.length})</h2><ul class="audit-list critical-list">${audit.critical.map(x=>`<li>${esc(x.text)}</li>`).join('')}</ul></section>`
  :'';
 const warnHtml=audit.warnings.length
  ?`<details class="audit-section" ${audit.critical.length?'':'open'}><summary>Observaciones y advertencias (${audit.warnings.length})</summary><ul class="audit-list">${audit.warnings.map(x=>`<li>${esc(x.text)}</li>`).join('')}</ul></details>`
  :'';
 const diffHtml=diff?.hasChanges
  ?`<section class="audit-section"><h2>Cambios frente a la versión enviada${pubDate?' ('+esc(pubDate)+')':''}</h2><p class="muted">${diff.counts.people} empleado${diff.counts.people===1?'':'s'} con ajustes (${diff.counts.added} asignados, ${diff.counts.modified} cambiados, ${diff.counts.removed} liberados).</p><label>Mensaje de corrección para WhatsApp<textarea rows="6" readonly data-audit-diff>${esc(diff.whatsappText)}</textarea></label><div class="actions"><button type="button" class="soft" data-copy-audit-diff>Copiar corrección</button><a class="button soft" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(diff.whatsappText)}">Enviar texto por WhatsApp</a></div></section>`
  :(pubDate?`<p class="muted">Sin cambios pendientes desde la última publicación (${esc(pubDate)}).</p>`:'<p class="muted">Esta semana aún no se ha marcado como enviada. Al compartir o pulsar "Guardar como versión enviada" se registrará la base para futuras correcciones.</p>');

 const proceedBtn=intent==='png'
  ?`<button type="button" class="${audit.level==='critical'?'warn-btn':''}" data-proceed-png>${audit.level==='critical'?'Descargar PNG de todos modos':'Descargar PNG y marcar enviado'}</button>`
  :intent==='whatsapp'
   ?`<button type="button" class="${audit.level==='critical'?'warn-btn':''}" data-proceed-wa>${audit.level==='critical'?'Continuar a WhatsApp de todos modos':'Compartir por WhatsApp'}</button>`
   :`<button type="button" class="soft" data-mark-published>${pubDate?'Actualizar versión enviada':'Guardar como versión enviada'}</button>`;

 dialog.innerHTML=`<div class="plan-modal-head"><div><h1 id="audit-modal-title">Auditoría de horario · ${esc(w.label)}</h1><p id="plan-modal-description">Revisión automática de reglas, permisos, ocupaciones fijas y cobertura antes de enviar.</p></div><button type="button" class="soft" data-audit-close>Cerrar</button></div>`+
  `<div class="audit-body"><div class="audit-box ${bannerCls}"><strong>${icon} ${esc(audit.summary)}</strong></div>${critHtml}${warnHtml}${diffHtml}<p id="audit-status" class="muted" role="status" aria-live="polite"></p><div class="actions audit-footer">${(audit.critical.length||audit.warnings.some(x=>x.kind==='coverage_gap'))?'<button type="button" data-audit-rebalance>Reacomodar automáticamente</button>':''}${proceedBtn}<button type="button" class="soft" data-audit-close>Cerrar</button></div></div>`;

 const st=dialog.querySelector('#audit-status');
 dialog.querySelectorAll('[data-audit-close]').forEach(b=>b.onclick=()=>dialog.close());
 dialog.querySelector('[data-copy-audit-diff]')?.addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(diff.whatsappText);st.textContent='Mensaje de corrección copiado.'}
  catch{const ta=dialog.querySelector('[data-audit-diff]');ta.focus();ta.select();st.textContent='Usa Ctrl+C para copiar el texto.'}
 });
 dialog.querySelector('[data-audit-rebalance]')?.addEventListener('click',()=>{
  dialog.close();
  if(onRebalance)onRebalance();
 });
 dialog.querySelector('[data-mark-published]')?.addEventListener('click',async e=>{
  const btn=e.currentTarget;btn.disabled=true;st.textContent='Guardando instantánea de publicación…';
  try{await onPublish?.();dialog.close();notify?.('Semana marcada como versión enviada.')}
  catch(err){st.textContent=err.message;btn.disabled=false}
 });
 dialog.querySelector('[data-proceed-png]')?.addEventListener('click',async()=>{
  dialog.close();
  await onExportPng?.();
  await onPublish?.();
 });
 dialog.querySelector('[data-proceed-wa]')?.addEventListener('click',()=>{
  dialog.close();
  onShareWhatsApp?.();
 });

 attachLightDismissFallback(dialog);
 dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus()},{once:true});
 document.body.append(dialog);
 dialog.showModal();
}
