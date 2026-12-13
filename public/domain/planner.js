import {candidates,sectionSlots,explainRejection,hours,ruleOf} from './week.js';

// All intervals considered here remain below the configured simultaneous staffing minimum.
export function shortages(state,section,day){
 const bands=sectionSlots(section);
 const minA=Math.min(...bands.map(z=>z.a)),maxB=Math.max(...bands.map(z=>z.b));
 const shifts=state.shifts.filter(t=>t.sec===section.name&&t.d===day&&t.a<maxB&&minA<t.b);
 const cuts=[...new Set([...bands.flatMap(z=>[z.a,z.b]),...shifts.flatMap(t=>[Math.max(minA,t.a),Math.min(maxB,t.b)])])].sort((a,b)=>a-b);
 const runs=[];
 for(let i=0;i<cuts.length-1;i++){
 const a=cuts[i],b=cuts[i+1];
 const req=Math.max(0,...bands.filter(z=>z.a<=a&&b<=z.b).map(z=>z.min));
 if(!req)continue;
 const lack=req-new Set(shifts.filter(t=>t.a<=a&&t.b>a).map(t=>t.p)).size;
 if(lack<=0)continue;
 const last=runs.at(-1);if(last?.b===a)last.b=b;else runs.push({a,b});
 }
 return runs;
}
function orderSections(state,sections){
 const primaryCount=name=>state.people.filter(p=>p.skills[0]===name).length;
 const totalCount=name=>state.people.filter(p=>p.skills.includes(name)).length;
 return [...sections].sort((a,b)=>primaryCount(a.name)-primaryCount(b.name)||totalCount(a.name)-totalCount(b.name));
}
function gapCandidates(draft,area,day,gap,lengths){
 const minLen=lengths.at(-1)||4;
 const buf=Number(draft.classBuffer||0);
 const classEnds=draft.classes.filter(c=>c.d===day&&c.b+buf>gap.a&&c.b+buf<gap.b).map(c=>c.b+buf)
  .concat(draft.shifts.filter(t=>t.d===day&&t.b>gap.a&&t.b<gap.b).map(t=>t.b));
 const halfSteps=[];
 for(let h=gap.a;h<gap.b;h+=0.5)halfSteps.push(h);
 const rawStarts=new Set([gap.a,...classEnds,...halfSteps]);
 for(const length of lengths)if(gap.b-length>=gap.a)rawStarts.add(gap.b-length);
 const picks=[];
 for(const a of rawStarts){
  for(const length of lengths){
   const b=a+length;
   if(b>gap.b)continue;
   const remStart=a-gap.a,remEnd=gap.b-b;
   const cleanStart=remStart===0||remStart>=minLen;
   const cleanEnd=remEnd===0||remEnd>=minLen;
   const remScore=(remStart===0&&remEnd===0)?0:(cleanStart&&cleanEnd)?1:2;
   const edgeScore=a===gap.a?0:remEnd===0?1:classEnds.includes(a)?2:3;
   picks.push({a,b,remScore,edgeScore,len:length});
  }
 }
 return picks.sort((x,y)=>
  x.remScore-y.remScore||
  (area.relay?x.edgeScore-y.edgeScore:0)||
  y.len-x.len||
  x.edgeScore-y.edgeScore||
  x.a-y.a
 );
}
function fillDay(draft,sections,day,plan,opts,stats){
 const lengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))].sort((a,b)=>b-a);
 const buf=Number(draft.classBuffer||0);
 for(const area of orderSections(draft,sections).filter(s=>s.days.includes(day))){
 while(draft.shifts.length<150){
 let next;
 for(const gap of shortages(draft,area,day)){
  for(const pick of gapCandidates(draft,area,day,gap,lengths)){
   const t={id:'draft-'+plan.length,d:day,sec:area.name,a:pick.a,b:pick.b};
   const person=candidates(draft,t,null,opts)[0];
   if(person){
    if(buf>0&&stats){
     const skippedByBuffer=draft.people.some(q=>q.id!==person.id&&explainRejection(draft,q,t,{...opts,classBuffer:buf})==='buffer');
     if(skippedByBuffer)stats.bufferProtected++;
    }
    const r=ruleOf(draft,person.contract),afterH=hours(draft,person.id)+(t.b-t.a);
    const reason=person.skills[0]===area.name
     ?`Especialista · ${afterH}/${r.maxH} h`
     :`Polivalente (${person.skills[0]} → ${area.name}) · ${afterH}/${r.maxH} h`;
    if(stats){if(person.skills[0]===area.name)stats.specialists++;else stats.backups++}
    next={...t,p:person.id,reason};
    break;
   }
  }
  if(next)break;
 }
 if(!next)break;draft.shifts.push(next);plan.push(next);
 }}
}
function summarizeUncovered(draft,area,day,gap,lengths){
 const dur=lengths.find(l=>gap.a+l<=gap.b)||lengths.at(-1)||4;
 const probe={id:'probe',d:day,sec:area.name,a:gap.a,b:Math.min(24,gap.a+dur)};
 const counts={same_day:0,class:0,buffer:0,time_off:0,maxH:0,maxD:0,shift:0,length:0};
 const skilled=draft.people.filter(p=>p.skills.includes(area.name));
 for(const p of skilled){
  const why=explainRejection(draft,p,probe,{onePerDay:true});
  if(why&&why in counts)counts[why]++;
 }
 const labels=[];
 if(counts.same_day)labels.push(`${counts.same_day} ya con turno ese día`);
 if(counts.class+counts.buffer)labels.push(`${counts.class+counts.buffer} con clase`);
 if(counts.time_off)labels.push(`${counts.time_off} con permiso`);
 if(counts.maxH+counts.maxD)labels.push(`${counts.maxH+counts.maxD} al límite de horas/días`);
 if(counts.length)labels.push(`${counts.length} sin duración compatible`);
 return labels.join(' · ')||(skilled.length?'Sin combinación válida de horario':'Sin personal capacitado en esta sección');
}
export function dailyPlan(state,sections,day){
 const draft={...state,shifts:[...state.shifts]},plan=[];
 fillDay(draft,sections,day,plan,{onePerDay:true,primaryOnly:true});
 fillDay(draft,sections,day,plan,{onePerDay:true,primaryOnly:false});
 return plan;
}
export function explainWeeklyPlan(state,sections){
 const draft={...state,shifts:[...state.shifts]},plan=[];
 const stats={specialists:0,backups:0,bufferProtected:0,classBuffer:Number(state.classBuffer||0)};
 // Pass 1 reserves primary specialists across the full week before using cross-trained backups.
 for(let d=0;d<7;d++)fillDay(draft,sections,d,plan,{onePerDay:true,primaryOnly:true},stats);
 for(let d=0;d<7;d++)fillDay(draft,sections,d,plan,{onePerDay:true,primaryOnly:false},stats);
 const lengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))].sort((a,b)=>b-a);
 const uncovered=[];
 for(let d=0;d<7;d++){
  for(const area of orderSections(draft,sections).filter(s=>s.days.includes(d))){
   for(const gap of shortages(draft,area,d)){
    uncovered.push({d,sec:area.name,a:gap.a,b:gap.b,summary:summarizeUncovered(draft,area,d,gap,lengths)});
   }
  }
 }
 return {plan,uncovered,stats};
}
export function weeklyPlan(state,sections){
 return explainWeeklyPlan(state,sections).plan;
}
