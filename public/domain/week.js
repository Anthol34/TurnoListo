export const days=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export const stations=['Cajeros','Barreros','Cocina','Apoyo','Heladores'];
export const clock=n=>[Math.floor(n),Math.round((n%1)*60)].map(v=>String(v).padStart(2,'0')).join(':');
export function hour(t){const [h,m]=t.split(':').map(Number);return h+m/60}
export const hours=(s,p)=>s.shifts.filter(t=>t.p===p).reduce((n,t)=>n+t.b-t.a,0);
export const overlaps=(a,b)=>a.d===b.d && a.a<b.b && b.a<a.b;
export function candidates(s,t,r){
 return s.people.filter(p=>{
 const work=s.shifts.filter(x=>x.p===p.id && x.id!==t.id),rule=s.rules[p.contract];
 const leaves=s.requests.filter(q=>q.owner===p.id&&q.state==='accepted').map(q=>s.shifts.find(x=>x.id===q.id));
 return !(s.time_off||[]).some(x=>x.p===p.id&&x.d===t.d) && p.id!==t.p && !r?.declined.includes(p.id) && p.skills.includes(t.sec) && ![...work,...s.classes.filter(x=>x.p===p.id),...leaves].some(x=>overlaps(x,t)) && hours(s,p.id)+t.b-t.a<=rule.maxH && new Set([...work,t].map(x=>x.d)).size<=rule.maxD && rule.lengths.includes(t.b-t.a);
 }).sort((a,b)=>hours(s,a.id)-hours(s,b.id)||a.name.localeCompare(b.name));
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