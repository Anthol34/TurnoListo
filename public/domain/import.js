import {days,isLocalWorkShift,defaultCreditH} from './week.js';

export const kfcSectionPresets=[
 {
  name:'Caja',relay:false,days:[0,1,2,3,4,5,6],color:'#0f766e',
  slots:[{a:10,b:11.5,min:1},{a:11.5,b:21,min:3},{a:21,b:22.5,min:1}],
  weekendSlots:[{a:10,b:12,min:2},{a:12,b:21,min:5},{a:21,b:22.5,min:2}],
  templates:[{name:'Mañana PT',a:10,b:14},{name:'Media mañana',a:11.5,b:15.5},{name:'Tarde PT',a:15.5,b:19.5},{name:'Noche PT',a:18,b:22},{name:'Finde 8h',a:13,b:21}]
 },
 {
  name:'Anfitriona',relay:false,days:[0,1,2,3,4,5,6],color:'#0369a1',
  slots:[{a:12,b:18,min:1}],
  weekendSlots:[{a:12,b:20,min:1}],
  templates:[{name:'75% Entre semana',a:12,b:18},{name:'75% Finde',a:13,b:19},{name:'PT 4h',a:12,b:16}]
 },
 {
  name:'Cocina',relay:true,days:[0,1,2,3,4,5,6],color:'#b45309',
  slots:[{a:7,b:10,min:1},{a:10,b:18,min:2},{a:19,b:23,min:1}],
  weekendSlots:[{a:7,b:15,min:2},{a:15,b:22,min:2}],
  templates:[{name:'Apertura',a:7,b:15},{name:'Intermedio',a:10,b:18},{name:'Intermedio tarde',a:11,b:19},{name:'Cierre',a:15,b:23},{name:'Cierre Dom',a:14,b:22},{name:'Refuerzo noche',a:19,b:23}]
 },
 {
  name:'Barra',relay:false,days:[0,1,2,3,4,5,6],color:'#7e22ce',
  slots:[{a:18.5,b:23,min:1}],
  weekendSlots:[{a:13,b:22,min:2}],
  templates:[{name:'Cierre Lun–Jue',a:18.5,b:23.5},{name:'Noche',a:19,b:23},{name:'Finde tarde',a:14,b:22},{name:'Finde cierre',a:15,b:23}]
 },
 {
  name:'Apoyo',relay:true,days:[0,1,2,3,4,5,6],color:'#15803d',
  slots:[{a:9,b:17,min:1}],
  weekendSlots:[{a:9,b:17,min:1}],
  templates:[{name:'Apertura',a:7,b:15},{name:'Normal',a:9,b:17}]
 },
 {
  name:'Heladería',relay:true,days:[0,1,2,3,4,5,6],color:'#be123c',
  slots:[{a:10,b:21,min:1}],
  weekendSlots:[{a:10,b:22,min:2}],
  templates:[{name:'Mañana FT',a:10,b:18},{name:'Tarde FT',a:14,b:22},{name:'BODEGA Mié',a:9,b:17},{name:'Finde PT',a:13,b:17}]
 }
];

function buildBandsFromDays(shifts,dayIndexes){
 const steps=[];
 for(let h=6;h<24;h+=0.5){
  const counts=dayIndexes.map(d=>{
   const onDay=shifts.filter(t=>t.d===d&&t.a<=h&&t.b>h);
   return new Set(onDay.map(t=>t.p)).size;
  });
  const activeCounts=counts.filter(c=>c>0).sort((a,b)=>a-b);
  if(!activeCounts.length)continue;
  // Median active coverage across days in that group avoids 1-day spikes or empty days flattening the curve.
  const min=activeCounts[Math.floor((activeCounts.length-1)/2)];
  if(min>0)steps.push({a:h,b:h+0.5,min});
 }
 const merged=[];
 for(const st of steps){
  const last=merged.at(-1);
  if(last&&last.b===st.a&&last.min===st.min)last.b=st.b;
  else merged.push({...st});
 }
 return merged;
}

export function inferSectionsFromWeek(state,existingSections=[]){
 const out=[];
 for(const sec of existingSections){
  const secShifts=state.shifts.filter(t=>t.sec===sec.name&&isLocalWorkShift(t));
  if(!secShifts.length){
   out.push(sec);
   continue;
  }
  const activeDays=days.map((_,d)=>d).filter(d=>secShifts.some(t=>t.d===d));
  const wdDays=activeDays.filter(d=>d<4);
  const weDays=activeDays.filter(d=>d>=4);
  let slots=buildBandsFromDays(secShifts,wdDays.length?wdDays:activeDays);
  let weekendSlots=weDays.length?buildBandsFromDays(secShifts,weDays):[];
  if(!slots.length&&weekendSlots.length){slots=weekendSlots;weekendSlots=[]}
  if(!slots.length)slots=[{a:sec.a??12,b:sec.b??16,min:sec.min??1}];

  // Extract up to 6 most recurring shift windows for templates.
  const freq=new Map();
  for(const t of secShifts){
   const k=`${t.a}|${t.b}`;
   freq.set(k,{a:Number(t.a),b:Number(t.b),n:(freq.get(k)?.n||0)+1});
  }
  const templates=[...freq.values()]
   .sort((x,y)=>y.n-x.n||x.a-y.a)
   .slice(0,6)
   .map((tp,i)=>({
    name:tp.a<=8?'Apertura':tp.b>=22?'Cierre':tp.a>=18?'Refuerzo':tp.b-tp.a>=7.5?'Jornada '+(i+1):'Turno '+(i+1),
    a:tp.a,
    b:tp.b
   }));

  const isRelay=['cocina','heladeria','heladería','apoyo'].includes(sec.name.toLowerCase())||Boolean(sec.relay);
  const all=[...slots,...weekendSlots];
  out.push({
   ...sec,
   days:activeDays.length?activeDays:[0,1,2,3,4,5,6],
   slots,
   weekendSlots,
   templates,
   relay:isRelay,
   a:Math.min(...all.map(x=>x.a)),
   b:Math.max(...all.map(x=>x.b)),
   min:Math.max(...all.map(x=>x.min))
  });
 }
 return out;
}

const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLowerCase();

function matchSectionAlias(rawToken,sectionsList,fallbackSec){
 const k=norm(rawToken).replace(/[^a-z0-9]/g,'');
 if(!k)return {sec:fallbackSec,note:'',kind:'shift'};
 if(k==='bdg'||k==='bodega')return {sec:fallbackSec,note:'BODEGA',kind:'shift'};
 if(/^k\d+$/.test(k))return {sec:fallbackSec,note:rawToken.trim().toUpperCase(),kind:'otro_local'};
 const aliases={
  caj:'Caja',caja:'Caja',cajeros:'Caja',
  coc:'Cocina',cocina:'Cocina',
  bar:'Barra',barra:'Barra',barreros:'Barra',
  anf:'Anfitriona',anfitriona:'Anfitriona',anfitriones:'Anfitriona',
  apy:'Apoyo',apoyo:'Apoyo',
  hel:'Heladería',heladeria:'Heladería',heladores:'Heladería'
 };
 const target=aliases[k]||rawToken.trim();
 const hit=sectionsList.find(s=>norm(s.name)===norm(target)||norm(s.name).startsWith(norm(target)));
 if(hit)return {sec:hit.name,note:'',kind:'shift'};
 return {sec:fallbackSec,note:rawToken.trim().slice(0,24),kind:'shift'};
}

function parseClockToken(str){
 const m=String(str).trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
 if(!m)return null;
 const h=Number(m[1]),min=Number(m[2]||0);
 if(h>24||(h===24&&min>0)||(min!==0&&min!==30))return null;
 return h+min/60;
}

export function parseScheduleCell(rawCell,person,dayIdx,sectionsList){
 const txt=String(rawCell||'').replace(/\u00A0/g,' ').trim();
 if(!txt)return [];
 const n=norm(txt);
 const home=person.skills?.[0]||sectionsList[0]?.name||'Caja';
 const cr=defaultCreditH(person.contract||'PT');
 if(n==='libre'||n==='-'||n==='—'||n==='x')return [];

 const statusMap={
  pendiente:{kind:'pendiente',creditH:0},
  vacaciones:{kind:'vacaciones',creditH:cr},
  cumpleanos:{kind:'cumpleanos',creditH:cr},
  paseo:{kind:'paseo',creditH:cr},
  permiso:{kind:'permiso',creditH:cr},
  oficina:{kind:'oficina',creditH:cr},
  tejedora:{kind:'tejedora',creditH:cr}
 };
 if(n in statusMap){
  const st=statusMap[n];
  return [{p:person.id,sec:home,d:dayIdx,a:0,b:0,kind:st.kind,...(st.kind==='pendiente'?{pending:true}:{creditH:st.creditH})}];
 }
 if(/^k\d+$/i.test(n)){
  return [{p:person.id,sec:home,d:dayIdx,a:0,b:0,kind:'otro_local',creditH:cr,note:txt.toUpperCase()}];
 }
 // Standalone section name inside another section row (e.g. Jorge Dom: "APOYO").
 if(/^[a-záéíóúñ]+$/i.test(txt)){
  const m=matchSectionAlias(txt,sectionsList,home);
  if(m.sec!==home){
   return [{p:person.id,sec:m.sec,d:dayIdx,a:0,b:0,kind:'oficina',creditH:cr,note:m.sec.toUpperCase()}];
  }
 }

 // Split shifts like "11/14/15/20" or "07-11-19-23" or "10/15/16/19".
 const compactNums=txt.replace(/\.+/g,' ').trim();
 const quad=compactNums.match(/^(\d{1,2}(?::\d{2})?)\s*[\/-]\s*(\d{1,2}(?::\d{2})?)\s*[\/-]\s*(\d{1,2}(?::\d{2})?)\s*[\/-]\s*(\d{1,2}(?::\d{2})?)(?:\s+([a-z0-9]+))?$/i);
 if(quad){
  const a1=parseClockToken(quad[1]),b1=parseClockToken(quad[2]),a2=parseClockToken(quad[3]),b2=parseClockToken(quad[4]);
  if(a1!=null&&b1!=null&&a2!=null&&b2!=null&&a1<b1&&b1<=a2&&a2<b2){
   const tag=matchSectionAlias(quad[5]||'',sectionsList,home);
   return [
    {p:person.id,sec:tag.sec,d:dayIdx,a:a1,b:b1,kind:tag.kind,...(tag.note?{note:tag.note}:{})},
    {p:person.id,sec:tag.sec,d:dayIdx,a:a2,b:b2,kind:tag.kind,...(tag.note?{note:tag.note}:{})}
   ];
  }
 }

 // Standard shift "11.........15", "11:30-15:30", "19...23 COCINA", "17:30...21:30 K14", "09...17 BODEGA".
 // Also support "/" separated explicit pair "11-14 / 15-20".
 const parts=txt.split(/\s*[,;/]\s*/).filter(Boolean);
 const out=[];
 for(const part of parts){
  const normalized=part.replace(/\.{2,}|—|–/g,'-');
  const m=normalized.match(/^(\d{1,2}(?::\d{2})?)\s*[-a]\s*(\d{1,2}(?::\d{2})?)(?:\s+(.+))?$/i);
  if(!m)continue;
  const a=parseClockToken(m[1]),b=parseClockToken(m[2]);
  if(a==null||b==null||a>=b)continue;
  const tag=matchSectionAlias(m[3]||'',sectionsList,home);
  out.push({p:person.id,sec:tag.sec,d:dayIdx,a,b,kind:tag.kind,...(tag.note?{note:tag.note}:{})});
 }
 return out;
}

export function parseExcelSchedule(text,state,sectionsList){
 const lines=String(text||'').replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n').filter(l=>l.trim());
 if(!lines.length)throw Error('Pega primero las filas copiadas desde Excel o CSV.');
 const delimiter=lines.some(l=>l.includes('\t'))?'\t':lines.some(l=>l.includes(';'))?';':',';
 const rows=lines.map(l=>l.split(delimiter).map(c=>c.trim()));

 const headerSections=new Set(sectionsList.map(s=>norm(s.name)));
 let currentSec=sectionsList[0]?.name||'Caja';
 const peopleByName=new Map(state.people.map(p=>[norm(p.name),p]));

 const shifts=[];
 const newPeople=[];
 const matchedPeople=new Set();
 const unparsed=[];

 for(let rIdx=0;rIdx<rows.length;rIdx++){
  const cells=rows[rIdx];
  const nonEmpty=cells.filter(Boolean);
  if(!nonEmpty.length)continue;
  const first=norm(cells[0]||'');

  // Detect section divider row (e.g. "COCINA", "CAJA", "ANFITRIONA") or title row ("NOVIEMBRE", "NOMINA | LUNES...").
  if(nonEmpty.length===1||cells.slice(1,8).every(c=>!c||headerSections.has(norm(c)))){
   const candidateSec=nonEmpty.length===1?norm(nonEmpty[0]):first;
   const secHit=sectionsList.find(s=>norm(s.name)===candidateSec);
   if(secHit)currentSec=secHit.name;
   continue;
  }
  if(first==='nomina'||first==='empleado'||norm(cells[1]||'').startsWith('lunes'))continue;

  const empName=cells[0]?.trim();
  if(!empName)continue;
  let person=peopleByName.get(first);
  const rawDays=cells.slice(1,8);

  if(!person){
   // Infer contract from total hours in this row.
   const temp={id:'tmp-'+rIdx,name:empName,contract:'PT',skills:[currentSec]};
   let hSum=0;
   rawDays.forEach((cell,d)=>{for(const sh of parseScheduleCell(cell,temp,d,sectionsList))hSum+=(sh.b>sh.a?sh.b-sh.a:0)});
   const contract=hSum>=34?'FT':hSum>=26?'75':'PT';
   person={id:'imp-'+rIdx+'-'+first.replace(/[^a-z0-9]/g,''),name:empName,contract,skills:[currentSec]};
   peopleByName.set(first,person);
   newPeople.push(person);
  }
  matchedPeople.add(person.id);

  for(let d=0;d<7;d++){
   const rawCell=rawDays[d]||'';
   if(!rawCell.trim())continue;
   const parsed=parseScheduleCell(rawCell,person,d,sectionsList);
   if(!parsed.length&&norm(rawCell)!=='libre'&&rawCell.trim()!=='-'&&rawCell.trim()!=='—'){
    unparsed.push(`${person.name} (${days[d].slice(0,3)}): "${rawCell}"`);
   }
   for(const sh of parsed)shifts.push(sh);
  }
 }

 if(!matchedPeople.size)throw Error('No se encontraron filas de empleados válidas. Incluye la columna de nombres y las 7 columnas de lunes a domingo.');
 return {shifts,newPeople,matchedCount:matchedPeople.size,unparsed};
}
