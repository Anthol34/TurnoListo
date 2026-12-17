import {
 candidates,
 sectionSlots,
 sectionTemplates,
 explainRejection,
 describeException,
 hours,
 ruleOf,
 clock,
 blocksCommitment,
 blocksTimeOff,
 sameDayConflict
} from './week.js';

// Returns uncovered sub-intervals below the configured simultaneous staffing minimum for that specific day.
export function shortages(state,section,day){
 const bands=sectionSlots(section,day);
 const minA=Math.min(...bands.map(z=>z.a)),maxB=Math.max(...bands.map(z=>z.b));
 const shifts=state.shifts.filter(t=>!t.pending&&t.sec===section.name&&t.d===day&&t.a<maxB&&minA<t.b);
 const cuts=[...new Set([...bands.flatMap(z=>[z.a,z.b]),...shifts.flatMap(t=>[Math.max(minA,t.a),Math.min(maxB,t.b)])])].sort((a,b)=>a-b);
 const runs=[];
 for(let i=0;i<cuts.length-1;i++){
  const a=cuts[i],b=cuts[i+1];
  const req=Math.max(0,...bands.filter(z=>z.a<=a&&b<=z.b).map(z=>z.min));
  if(!req)continue;
  const lack=req-new Set(shifts.filter(t=>t.a<=a&&t.b>a).map(t=>t.p)).size;
  if(lack<=0)continue;
  const last=runs.at(-1);
  if(last?.b===a)last.b=b,last.lack=Math.max(last.lack,lack);
  else runs.push({a,b,lack});
 }
 return runs;
}

function orderSections(state,sections){
 const primaryCount=name=>state.people.filter(p=>p.skills[0]===name).length;
 const totalCount=name=>state.people.filter(p=>p.skills.includes(name)).length;
 return [...sections].sort((a,b)=>primaryCount(a.name)-primaryCount(b.name)||totalCount(a.name)-totalCount(b.name));
}

// Orders (section, day) pairs by scarcity: scarce sections and constrained days (weekends / leaves / classes) first.
function orderSectionDays(state,sections,fromDay=0){
 const orderedSec=orderSections(state,sections);
 const tasks=[];
 for(let sIdx=0;sIdx<orderedSec.length;sIdx++){
  const area=orderedSec[sIdx];
  for(let d=fromDay;d<7;d++){
   if(!area.days.includes(d))continue;
   const bands=sectionSlots(area,d);
   const reqHours=bands.reduce((n,b)=>n+(b.b-b.a)*b.min,0);
   const freeSpecialists=state.people.filter(p=>{
    if(p.skills[0]!==area.name)return false;
    const fullProbe={d,a:bands[0].a,b:bands.at(-1).b};
    if(blocksTimeOff(state,p.id,{d}))return false;
    if(state.classes.some(c=>c.p===p.id&&c.d===d&&(c.b-c.a)>=8))return false;
    return !state.shifts.some(t=>t.p===p.id&&t.d===d)||!blocksTimeOff(state,p.id,fullProbe);
   }).length;
   const isWeekend=d>=4?1:0;
   tasks.push({area,d,sIdx,scarcity:(freeSpecialists*10)-reqHours-(isWeekend*3)});
  }
 }
 return tasks.sort((a,b)=>a.sIdx-b.sIdx||a.scarcity-b.scarcity||b.d-a.d);
}

function gapCandidates(draft,area,day,gap,lengths){
 const bands=sectionSlots(area,day);
 const minA=Math.min(...bands.map(z=>z.a)),maxB=Math.max(...bands.map(z=>z.b));
 const minLen=lengths.at(-1)||4;
 const buf=Number(draft.classBuffer||0);
 const templates=sectionTemplates(area);
 const picks=[];
 const seen=new Set();
 const pushPick=(a,b,overlapScore,templateScore,templateName='')=>{
  if(a<0||b>24||b<=a)return;
  const key=`${a}|${b}`;
  if(seen.has(key))return;
  seen.add(key);
  const covered=Math.max(0,Math.min(b,gap.b)-Math.max(a,gap.a));
  if(covered<=0)return;
  const remStart=Math.max(0,a-gap.a),remEnd=Math.max(0,gap.b-b);
  const cleanStart=remStart===0||remStart>=minLen;
  const cleanEnd=remEnd===0||remEnd>=minLen;
  const remScore=(remStart===0&&remEnd===0)?0:(cleanStart&&cleanEnd)?1:2;
  const edgeScore=a===gap.a?0:b===gap.b?1:2;
  picks.push({a,b,len:b-a,covered,overlapScore,templateScore,remScore,edgeScore,templateName});
 };

 // 1. Named shift templates configured for this section (e.g. Apertura 07-15, Intermedio 10-18, Cierre 15-23).
 for(const tp of templates){
  if(tp.a>=gap.a&&tp.b<=gap.b){
   pushPick(tp.a,tp.b,0,0,tp.name);
  }else if(tp.a>=minA&&tp.b<=maxB){
   const cov=Math.min(tp.b,gap.b)-Math.max(tp.a,gap.a);
   if(cov>=Math.min(gap.b-gap.a,Math.max(2,(tp.b-tp.a)*0.5))){
    pushPick(tp.a,tp.b,1,0,tp.name);
   }
  }
 }

 // 2. Exact non-overlapping shifts inside [gap.a, gap.b].
 const classEnds=draft.classes.filter(c=>c.d===day&&c.b+buf>gap.a&&c.b+buf<gap.b).map(c=>c.b+buf)
  .concat(draft.shifts.filter(t=>!t.pending&&t.d===day&&t.b>gap.a&&t.b<gap.b).map(t=>t.b));
 const halfSteps=[];
 for(let h=gap.a;h<gap.b;h+=0.5)halfSteps.push(h);
 const rawStarts=new Set([gap.a,...classEnds,...halfSteps]);
 for(const length of lengths)if(gap.b-length>=gap.a)rawStarts.add(gap.b-length);

 for(const a of rawStarts){
  for(const length of lengths){
   const b=a+length;
   if(b<=gap.b)pushPick(a,b,0,1);
  }
 }

 // 3. Controlled handoff overlap inside [minA, maxB] when remaining gap is shorter than contract shift length (e.g. 8h FT covering 7h tail).
 const gapLen=gap.b-gap.a;
 for(const length of lengths){
  if(length>gapLen&&length<=(maxB-minA)){
   if(gap.b-length>=minA)pushPick(gap.b-length,gap.b,1,1);
   if(gap.a+length<=maxB)pushPick(gap.a,gap.a+length,1,1);
  }
 }

 return picks.sort((x,y)=>
  x.templateScore-y.templateScore||
  x.overlapScore-y.overlapScore||
  x.remScore-y.remScore||
  (area.relay?x.edgeScore-y.edgeScore:0)||
  y.covered-x.covered||
  y.len-x.len||
  x.edgeScore-y.edgeScore||
  x.a-y.a
 );
}

function makeShiftRecord(draft,t,person,opts,pick){
 const r=ruleOf(draft,person.contract);
 const afterH=hours(draft,person.id)+(t.b-t.a);
 const excTags=describeException(draft,person,t);
 const isPrimary=person.skills[0]===t.sec;
 const roleTag=pick?.templateName?`${pick.templateName} · `:'';
 const baseReason=isPrimary
  ?`${roleTag}Especialista · ${afterH}/${r.maxH} h`
  :`${roleTag}Polivalente (${person.skills[0]} → ${t.sec}) · ${afterH}/${r.maxH} h`;
 const exception=excTags.length?excTags.join(' · '):'';
 return {
  ...t,
  p:person.id,
  tier:excTags.length?3:(opts.rebalanced?2:1),
  ...(exception?{exception}:{}),
  reason:exception?`⚠ Excepción (${exception}) · ${baseReason}`:baseReason
 };
}

function extendAdjacentShifts(draft,tasks,plan,opts,stats,canMoveExisting=false){
 const planIds=new Set(plan.map(x=>x.id));
 let changed=true;
 while(changed){
  changed=false;
  for(const {area,d:day} of tasks){
   for(const gap of shortages(draft,area,day)){
    const candidatesToExtend=draft.shifts.filter(t=>
     !t.pending&&t.d===day&&t.sec===area.name&&
     (planIds.has(t.id)||(canMoveExisting&&isShiftMovable(draft,t,0)))&&
     (t.b===gap.a||t.a===gap.b)
    );
    let extended=false;
    for(const t of candidatesToExtend){
     const p=draft.people.find(x=>x.id===t.p);
     if(!p)continue;
     const nextA=t.a===gap.b?gap.a:t.a;
     const nextB=t.b===gap.a?gap.b:t.b;
     const probe={...t,p:'',a:nextA,b:nextB};
     if(!explainRejection(draft,p,probe,opts)){
      const withoutT={...draft,shifts:draft.shifts.filter(x=>x.id!==t.id)};
      const updated=makeShiftRecord(withoutT,probe,p,opts);
      const idx=draft.shifts.findIndex(x=>x.id===t.id);
      if(idx>=0)draft.shifts[idx]=updated;
      const pIdx=plan.findIndex(x=>x.id===t.id);
      if(pIdx>=0)plan[pIdx]=updated;
      if(stats&&updated.tier===3&&t.tier!==3)stats.exceptions++;
      extended=true;changed=true;
      if((gap.lack||1)<=1)break;
     }
    }
    if(extended)break;
   }
  }
 }
}

function fillTasks(draft,tasks,plan,opts,stats){
 const baseLengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))];
 const lengths=(opts.allowAnyLength?[...new Set([...baseLengths,8,6,5,4])]:baseLengths).sort((a,b)=>b-a);
 const buf=Number(draft.classBuffer||0);
 let progress=true;
 while(progress&&draft.shifts.length<300){
  progress=false;
  for(const {area,d:day} of tasks){
   while(draft.shifts.length<300){
    let next=null;
    for(const gap of shortages(draft,area,day)){
     for(const pick of gapCandidates(draft,area,day,gap,lengths)){
      const t={id:'draft-'+draft.shifts.length+'-'+plan.length,d:day,sec:area.name,a:pick.a,b:pick.b};
      const person=candidates(draft,t,null,opts)[0];
      if(person){
       if(buf>0&&stats){
        const skippedByBuffer=draft.people.some(q=>q.id!==person.id&&explainRejection(draft,q,t,{...opts,classBuffer:buf})==='buffer');
        if(skippedByBuffer)stats.bufferProtected++;
       }
       next=makeShiftRecord(draft,t,person,opts,pick);
       if(stats){
        if(next.tier===3)stats.exceptions++;
        else if(person.skills[0]===area.name)stats.specialists++;
        else stats.backups++;
       }
       break;
      }
     }
     if(next)break;
    }
    if(!next)break;
    draft.shifts.push(next);
    plan.push(next);
    progress=true;
   }
  }
 }
}

function isShiftMovable(state,t,fromDay=0){
 if(t.locked||t.pending||t.d<fromDay)return false;
 const hasActiveReq=(state.requests||[]).some(r=>r.id===t.id&&['open','offered','accepted'].includes(r.state));
 return !hasActiveReq;
}

// Step A of Nivel 2: drop shifts that violate Nivel 0 (commitments/permissions/overlaps) or exceed contract caps,
// and reclaim scarce specialists assigned to secondary sections when their home section needs coverage.
function repairAndReclaim(draft,sections,fromDay,stats){
 const secMap=new Map(sections.map(s=>[s.name,s]));
 // 1. Remove movable shifts that violate Nivel 0 (commitments, approved leaves, same-day overlaps).
 const valid=[];
 for(const t of draft.shifts){
  if(!isShiftMovable(draft,t,fromDay)){valid.push(t);continue}
  const p=draft.people.find(x=>x.id===t.p);
  if(!p||!p.skills.includes(t.sec)){stats.removedInvalid++;continue}
  const hitLeave=blocksTimeOff(draft,p.id,t);
  const hitFixed=draft.classes.some(c=>c.p===p.id&&blocksCommitment(c,t,0));
  const hitSameDay=valid.some(x=>x.p===p.id&&sameDayConflict(x,t));
  if(hitLeave||hitFixed||hitSameDay){stats.removedInvalid++;continue}
  valid.push(t);
 }
 draft.shifts=valid;

 // 2. Trim excess movable shifts on employees exceeding maxH or maxD (e.g. Ramiro 56h / 7d -> 40h / 5d).
 for(const p of draft.people){
  const rule=ruleOf(draft,p.contract);
  while(true){
   const work=draft.shifts.filter(t=>t.p===p.id&&!t.pending);
   const h=work.reduce((n,t)=>n+t.b-t.a,0);
   const dCount=new Set(draft.shifts.filter(t=>t.p===p.id).map(t=>t.d)).size;
   if(h<=rule.maxH&&dCount<=rule.maxD)break;
   const movable=work.filter(t=>isShiftMovable(draft,t,fromDay));
   if(!movable.length)break;
   // Drop first secondary-section shifts, or days with most alternative skilled coworkers free.
   movable.sort((a,b)=>{
    const secScoreA=a.sec!==p.skills[0]?0:1,secScoreB=b.sec!==p.skills[0]?0:1;
    if(secScoreA!==secScoreB)return secScoreA-secScoreB;
    const altA=candidates(draft,{...a,id:'probe',p:''},null,{onePerDay:true}).length;
    const altB=candidates(draft,{...b,id:'probe',p:''},null,{onePerDay:true}).length;
    return altB-altA||a.d-b.d;
   });
   const drop=movable[0];
   draft.shifts=draft.shifts.filter(t=>t.id!==drop.id);
   stats.rebalanced++;
  }
 }

 // 3. Reclaim specialists lent to a secondary section (e.g. Freddy in Sunday Caja) if their primary section has shortages.
 const scarceNames=orderSections(draft,sections).map(s=>s.name);
 for(const homeName of scarceNames){
  const homeSec=secMap.get(homeName);
  if(!homeSec)continue;
  const hasHomeNeed=[0,1,2,3,4,5,6].some(d=>d>=fromDay&&homeSec.days.includes(d)&&shortages(draft,homeSec,d).length>0);
  if(!hasHomeNeed)continue;
  for(const t of [...draft.shifts]){
   if(!isShiftMovable(draft,t,fromDay))continue;
   const p=draft.people.find(x=>x.id===t.p);
   if(!p||p.skills[0]!==homeName||t.sec===homeName)continue;
   if(homeSec.days.includes(t.d)&&shortages(draft,homeSec,t.d).length>0){
    draft.shifts=draft.shifts.filter(x=>x.id!==t.id);
    stats.rebalanced++;
   }
  }
 }
}

// Step B of Nivel 2: Local search (Day-Off Swap & Same-Day Band Swap, up to 2 hops) to cover shortages without breaking rules.
function tryResolveGapBySwap(draft,secMap,area,day,gap,lengths,fromDay,depth=0){
 const buf=Number(draft.classBuffer||0);
 const picks=gapCandidates(draft,area,day,gap,lengths);
 const skilled=draft.people.filter(p=>p.skills.includes(area.name))
  .sort((a,b)=>(a.skills[0]===area.name?0:1)-(b.skills[0]===area.name?0:1));

 for(const pick of picks){
  const targetShift={id:'swap-'+draft.shifts.length+'-'+depth,d:day,sec:area.name,a:pick.a,b:pick.b};

  const direct=candidates(draft,targetShift,null,{onePerDay:true,classBuffer:buf})[0];
  if(direct){
   const placed=makeShiftRecord(draft,targetShift,direct,{rebalanced:true},pick);
   draft.shifts.push(placed);
   return true;
  }
  if(depth>=2)continue;

  for(const p of skilled){
   const why=explainRejection(draft,p,targetShift,{onePerDay:true,classBuffer:buf});
   if(why==='maxH'||why==='maxD'){
    const otherMovable=draft.shifts.filter(s2=>s2.p===p.id&&s2.d!==day&&isShiftMovable(draft,s2,fromDay));
    for(const s2 of otherMovable){
     const snapshot=[...draft.shifts];
     draft.shifts=draft.shifts.filter(x=>x.id!==s2.id);
     if(!explainRejection(draft,p,targetShift,{onePerDay:true,classBuffer:buf})){
      const placed=makeShiftRecord(draft,{...targetShift,id:s2.id},p,{rebalanced:true},pick);
      draft.shifts.push(placed);
      const area2=secMap.get(s2.sec);
      const vacated={...s2,id:'swap-rep-'+draft.shifts.length+'-'+depth,p:''};
      const replacement=candidates(draft,vacated,null,{onePerDay:true,classBuffer:buf})[0];
      if(replacement){
       draft.shifts.push(makeShiftRecord(draft,vacated,replacement,{rebalanced:true}));
       return true;
      }
      if(area2&&tryResolveGapBySwap(draft,secMap,area2,s2.d,{a:s2.a,b:s2.b,lack:1},lengths,fromDay,depth+1)){
       return true;
      }
     }
     draft.shifts=snapshot;
    }
   }

   if(why==='same_day'||why==='shift'){
    const s1=draft.shifts.find(x=>x.p===p.id&&x.d===day&&isShiftMovable(draft,x,fromDay));
    if(!s1||(s1.sec===area.name&&s1.a===pick.a&&s1.b===pick.b))continue;
    const snapshot=[...draft.shifts];
    draft.shifts=draft.shifts.filter(x=>x.id!==s1.id);
    if(!explainRejection(draft,p,targetShift,{onePerDay:true,classBuffer:buf})){
     draft.shifts.push(makeShiftRecord(draft,{...targetShift,id:s1.id},p,{rebalanced:true},pick));
     const vacated1={...s1,id:'swap-band-'+draft.shifts.length+'-'+depth,p:''};
     const rep=candidates(draft,vacated1,null,{onePerDay:true,classBuffer:buf})[0];
     if(rep){
      draft.shifts.push(makeShiftRecord(draft,vacated1,rep,{rebalanced:true}));
      return true;
     }
     const area1=secMap.get(s1.sec);
     if(area1&&tryResolveGapBySwap(draft,secMap,area1,day,{a:s1.a,b:s1.b,lack:1},lengths,fromDay,depth+1)){
      return true;
     }
    }
    draft.shifts=snapshot;
   }
  }
 }
 return false;
}

function runSwapPass(draft,sections,tasks,fromDay,stats){
 const secMap=new Map(sections.map(s=>[s.name,s]));
 const lengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))].sort((a,b)=>b-a);
 let improved=true,guards=0;
 while(improved&&guards<40&&draft.shifts.length<300){
  improved=false;guards++;
  for(const {area,d} of tasks){
   const gaps=shortages(draft,area,d);
   for(const gap of gaps){
    if(tryResolveGapBySwap(draft,secMap,area,d,gap,lengths,fromDay,0)){
     stats.rebalanced++;
     improved=true;
     break;
    }
   }
   if(improved)break;
  }
 }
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
 if(counts.class+counts.buffer)labels.push(`${counts.class+counts.buffer} con ocupación fija`);
 if(counts.time_off)labels.push(`${counts.time_off} con permiso`);
 if(counts.maxH+counts.maxD)labels.push(`${counts.maxH+counts.maxD} al límite de horas/días`);
 if(counts.length)labels.push(`${counts.length} sin duración compatible`);
 return labels.join(' · ')||(skilled.length?'Sin combinación válida sin romper reglas':'Sin personal capacitado en esta sección');
}

export function dailyPlan(state,sections,day,opts={}){
 const draft={...state,shifts:state.shifts.map(t=>({...t}))},plan=[];
 const tasks=orderSectionDays(draft,sections,day).filter(t=>t.d===day);
 fillTasks(draft,tasks,plan,{onePerDay:true,primaryOnly:true},{});
 fillTasks(draft,tasks,plan,{onePerDay:true,primaryOnly:false},{});
 if(opts.allowExceptions){
  const allowExtraH=Number(state.exceptionMaxExtraH??4);
  if(allowExtraH>0||state.exceptionAllowExtraDay||state.exceptionAllowLength!==false){
   fillTasks(draft,tasks,plan,{
    onePerDay:true,
    primaryOnly:false,
    allowExtraH,
    allowExtraDay:Boolean(state.exceptionAllowExtraDay),
    allowAnyLength:state.exceptionAllowLength!==false
   },{});
  }
 }
 return plan;
}

export function explainWeeklyPlan(state,sections,options={}){
 const {
  mode='fill', // 'fill' | 'rebalance'
  fromDay=0,
  allowExceptions=false
 }=options;
 const draft={...state,shifts:state.shifts.map(t=>({...t}))};
 const plan=[];
 const stats={
  mode,
  specialists:0,
  backups:0,
  rebalanced:0,
  removedInvalid:0,
  exceptions:0,
  bufferProtected:0,
  classBuffer:Number(state.classBuffer||0)
 };

 if(mode==='rebalance'){
  repairAndReclaim(draft,sections,fromDay,stats);
 }

 const tasks=orderSectionDays(draft,sections,fromDay);

 // Nivel 1: Specialists first across most-constrained section-days, then cross-trained backups.
 fillTasks(draft,tasks,plan,{onePerDay:true,primaryOnly:true},stats);
 fillTasks(draft,tasks,plan,{onePerDay:true,primaryOnly:false},stats);

 // Nivel 2: Multi-person day-off & band swap search when in rebalance mode.
 if(mode==='rebalance'){
  runSwapPass(draft,sections,tasks,fromDay,stats);
  // Second clean fill pass in case swaps opened clean slots.
  fillTasks(draft,tasks,plan,{onePerDay:true,primaryOnly:true},stats);
  fillTasks(draft,tasks,plan,{onePerDay:true,primaryOnly:false},stats);
 }

 // Nivel 3: Controlled exceptions with explicit warning tags when requested.
 if(allowExceptions){
  const allowExtraH=Number(state.exceptionMaxExtraH??4);
  const allowExtraDay=Boolean(state.exceptionAllowExtraDay);
  const allowAnyLength=state.exceptionAllowLength!==false;
  if(allowExtraH>0||allowExtraDay||allowAnyLength){
   const excPrimary={onePerDay:true,primaryOnly:true,allowExtraH,allowExtraDay,allowAnyLength};
   const excAny={onePerDay:true,primaryOnly:false,allowExtraH,allowExtraDay,allowAnyLength};
   extendAdjacentShifts(draft,tasks,plan,excPrimary,stats,mode==='rebalance');
   fillTasks(draft,tasks,plan,excPrimary,stats);
   extendAdjacentShifts(draft,tasks,plan,excAny,stats,mode==='rebalance');
   fillTasks(draft,tasks,plan,excAny,stats);
  }
 }

 const lengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))].sort((a,b)=>b-a);
 const uncovered=[];
 for(let d=0;d<7;d++){
  for(const area of orderSections(draft,sections).filter(s=>s.days.includes(d))){
   for(const gap of shortages(draft,area,d)){
    uncovered.push({d,sec:area.name,a:gap.a,b:gap.b,lack:gap.lack||1,summary:summarizeUncovered(draft,area,d,gap,lengths)});
   }
  }
 }

 return {
  plan,
  nextShifts:draft.shifts,
  uncovered,
  stats
 };
}

export function weeklyPlan(state,sections,options={}){
 return explainWeeklyPlan(state,sections,options).plan;
}
