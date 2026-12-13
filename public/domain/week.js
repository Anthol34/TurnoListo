export const days=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export const stations=['Cajeros','Barreros','Cocina','Apoyo','Heladores'];
export const clock=n=>[Math.floor(n),Math.round((n%1)*60)].map(v=>String(v).padStart(2,'0')).join(':');
export function hour(t){const [h,m]=t.split(':').map(Number);return h+m/60}
export const hours=(s,p)=>s.shifts.filter(t=>t.p===p).reduce((n,t)=>n+t.b-t.a,0);
export const overlaps=(a,b)=>a.d===b.d && a.a<b.b && b.a<a.b;
export const classOverlaps=(c,t,buf=0)=>c.d===t.d && (c.a-buf)<t.b && t.a<(c.b+buf);
export const blocksTimeOff=(s,pid,slot)=>(s.time_off||[]).some(x=>x.p===pid&&x.d===slot.d&&(x.a==null||(Number(x.a)<slot.b&&slot.a<Number(x.b))));
export const ruleOf=(s,c)=>s.rules?.[c]||{minH:30,maxH:30,minD:4,maxD:5,lengths:[4,5,6,8]};
export const sectionSlots=z=>(Array.isArray(z?.slots)&&z.slots.length?z.slots:[{a:z?.a??12,b:z?.b??16,min:z?.min??1}]).map(x=>({a:Number(x.a),b:Number(x.b),min:Number(x.min)})).sort((x,y)=>x.a-y.a);

export function explainRejection(s,p,t,opts={}){
 const {onePerDay=false,primaryOnly=false,classBuffer=Number(s.classBuffer||0)}=opts;
 if(p.id===t.p)return 'same_person';
 if(primaryOnly?p.skills[0]!==t.sec:!p.skills.includes(t.sec))return 'skill';
 if(blocksTimeOff(s,p.id,t))return 'time_off';
 const work=s.shifts.filter(x=>x.p===p.id && x.id!==t.id);
 if(onePerDay&&work.some(x=>x.d===t.d))return 'same_day';
 const leaves=s.requests.filter(q=>q.owner===p.id&&q.state==='accepted').map(q=>s.shifts.find(x=>x.id===q.id)).filter(Boolean);
 if([...work,...leaves].some(x=>overlaps(x,t)))return 'shift';
 const classes=s.classes.filter(x=>x.p===p.id);
 if(classes.some(c=>overlaps(c,t)))return 'class';
 if(classBuffer>0&&classes.some(c=>classOverlaps(c,t,classBuffer)))return 'buffer';
 const rule=ruleOf(s,p.contract),dur=t.b-t.a,h=work.reduce((n,x)=>n+x.b-x.a,0);
 if(h+dur>rule.maxH)return 'maxH';
 if(new Set([...work,t].map(x=>x.d)).size>rule.maxD)return 'maxD';
 if(!rule.lengths.includes(dur))return 'length';
 return null;
}

export function candidates(s,t,r,opts={}){
 const {onePerDay=false,primaryOnly=false,classBuffer=Number(s.classBuffer||0)}=opts;
 const primaryCounts=new Map();
 for(const p of s.people)if(p.skills[0])primaryCounts.set(p.skills[0],(primaryCounts.get(p.skills[0])||0)+1);
 const dur=t.b-t.a;
 const ranked=[];
 for(const p of s.people){
  if(r?.declined.includes(p.id))continue;
  if(explainRejection(s,p,t,{onePerDay,primaryOnly,classBuffer}))continue;
  const work=s.shifts.filter(x=>x.p===p.id && x.id!==t.id);
  const sameDay=work.some(x=>x.d===t.d);
  const rule=ruleOf(s,p.contract),h=work.reduce((n,x)=>n+x.b-x.a,0);
  ranked.push({
   p,
   sameDay:sameDay?1:0,
   secondary:p.skills[0]===t.sec?0:1,
   belowMin:h<rule.minH?0:1,
   ratio:h/(rule.maxH||40),
   homePool:primaryCounts.get(p.skills[0])||0,
   h
  });
 }
 return ranked.sort((a,b)=>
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
 if(lines.shift()?.trim()!=='dia,inicio,fin')throw Error('La cabecera debe ser dia,inicio,fin');
 const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 return lines.map((line,i)=>{const [day,start,end,...extra]=line.split(',').map(x=>x.trim()),d=days.findIndex(x=>norm(x)===norm(day));
 const valid=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
 if(extra.length||d<0||!valid(start)||!valid(end)||hour(start)>=hour(end))throw Error('Revisa la fila '+(i+2));
 return {d,a:hour(start),b:hour(end)}});
}
