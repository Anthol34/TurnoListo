import {candidates,sectionSlots} from './week.js';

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
 const classEnds=draft.classes.concat(draft.shifts).filter(t=>t.d===day&&t.b>gap.a&&t.b<gap.b).map(t=>t.b);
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
function fillDay(draft,sections,day,plan,opts){
 const lengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))].sort((a,b)=>b-a);
 for(const area of orderSections(draft,sections).filter(s=>s.days.includes(day))){
 while(draft.shifts.length<150){
 let next;
 for(const gap of shortages(draft,area,day)){
  for(const pick of gapCandidates(draft,area,day,gap,lengths)){
   const t={id:'draft-'+plan.length,d:day,sec:area.name,a:pick.a,b:pick.b};
   const person=candidates(draft,t,null,opts)[0];
   if(person){next={...t,p:person.id};break}
  }
  if(next)break;
 }
 if(!next)break;draft.shifts.push(next);plan.push(next);
 }}
}
export function dailyPlan(state,sections,day){
 const draft={...state,shifts:[...state.shifts]},plan=[];
 fillDay(draft,sections,day,plan,{onePerDay:true,primaryOnly:true});
 fillDay(draft,sections,day,plan,{onePerDay:true,primaryOnly:false});
 return plan;
}
export function weeklyPlan(state,sections){
 const draft={...state,shifts:[...state.shifts]},plan=[];
 // Pass 1 reserves primary specialists across the full week before using cross-trained backups.
 for(let d=0;d<7;d++)fillDay(draft,sections,d,plan,{onePerDay:true,primaryOnly:true});
 for(let d=0;d<7;d++)fillDay(draft,sections,d,plan,{onePerDay:true,primaryOnly:false});
 return plan;
}
