import {days,clock,hours,sameDayConflict,blocksCommitment,blocksTimeOff,commitmentLabel,ruleOf,shiftLabel,isActivePerson,isDayStatus,isNonWorkingStatus,shiftKind} from './week.js';
import {shortages} from './planner.js';

export function auditWeek(state,sectionsList=[]){
 const critical=[],warnings=[];
 const maxExtraAllowed=Number(state.exceptionMaxExtraH??4);
 const personMap=new Map(state.people.map(p=>[p.id,p]));

 for(const p of state.people){
  if(!isActivePerson(p))continue;
  const work=state.shifts.filter(t=>t.p===p.id).sort((a,b)=>(isDayStatus(a)?1:0)-(isDayStatus(b)?1:0)||a.d-b.d||a.a-b.a);
  const rule=ruleOf(state,p.contract);
  const h=hours(state,p.id);
  const usedDays=new Set(work.map(t=>t.d)).size;
  const activeWorkDays=new Set(work.filter(t=>!isNonWorkingStatus(t)).map(t=>t.d)).size;
  const pendings=work.filter(t=>shiftKind(t)==='pendiente');

  for(let i=0;i<work.length;i++){
   const t=work[i];
   for(let j=i+1;j<work.length;j++){
    if(sameDayConflict(t,work[j])){
     critical.push({kind:'shift_overlap',person:p.id,d:t.d,text:`${p.name}: turnos superpuestos el ${days[t.d]} (${shiftLabel(t)} y ${shiftLabel(work[j])}).`});
    }
   }
   const hitFixed=state.classes.find(c=>c.p===p.id&&blocksCommitment(c,t,0));
   if(hitFixed){
    critical.push({kind:'fixed_conflict',person:p.id,d:t.d,text:`${p.name}: turno ${shiftLabel(t)} el ${days[t.d]} choca con ${commitmentLabel(hitFixed)} (${clock(hitFixed.a)}–${clock(hitFixed.b)}).`});
   }
   if(!['vacaciones','cumpleanos','paseo','permiso'].includes(shiftKind(t))&&blocksTimeOff(state,p.id,t)){
    critical.push({kind:'leave_conflict',person:p.id,d:t.d,text:`${p.name}: tiene turno ${shiftLabel(t)} el ${days[t.d]} durante un permiso aprobado.`});
   }
   if(!isDayStatus(t)){
    const sameDayTotal=work.filter(x=>x.d===t.d&&!isDayStatus(x)).reduce((n,x)=>n+(x.b-x.a),0);
    if(!rule.lengths.includes(t.b-t.a)&&!rule.lengths.includes(sameDayTotal)){
     warnings.push({kind:'odd_length',person:p.id,d:t.d,text:`${p.name}: turno de ${t.b-t.a} h el ${days[t.d]} fuera de regla (${rule.lengths.join(', ')} h).`});
    }
   }
  }

  for(const t of pendings){
   warnings.push({kind:'pending',person:p.id,d:t.d,text:`${p.name}: celda PENDIENTE por definir el ${days[t.d]} (${t.sec}).`});
  }

  if(activeWorkDays>=7&&rule.maxD<7){
   critical.push({kind:'no_rest',person:p.id,text:`${p.name}: tiene ${activeWorkDays} días trabajados sin descanso (${h}/${rule.maxH} h).`});
  }else if(h>rule.maxH+maxExtraAllowed){
   critical.push({kind:'extreme_hours',person:p.id,text:`${p.name}: ${h}/${rule.maxH} h (+${h-rule.maxH} h supera el tope de excepción de +${maxExtraAllowed} h).`});
  }else{
   if(h>rule.maxH){
    warnings.push({kind:'over_hours',person:p.id,text:`${p.name}: excepción de +${h-rule.maxH} h (${h}/${rule.maxH} h).`});
   }
   if(usedDays>rule.maxD&&activeWorkDays>rule.maxD){
    warnings.push({kind:'over_days',person:p.id,text:`${p.name}: trabaja ${activeWorkDays}/${rule.maxD} días.`});
   }
  }

  const leaveDays=new Set((state.time_off||[]).filter(x=>x.p===p.id&&x.a==null).map(x=>x.d)).size;
  const fixedFullDays=new Set(state.classes.filter(c=>c.p===p.id&&c.a<=0&&c.b>=24).map(c=>c.d)).size;
  const maxPossibleDays=Math.max(0,7-leaveDays-fixedFullDays);
  if(h<rule.minH&&maxPossibleDays>=rule.minD&&!pendings.length&&state.shifts.length>0){
   warnings.push({kind:'under_hours',person:p.id,text:`${p.name}: debajo del mínimo (${h}/${rule.minH} h).`});
  }
 }

 for(let d=0;d<7;d++){
  for(const sec of sectionsList.filter(s=>s.days.includes(d))){
   for(const gap of shortages(state,sec,d)){
    warnings.push({kind:'coverage_gap',sec:sec.name,d,text:`${sec.name} · ${days[d]}: falta cubrir ${clock(gap.a)}–${clock(gap.b)} (faltan ${gap.lack||1}).`});
   }
  }
 }

 const level=critical.length?'critical':warnings.length?'warn':'ok';
 const summary=level==='critical'
  ?`${critical.length} alerta${critical.length===1?' crítica':'s críticas'} por corregir antes de publicar`
  :level==='warn'
   ?`${warnings.length} observación${warnings.length===1?'':'es'} (sin bloqueos críticos)`
   :'Horario verificado al 100 % y listo para publicar';
 return {level,critical,warnings,summary,personMap};
}

function cellSummary(shifts,homeSection=''){
 if(!shifts.length)return 'Libre';
 return shifts
  .slice()
  .sort((a,b)=>(isDayStatus(a)?1:0)-(isDayStatus(b)?1:0)||a.a-b.a)
  .map(t=>{
   const base=shiftLabel(t);
   return !isDayStatus(t)&&homeSection&&t.sec!==homeSection?`${base} (${t.sec})`:base;
  })
  .join(' / ');
}

export function diffSchedules(state,beforeShifts=[],afterShifts=[],weekLabel=''){
 const before=Array.isArray(beforeShifts)?beforeShifts:[];
 const after=Array.isArray(afterShifts)?afterShifts:[];
 const changedCells=new Set();
 const personDiffs=[];
 let added=0,removed=0,modified=0;

 for(const p of state.people){
  const home=p.skills[0]||'';
  const changes=[];
  for(let d=0;d<7;d++){
   const bList=before.filter(t=>t.p===p.id&&Number(t.d)===d);
   const aList=after.filter(t=>t.p===p.id&&Number(t.d)===d);
   const bTxt=cellSummary(bList,home);
   const aTxt=cellSummary(aList,home);
   if(bTxt!==aTxt){
    changedCells.add(`${p.id}|${d}`);
    if(bTxt==='Libre')added++;
    else if(aTxt==='Libre')removed++;
    else modified++;
    changes.push({d,dayName:days[d].slice(0,3),before:bTxt,after:aTxt});
   }
  }
  if(changes.length){
   personDiffs.push({personId:p.id,name:p.name,section:home||'General',changes});
  }
 }

 const bySection=new Map();
 for(const pd of personDiffs){
  if(!bySection.has(pd.section))bySection.set(pd.section,[]);
  bySection.get(pd.section).push(pd);
 }

 const lines=[`📋 *Actualización de horario${weekLabel?' · Semana '+weekLabel:''}*`];
 for(const [sec,list] of bySection){
  lines.push(`\n*${sec}*`);
  for(const pd of list){
   const parts=pd.changes.map(c=>`${c.dayName}: ${c.after}${c.before!=='Libre'?` (antes ${c.before})`:''}`);
   lines.push(`• ${pd.name}: ${parts.join(' · ')}`);
  }
 }

 return {
  hasChanges:personDiffs.length>0,
  changedCells,
  personDiffs,
  counts:{people:personDiffs.length,cells:changedCells.size,added,removed,modified},
  whatsappText:personDiffs.length?lines.join('\n'):''
 };
}
