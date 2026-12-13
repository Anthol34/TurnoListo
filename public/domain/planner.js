import {candidates} from './week.js';

// All intervals considered here remain below the configured simultaneous staffing minimum.
export function shortages(state,section,day){
 const shifts=state.shifts.filter(t=>t.sec===section.name&&t.d===day&&t.a<section.b&&section.a<t.b);
 const cuts=[...new Set([section.a,section.b,...shifts.flatMap(t=>[Math.max(section.a,t.a),Math.min(section.b,t.b)])])].sort((a,b)=>a-b);
 const runs=[];
 for(let i=0;i<cuts.length-1;i++){
 const a=cuts[i],b=cuts[i+1],lack=section.min-shifts.filter(t=>t.a<=a&&a<t.b).length;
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
function fillDay(draft,sections,day,plan,opts){
 const lengths=[...new Set(Object.values(draft.rules).flatMap(rule=>rule.lengths))].sort((a,b)=>b-a);
 for(const area of orderSections(draft,sections).filter(s=>s.days.includes(day))){
 while(draft.shifts.length<150){
 let next;
 for(const gap of shortages(draft,area,day)){
 // Try availability boundaries as well as the beginning of the gap.
 const starts=[...new Set([gap.a,...draft.classes.concat(draft.shifts).filter(t=>t.d===day&&t.b>gap.a&&t.b<gap.b).map(t=>t.b)])].sort((a,b)=>a-b);
 for(const a of starts){for(const length of lengths){
 const b=a+length;if(b>gap.b)continue;
 const t={id:'draft-'+plan.length,d:day,sec:area.name,a,b};
 const person=candidates(draft,t,null,opts)[0];if(person){next={...t,p:person.id};break}
 }if(next)break}if(next)break}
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
