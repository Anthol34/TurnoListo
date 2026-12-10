// Read a timetable with day columns and regularly spaced time rows.
const fail=message=>{throw Error(message)};
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
function boundaries(pixels,w,h,vertical){
 const length=vertical?w:h, cross=vertical?h:w,step=vertical?1:w;
 const peaks=[];let previous=-10;
 for(let n=3;n<length-3;n++){
 let count=0,total=0;
 for(let i=0;i<cross;i+=2){const j=vertical?i*w+n:n*w+i;total++;
 if(pixels[j]<244 && pixels[j]+7<Math.max(pixels[j-3*step],pixels[j+3*step]))count++}
 const score=count/total;
 if(score<(vertical?.48:.32))continue;
 if(n-previous>4)peaks.push({n,score});else if(score>peaks.at(-1).score)peaks[peaks.length-1]={n,score};
 previous=n;
 }return peaks.map(p=>p.n);
}
function readGrid(canvas){
 const {width:w,height:h}=canvas,rgba=canvas.getContext('2d').getImageData(0,0,w,h).data;
 const gray=new Uint8Array(w*h);for(let i=0;i<gray.length;i++)gray[i]=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4;
 const x=boundaries(gray,w,h,true),ys=boundaries(gray,w,h,false);
 if(x.length<4||x.length>9||ys.length<5)fail('No se distingue la cuadrícula. Usa una captura recta con los días y las horas completos.');
 const gaps=ys.slice(1).map((v,i)=>v-ys[i]),pitch=median(gaps);
 // Select the longest regular run, bridging occasional lines hidden by merged cells.
 let best=[];
 for(let i=0;i<ys.length;i++){const seq=[ys[i]];let actual=1;
 for(let j=i+1;j<ys.length;j++){const diff=ys[j]-seq.at(-1),steps=Math.round(diff/pitch);
 if(steps<1)continue;if(steps>3||Math.abs(diff-steps*pitch)>pitch*.12)break;
 const prev=seq.at(-1);for(let k=1;k<=steps;k++)seq.push(Math.round(prev+k*diff/steps));actual++}
 if(actual>=4&&seq.length>best.length)best=seq}
 if(best.length<4)fail('No se pudieron identificar las filas horarias.');
 const y=best,header=ys.filter(v=>v<y[0]-5).at(-1);if(header==null)fail('Incluye los encabezados de los días en la captura.');
 return {x,y,header,gray,w};
}
function strip(canvas,rects){
 const c=document.createElement('canvas');c.width=480;c.height=rects.length*64;
 const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
 rects.forEach(([x,y,w,h],i)=>{const scale=Math.min(440/w,58/h);ctx.drawImage(canvas,x,y,w,h,16,i*64+(64-h*scale)/2,w*scale,h*scale)});
 return c;
}
async function labels(worker,canvas,rects){
 const {data}=await worker.recognize(strip(canvas,rects));const result=rects.map(()=> '');
 for(const line of data.lines||[]){const i=Math.floor((line.bbox.y0+line.bbox.y1)/128);if(i>=0&&i<result.length)result[i]+=' '+line.text.trim()}
 return result;
}
function axisTimes(lines){
 const samples=lines.map((line,i)=>{const m=[...line.matchAll(/(\d{1,2})\s*[:.]\s*(\d{2})/g)].map(v=>Number(v[1])*60+Number(v[2]));
 return m.length===2?{i,start:m[0],step:m[1]-m[0]}:null}).filter(x=>x&&[15,30,45,60,90,120].includes(x.step));
 const votes=new Map();for(const s of samples){const k=[s.start-s.i*s.step,s.step].join(',');votes.set(k,(votes.get(k)||0)+1)}
 const win=[...votes].sort((a,b)=>b[1]-a[1])[0];if(!win||win[1]<Math.max(2,Math.ceil(lines.length*.45)))fail('No se pudieron confirmar las horas del margen izquierdo.');
 const [start,step]=win[0].split(',').map(Number);if(start<0||start+step*lines.length>1440)fail('Las horas detectadas están fuera de rango.');return {start,step};
}
function axisDays(lines){
 const names=['lu','ma','mi','ju','vi','sa','do'];const offsets=lines.flatMap((s,i)=>{const prefix=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'').slice(0,2);const d=names.indexOf(prefix);return d<0?[]:[d-i]});
 if(offsets.length<Math.ceil(lines.length*.6)||new Set(offsets).size!==1||offsets[0]<0||offsets[0]+lines.length>7)fail('No se pudieron confirmar los días de las columnas.');
 return offsets[0];
}
function filledBlocks({x,y,gray,w},first,{start,step}){
 const blocks=[];
 for(let d=1;d<x.length-1;d++){const left=x[d]+5,right=x[d+1]-5;let begin=0;
 for(let r=1;r<y.length;r++){
 let edge=0;for(let i=left;i<right;i+=2){let hit=false;for(let k=-2;k<=2;k++){const j=(y[r]+k)*w+i;if(gray[j]+7<Math.max(gray[j-3*w],gray[j+3*w]))hit=true}if(hit)edge++}
 if(r<y.length-1&&2*edge/(right-left)<.55)continue;
 let ink=0;for(let j=y[begin]+4;j<y[r]-3;j++)for(let i=left;i<right;i++){if(gray[j*w+i]<145)ink++}
 if(ink>Math.max(12,(right-left)*(y[r]-y[begin])*.0018)){
 const a=(start+begin*step)/60,b=(start+r*step)/60,day=first+d-1,last=blocks.at(-1);
 if(last?.d===day&&last.b===a)last.b=b;else blocks.push({d:day,a,b});
 }begin=r;
 }}
 return blocks;
}
let loading;
function engine(){
 if(!loading)loading=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/vendor/ocr/tesseract.min.js';s.onload=resolve;s.onerror=()=>{loading=null;reject(Error('No se pudo cargar el lector. Inténtalo otra vez.'))};document.head.append(s)});return loading;
}
export async function scanGrid(image,report=()=>{}){
 let worker,timer,stopped=false;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('El lector tardó demasiado. Puedes volver a escanear la captura guardada.')),90000)});
 try{return await Promise.race([run(),timeout])}finally{stopped=true;clearTimeout(timer);if(worker)await worker.terminate()}
 async function run(){
 report('Detectando la cuadrícula…');
 await image.decode();const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
 const c=document.createElement('canvas');c.width=Math.round(image.naturalWidth*scale);c.height=Math.round(image.naturalHeight*scale);c.getContext('2d').drawImage(image,0,0,c.width,c.height);
 const grid=readGrid(c),{x,y,header}=grid;
 report('Cargando el lector en tu dispositivo…');await engine();if(stopped)return;
 const loaded=await window.Tesseract.createWorker('eng',1,{workerPath:'/vendor/ocr/worker.min.js',corePath:location.origin+'/vendor/ocr/tesseract-core-lstm.wasm.js',langPath:location.origin+'/vendor/ocr',logger:m=>{if(!stopped&&m.status==='loading language traineddata')report('Cargando los datos del lector · '+Math.round(m.progress*100)+' %')}});
 if(stopped){await loaded.terminate();return}worker=loaded;report('Reconociendo las horas…');await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:'0123456789:-.'});
 const times=axisTimes(await labels(worker,c,y.slice(1).map((b,i)=>[x[0]+3,y[i]+3,x[1]-x[0]-6,b-y[i]-6])));
 report('Leyendo los días de la semana…');await worker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzáéíóúÁÉÍÓÚ'});
 const first=axisDays(await labels(worker,c,x.slice(2).map((b,i)=>[x[i+1]+3,header+2,b-x[i+1]-6,y[0]-header-4])));
 const blocks=filledBlocks(grid,first,times);if(!blocks.length)fail('No se detectaron clases legibles. Conserva tus franjas o prueba otra captura.');return blocks;
 }
}
