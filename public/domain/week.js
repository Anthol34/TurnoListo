export const days=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export const stations=['Cajeros','Barreros','Cocina','Apoyo','Heladores'];
export const commitmentKinds={
 class:'Clase',
 job:'Otro trabajo',
 personal:'Personal / Familiar',
 unavailable:'No disponible fijo'
};
export const commitmentLabel=c=>c?.label||commitmentKinds[c?.kind]||'Clase';
export const clock=n=>[Math.floor(n),Math.round((n%1)*60)].map(v=>String(v).padStart(2,'0')).join(':');
export function hour(t){const [h,m]=t.split(':').map(Number);return h+m/60}
export const shiftLabel=t=>t.pending?'PENDIENTE':`${clock(t.a)}–${clock(t.b)}${t.note?' · '+t.note:''}`;
export const hours=(s,p)=>s.shifts.filter(t=>t.p===p&&!t.pending).reduce((n,t)=>n+t.b-t.a,0);
export const overlaps=(a,b)=>a.d===b.d&&!a.pending&&!b.pending&&a.a<b.b&&b.a<a.b;
export const sameDayConflict=(a,b)=>a.d===b.d&&(Boolean(a.pending)||Boolean(b.pending)||(a.a<b.b&&b.a<a.b));
export const classOverlaps=(c,t,buf=0)=>!t.pending&&c.d===t.d&&(c.a-buf)<t.b&&t.a<(c.b+buf);
export const blocksCommitment=(c,t,buf=0)=>{
 if(c.d!==t.d)return false;
 if(t.pending)return c.a<=0&&c.b>=24;
 const margin=(c.kind||'class')==='unavailable'?0:buf;
 return (c.a-margin)<t.b&&t.a<(c.b+margin);
};
export const blocksTimeOff=(s,pid,slot)=>(s.time_off||[]).some(x=>
 x.p===pid&&x.d===slot.d&&(x.a==null||(!slot.pending&&Number(x.a)<slot.b&&slot.a<Number(x.b)))
);
export const ruleOf=(s,c)=>s.rules?.[c]||{minH:30,maxH:30,minD:4,maxD:5,lengths:[4,5,6,8]};

function normalizeSlots(list,fallback){
 const raw=Array.isArray(list)&&list.length?list:fallback;
 return raw.map(x=>({a:Number(x.a),b:Number(x.b),min:Number(x.min)})).sort((x,y)=>x.a-y.a);
}
export function sectionSlots(z,day=null){
 const fallback=[{a:z?.a??12,b:z?.b??16,min:z?.min??1}];
 if(day!=null&&day>=4&&Array.isArray(z?.weekendSlots)&&z.weekendSlots.length){
  return normalizeSlots(z.weekendSlots,fallback);
 }
 return normalizeSlots(z?.slots,fallback);
}
export function sectionTemplates(z){
 if(!Array.isArray(z?.templates))return [];
 return z.templates
  .filter(tp=>tp&&Number(tp.a)<Number(tp.b))
  .map(tp=>({name:String(tp.name||'Turno').trim(),a:Number(tp.a),b:Number(tp.b)}))
  .sort((x,y)=>x.a-y.a||(y.b-y.a)-(x.b-x.a));
}

export function explainRejection(s,p,t,opts={}){
 const {
  onePerDay=false,
  primaryOnly=false,
  classBuffer=Number(s.classBuffer||0),
  allowExtraH=0,
  allowExtraDay=false,
  allowAnyLength=false
 }=opts;
 if(p.id===t.p)return 'same_person';
 if(primaryOnly?p.skills[0]!==t.sec:!p.skills.includes(t.sec))return 'skill';
 if(blocksTimeOff(s,p.id,t))return 'time_off';
 const work=s.shifts.filter(x=>x.p===p.id&&x.id!==t.id);
 if(onePerDay&&work.some(x=>x.d===t.d))return 'same_day';
 const leaves=(s.requests||[]).filter(q=>q.owner===p.id&&q.state==='accepted').map(q=>s.shifts.find(x=>x.id===q.id)).filter(Boolean);
 if([...work,...leaves].some(x=>sameDayConflict(x,t)))return 'shift';
 const classes=s.classes.filter(x=>x.p===p.id);
 if(classes.some(c=>blocksCommitment(c,t,0)))return 'class';
 if(!t.pending&&classBuffer>0&&classes.some(c=>blocksCommitment(c,t,classBuffer)))return 'buffer';
 if(t.pending)return null;
 const rule=ruleOf(s,p.contract),dur=t.b-t.a;
 const h=work.filter(x=>!x.pending).reduce((n,x)=>n+x.b-x.a,0);
 const maxH=rule.maxH+(Number(allowExtraH)||0);
 const maxD=Math.min(7,rule.maxD+(allowExtraDay?1:0));
 if(h+dur>maxH)return 'maxH';
 if(new Set([...work,t].map(x=>x.d)).size>maxD)return 'maxD';
 const validAnyLen=allowAnyLength&&dur>=3.5&&dur<=10&&(dur*2)%1===0;
 if(!rule.lengths.includes(dur)&&!validAnyLen)return 'length';
 return null;
}

export function describeException(s,p,t){
 if(t.pending)return [];
 const work=s.shifts.filter(x=>x.p===p.id&&x.id!==t.id);
 const rule=ruleOf(s,p.contract),dur=t.b-t.a;
 const h=work.filter(x=>!x.pending).reduce((n,x)=>n+x.b-x.a,0)+dur;
 const d=new Set([...work,t].map(x=>x.d)).size;
 const tags=[];
 if(h>rule.maxH)tags.push(`+${h-rule.maxH} h extra (${h}/${rule.maxH} h)`);
 if(d>rule.maxD)tags.push(`${d}/${rule.maxD} días`);
 if(!rule.lengths.includes(dur))tags.push(`turno de ${dur} h`);
 return tags;
}

export function candidates(s,t,r,opts={}){
 const {
  onePerDay=false,
  primaryOnly=false,
  classBuffer=Number(s.classBuffer||0),
  allowExtraH=0,
  allowExtraDay=false,
  allowAnyLength=false
 }=opts;
 const primaryCounts=new Map();
 for(const p of s.people)if(p.skills[0])primaryCounts.set(p.skills[0],(primaryCounts.get(p.skills[0])||0)+1);
 const dur=t.pending?0:(t.b-t.a);
 const ranked=[];
 for(const p of s.people){
  if(r?.declined.includes(p.id))continue;
  if(explainRejection(s,p,t,{onePerDay,primaryOnly,classBuffer,allowExtraH,allowExtraDay,allowAnyLength}))continue;
  const work=s.shifts.filter(x=>x.p===p.id&&x.id!==t.id);
  const sameDay=work.some(x=>x.d===t.d);
  const rule=ruleOf(s,p.contract),h=work.filter(x=>!x.pending).reduce((n,x)=>n+x.b-x.a,0);
  const usedDays=new Set([...work,t].map(x=>x.d)).size;
  const extraH=Math.max(0,(h+dur)-rule.maxH);
  const extraD=Math.max(0,usedDays-rule.maxD);
  const oddLen=!t.pending&&!rule.lengths.includes(dur)?1:0;
  const excPenalty=(extraH>0?10+extraH:0)+(extraD>0?25:0)+(oddLen?8:0);
  ranked.push({
   p,
   excPenalty,
   sameDay:sameDay?1:0,
   secondary:p.skills[0]===t.sec?0:1,
   belowMin:h<rule.minH?0:1,
   ratio:h/(rule.maxH||40),
   homePool:primaryCounts.get(p.skills[0])||0,
   h
  });
 }
 return ranked.sort((a,b)=>
  a.excPenalty-b.excPenalty||
  a.sameDay-b.sameDay||
  a.secondary-b.secondary||
  a.belowMin-b.belowMin||
  a.ratio-b.ratio||
  (a.secondary?b.homePool-a.homePool:0)||
  a.h-b.h||
  a.p.name.localeCompare(b.p.name,'es')
 ).map(x=>x.p);
}

export function parseClasses(csv){
 const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const head=(lines.shift()||'').trim().toLowerCase();
 if(head!=='dia,inicio,fin'&&head!=='dia,inicio,fin,tipo,etiqueta')throw Error('La cabecera debe ser dia,inicio,fin (opcional: ,tipo,etiqueta)');
 const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 return lines.filter(l=>l.trim()).map((line,i)=>{
  const [day,start,end,rawKind='',rawLabel='',...extra]=line.split(',').map(x=>x.trim());
  const d=days.findIndex(x=>norm(x)===norm(day));
  const valid=t=>/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(t);
  if(extra.length||d<0||!valid(start)||!valid(end)||hour(start)>=hour(end))throw Error('Revisa la fila '+(i+2));
  const kind=rawKind in commitmentKinds?rawKind:'class';
  return {d,a:hour(start),b:hour(end),kind,...(rawLabel?{label:rawLabel.slice(0,40)}:{})};
 });
}
