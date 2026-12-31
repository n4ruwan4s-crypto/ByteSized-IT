// Usage: node src/render.mjs content/001.json [--silent] [--frames=1,9]
import {createCanvas,GlobalFonts} from '@napi-rs/canvas';
import fs from 'fs'; import {spawn,execFileSync} from 'child_process';
const reg=(p,w,n)=>GlobalFonts.registerFromPath(`node_modules/@fontsource/${p}/files/${p}-${w}-800-normal.woff2`,n);
reg('inter','latin','IN'); reg('noto-sans-sinhala','sinhala','SI');
const args=process.argv.slice(2), silent=args.includes('--silent');
if(!fs.existsSync(args[0])){console.error(`No script file ${args[0]}. Scripts available: ${fs.readdirSync('content').join(', ')}`);process.exit(1)}
const S=JSON.parse(fs.readFileSync(args[0])); let voice=process.env.VOICE||(process.env.GEMINI_API_KEY?'Kore':'si-LK-ThiliniNeural');
let edge=voice.startsWith('si-LK');
const W=1080,H=1920,FPS=30,SR=44100,out='out'; fs.mkdirSync(out+'/tmp',{recursive:true});
const NAVY='#101827',BLUE='#2563EB',YEL='#FACC15',WHITE='#fff',GREY='#F1F5F9',GREEN='#1D7A45';

/* ---------- voice + timing ---------- */
const decode=f=>{const b=execFileSync('ffmpeg',['-v','error','-i',f,'-f','f32le','-ac','1','-ar',String(SR),'-'],{maxBuffer:1<<28});return new Float32Array(b.buffer,b.byteOffset,b.length/4).slice()};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function gemini(say,file,model){
  for(let n=1;;n++){
    const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',
      headers:{'x-goog-api-key':process.env.GEMINI_API_KEY||'','content-type':'application/json'},
      body:JSON.stringify({contents:[{role:'user',parts:[{text:say,speechMetadata:{style:'Friendly, clear Sri Lankan Sinhala tech teacher. Say English words with normal English pronunciation.'}}]}],
        generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}}})});
    if(r.ok){const d=(await r.json()).candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if(d){const b=Buffer.from(d.data,'base64');fs.writeFileSync(file,b);
        if(b.subarray(0,4).toString()==='RIFF')return decode(file);
        const raw=execFileSync('ffmpeg',['-v','error','-f','s16le','-ar','24000','-ac','1','-i',file,'-f','wav','-'],{maxBuffer:1<<28});fs.writeFileSync(file,raw);return decode(file)}}
    const msg=r.ok?'no audio returned':`${r.status} ${(await r.text()).slice(0,300)}`;
    if(n==(r.status===429?2:4)||[400,401,403,404].includes(r.status))throw new Error(msg);
    console.log('Gemini retry',n,msg);await sleep(45000);
  }
}
// cut the silence before and after the speech, and note where the pauses are
function analyse(pcm){
  const step=Math.floor(SR*.02),loud=[];
  for(let i=0;i<pcm.length;i+=step){let e=0;for(let k=i;k<i+step&&k<pcm.length;k++)e+=pcm[k]**2;loud.push(Math.sqrt(e/step))}
  const th=Math.max(...loud)*.04, first=loud.findIndex(v=>v>th), last=loud.findLastIndex(v=>v>th);
  const pauses=[];let q=-1;
  for(let i=first;i<=last;i++){if(loud[i]<=th){if(q<0)q=i}else{if(q>=0&&(i-q)*.02>=.16)pauses.push({end:(i-first)*.02,len:(i-q)*.02});q=-1}}
  return {pcm:pcm.slice(first*step,(last+1)*step),pauses};
}
const SPELL={'ByteSized IT':'බයිට් සයිස්ඩ් අයිටී','IT Tips':'අයිටී ටිප්ස්',Subscribe:'සබ්ස්ක්‍රයිබ්',Excel:'එක්සෙල්',Windows:'වින්ඩෝස්',Shortcuts:'ෂෝට්කට්ස්',Email:'ඊමේල්',Gmail:'ජීමේල්',Word:'වර්ඩ්',Ctrl:'කන්ට්‍රෝල්',Shift:'ෂිෆ්ට්',Settings:'සෙටින්ග්ස්',Signature:'සිග්නේචර්',click:'ක්ලික්',select:'සිලෙක්ට්',open:'ඕපන්',save:'සේව්',file:'ෆයිල්',File:'ෆයිල්',Slide:'ස්ලයිඩ්',slide:'ස්ලයිඩ්',Screenshot:'ස්ක්‍රීන්ෂොට්',paste:'පේස්ට්',Paste:'පේස්ට්',Copy:'කොපි'};
const spell=t=>Object.entries(SPELL).reduce((a,[k,v])=>a.replace(new RegExp(`\\b${k}\\b`,'g'),v),t);
// cut one long recording back into scenes at its longest pauses, near where each scene should end
function split(all){
  const {pcm,pauses}=analyse(all), len=pcm.length/SR, n=S.scenes.length;
  const size=S.scenes.map(s=>s.text.length), tot=size.reduce((a,b)=>a+b,0);
  let paths=[{score:0,cuts:[],k:-1}], sum=0;
  for(let b=0;b<n-1;b++){
    sum+=size[b]; const exp=len*sum/tot, next=[];
    pauses.forEach((p,k)=>{const at=p.end-p.len/2; let best;
      for(const q of paths) if(q.k<k&&at-(q.cuts.at(-1)||0)>1.2){const score=q.score+p.len*3-Math.abs(at-exp)*.3; if(!best||score>best.score)best={score,cuts:[...q.cuts,at],k}}
      if(best)next.push(best)});
    paths=next;
  }
  const best=paths.sort((a,b)=>b.score-a.score)[0]; if(!best)throw new Error('could not find the pauses between scenes');
  const edges=[0,...best.cuts,len];
  return size.map((c,i)=>{const d=edges[i+1]-edges[i], exp=len*c/tot; if(d<exp*.4||d>exp*2.2)throw new Error('scene pauses did not match the script');
    return pcm.slice(Math.floor(edges[i]*SR),Math.floor(edges[i+1]*SR))});
}
let parts,used=voice;
if(!silent&&!edge){
  const say=S.scenes.map(s=>s.text.replaceAll('Ctrl','Control')).join(' <long pause> ');
  for(const model of ['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts']){
    try{parts=split(await gemini(say,`${out}/tmp/all.wav`,model));used=`${voice} (${model})`;break}
    catch(e){console.log(`::warning::${model} failed: ${e.message.replace(/\s+/g,' ').slice(0,200)}`)}
  }
  if(!parts){console.log('::warning::Using the free Thilini voice instead of Gemini.');voice=used='si-LK-ThiliniNeural';edge=true}
}
let T=0;
for(const [i,s] of S.scenes.entries()){
  let pauses=[];
  if(!silent){
    if(edge){
      const f=`${out}/tmp/v${i}.mp3`, say=s.say||spell(s.text);
      for(let n=1;;n++){try{execFileSync('edge-tts',['--voice',voice,'--rate=+4%','--text',say,'--write-media',f],{timeout:60000});break}catch(e){if(n==3)throw e}}
      s.pcm=decode(f);
    } else s.pcm=parts[i];
    ({pcm:s.pcm,pauses}=analyse(s.pcm)); s.speak=s.pcm.length/SR; s.dur=Math.max(3.5,s.speak+.35);
  } else { s.dur=s.sec; s.speak=s.sec-.8; }
  s.at=T; T+=s.dur;
  // caption chunks of up to ~22 characters, timed by length and snapped to real pauses
  const ch=[]; let cur='';
  for(const w of s.text.split(' ')){ if(cur&&(cur+' '+w).length>22){ch.push(cur);cur=w}else cur=cur?cur+' '+w:w; if(/[,.?!]$/.test(w)){ch.push(cur);cur=''} }
  if(cur)ch.push(cur);
  // no tiny one-word captions at the end of a sentence
  for(let k=ch.length-1;k>0;k--)if(ch[k].length<=9&&!/[.?!,]$/.test(ch[k-1])&&(ch[k-1]+' '+ch[k]).length<=32)ch.splice(k-1,2,ch[k-1]+' '+ch[k]);
  const tot=ch.join('').length; let n=0;
  s.caps=ch.map((c,k)=>{let a=s.speak*n/tot; n+=c.length;
    if(k){const near=pauses.filter(p=>Math.abs(p.end-a)<(/[,.?!]$/.test(ch[k-1])?1:.35)).sort((p,q)=>Math.abs(p.end-a)-Math.abs(q.end-a))[0];if(near)a=near.end}
    return {c,a:.05+a}});
}

/* ---------- helpers ---------- */
const cv=createCanvas(W,H), x=cv.getContext('2d');
const cl=v=>Math.max(0,Math.min(1,v)), seg=(t,a,b)=>cl((t-a)/(b-a));
const eo=t=>1-(1-t)**3, eio=t=>t<.5?4*t*t*t:1-(-2*t+2)**3/2, back=t=>1+2.7*(t-1)**3+1.7*(t-1)**2, lerp=(a,b,t)=>a+(b-a)*t;
const box=(X,Y,w,h,r,fill,stroke,lw=4)=>{x.beginPath();x.roundRect(X,Y,w,h,r);if(fill){x.fillStyle=fill;x.fill()}if(stroke){x.strokeStyle=stroke;x.lineWidth=lw;x.stroke()}};
const text=(s,X,Y,size,col=WHITE,al='center',max)=>{x.font=`${size}px IN, SI`;x.fillStyle=col;x.textAlign=al;x.textBaseline='middle';if(max){while(x.measureText(s).width>max){size-=2;x.font=`${size}px IN, SI`}}x.fillText(s,X,Y)};
const pop=(X,Y,p,fn)=>{if(p<=0)return;x.save();x.translate(X,Y);const k=back(cl(p));x.scale(k,k);x.globalAlpha*=cl(p*3);fn();x.restore()};

function bg(t){
  const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,NAVY);g.addColorStop(1,'#132a5c');x.fillStyle=g;x.fillRect(0,0,W,H);
  for(let i=0;i<14;i++){const X=(i*263)%W,Y=((i*431+t*(18+i%4*9))%(H+300))-150;
    x.strokeStyle='rgba(96,165,250,.16)';x.lineWidth=4;x.beginPath();x.moveTo(X,Y);x.lineTo(X,Y+90);x.lineTo(X+60,Y+150);x.lineTo(X+60,Y+230);x.stroke();
    box(X+50,Y+225,20,20,10,'rgba(250,204,21,.30)')}
}
function brand(){box(330,70,420,82,41,'rgba(255,255,255,.08)');box(352,87,48,48,12,BLUE);box(366,101,20,20,4,YEL);text('ByteSized IT',575,113,42)}
function sheetIcon(s=1){box(-150*s,-150*s,300*s,300*s,46*s,GREEN);x.strokeStyle=WHITE;x.lineWidth=12*s;for(let i=0;i<4;i++){const v=(-84+i*56)*s;x.beginPath();x.moveTo(-84*s,v);x.lineTo(84*s,v);x.moveTo(v,-84*s);x.lineTo(v,84*s);x.stroke()}}
function keycap(label,X,Y,w,down,hot){const d=down*16;box(X-w/2,Y-80+26,w,170,30,'#64748b');box(X-w/2,Y-80+d,w,170,30,hot?YEL:GREY);text(label,X,Y+5+d,label.length>1?70:96,NAVY)}
function cursor(X,Y,click){if(click>0&&click<1){x.strokeStyle=`rgba(250,204,21,${1-click})`;x.lineWidth=8;x.beginPath();x.arc(X,Y,20+click*55,0,7);x.stroke()}
  x.save();x.translate(X,Y);x.scale(1.5,1.5);x.beginPath();[[0,0],[0,52],[13,40],[22,60],[32,55],[23,36],[40,35]].forEach((p,i)=>x[i?'lineTo':'moveTo'](...p));x.closePath();x.fillStyle=WHITE;x.fill();x.strokeStyle=NAVY;x.lineWidth=4;x.stroke();x.restore()}

/* ---------- spreadsheet ---------- */
const GX=130,GY=530,CW=[250,190,190,190],RH=88;
const colX=c=>GX+CW.slice(0,c).reduce((a,b)=>a+b,0), rowY=r=>GY+r*RH;
const DATA=[['Item','Qty','Price'],['Mouse','4','1500'],['Keyboard','2','3200'],['Monitor','1','42000'],['Cable','6','450']];
function sheet(cells,sel,title){
  box(60,300,960,850,30,WHITE);box(60,300,960,100,[30,30,0,0],GREEN);text(title,540,352,38);
  for(let i=0;i<3;i++)box(100+i*38,340,22,22,11,'rgba(255,255,255,.5)');
  box(90,420,900,60,10,GREY);text('fx',130,450,30,'#64748b');if(sel)text(cells[sel[1]]?.[sel[0]]||'',200,451,32,NAVY,'left');
  for(let r=0;r<=6;r++){if(r){text(String(r),100,rowY(r-1)+44,28,'#64748b')}x.strokeStyle='#cbd5e1';x.lineWidth=2;x.beginPath();x.moveTo(75,rowY(r));x.lineTo(colX(4),rowY(r));x.stroke()}
  for(let c=0;c<=4;c++){x.beginPath();x.moveTo(colX(c),GY-40);x.lineTo(colX(c),rowY(6));x.stroke();if(c<4)text('ABCD'[c],colX(c)+CW[c]/2,GY-20,28,'#64748b')}
  cells.forEach((row,r)=>row.forEach((v,c)=>v&&text(v,colX(c)+22,rowY(r)+46,r?36:38,NAVY,'left',CW[c]-30)));
  if(sel){box(colX(sel[0]),rowY(sel[1]),CW[sel[0]],RH,4,'rgba(37,99,235,.10)',BLUE,7)}
}
function ants(c,r,t){x.save();x.setLineDash([18,12]);x.lineDashOffset=-t*60;box(colX(c)+6,rowY(r)+6,CW[c]-12,RH-12,2,null,GREEN,7);x.restore()}
const mid=(c,r)=>[colX(c)+CW[c]*.62,rowY(r)+RH*.6];
function move(a,b,p){const k=eio(p);return [lerp(a[0],b[0],k),lerp(a[1],b[1],k)]}

function demo(s,t){
  const p=t/s.dur, cells=DATA.map(r=>[...r,'']); let title='Budget.xlsx', sel=[0,1], cur, click=0;
  const press=s.dur*.42, done=seg(t,press+.15,press+.55);
  const reach=(from,c,r)=>{cur=move(from,mid(c,r),seg(t,.4,press-.5));click=seg(t,press-.5,press-.1);sel=t>press-.45?[c,r]:[0,0]};
  if(s.type==='copy'){reach([900,1100],0,1);sheet(cells,sel,title);if(done>0)ants(0,1,t)}
  if(s.type==='paste'){reach(mid(0,1),3,1);if(done>0)cells[1][3]='Mouse';sheet(cells,sel,title);ants(0,1,t);
    const f=seg(t,press-.1,press+.35);if(f>0&&f<1){const q=move([colX(0),rowY(1)],[colX(3),rowY(1)],f);box(q[0],q[1]-Math.sin(f*Math.PI)*110,CW[0],RH,8,YEL);text('Mouse',q[0]+22,q[1]+46-Math.sin(f*Math.PI)*110,36,NAVY,'left')}}
  if(s.type==='undo'){reach([900,1100],1,2);const typed=seg(t,.9,press-.5);cells[2][1]=done>0?'2':typed>0?'9999'.slice(0,Math.ceil(typed*4)):'2';sheet(cells,sel,title);
    if(typed>0&&done<=0)box(colX(1),rowY(2),CW[1],RH,4,null,'#DC2626',8)}
  if(s.type==='save'){reach([900,1100],2,3);title=done>=1?'Budget.xlsx  -  Saved':'Budget.xlsx  •';sheet(cells,sel,title);
    if(done>0&&done<1){box(260,800,560,120,24,NAVY);box(300,872,480,18,9,'#334155');box(300,872,480*done,18,9,YEL);text('Saving...',540,838,38)}
    pop(540,860,seg(t,press+.6,press+1),()=>{box(-90,-90,180,180,90,'#16a34a');tick(0,0,48)})}
  if(s.type==='find'){cur=move([900,1100],[720,1120],seg(t,.4,press));sheet(cells,done>=1&&t>press+1.5?[0,3]:[0,0],title);
    pop(540,1040,seg(t,press,press+.4),()=>{box(-330,-130,660,260,24,WHITE,BLUE,8);text('Find and Replace',-290,-80,36,NAVY,'left');text('Find what:',-290,-5,32,'#475569','left');
      box(-100,-40,390,72,10,GREY,'#94a3b8',3);const q='Monitor'.slice(0,Math.floor(seg(t,press+.5,press+1.4)*7));text(q+(t*2%1<.5?'|':''),-80,-3,38,NAVY,'left');
      box(70,48,220,62,12,t>press+1.5?YEL:GREY);text('Find Next',180,81,32,NAVY)});
    if(t>press+1.6)box(colX(0),rowY(3),CW[0],RH,4,'rgba(250,204,21,.45)',YEL,9);click=seg(t,press+1.4,press+1.8)}
  cursor(cur[0],cur[1],click);
  const down=seg(t,press-.25,press)*(1-seg(t,press+.45,press+.7)), ky=1285;
  pop(540,ky,seg(t,.25,.65),()=>{keycap('Ctrl',-170,0,260,down,down>.5);text('+',20,8,80);keycap(s.key,190,0,190,down,down>.5)});
  pop(540,222,seg(t,press,press+.4),()=>{box(-400,-48,800,96,48,YEL);text(`CTRL + ${s.key} = ${s.label}`,0,4,52,NAVY)});
}

const tick=(X,Y,s)=>{x.beginPath();x.moveTo(X-s,Y);x.lineTo(X-s*.3,Y+s*.7);x.lineTo(X+s,Y-s*.7);x.strokeStyle=WHITE;x.lineWidth=s*.35;x.lineCap='round';x.lineJoin='round';x.stroke()};
const KEYS=[['C','Copy'],['V','Paste'],['Z','Undo'],['S','Save'],['F','Find']];
function envelope(s=1,col=BLUE){box(-150*s,-105*s,300*s,210*s,30*s,col);x.strokeStyle=WHITE;x.lineWidth=14*s;x.lineJoin='round';x.beginPath();x.moveTo(-120*s,-72*s);x.lineTo(0,22*s);x.lineTo(120*s,-72*s);x.stroke()}
const WHO={to:'kasun@company.lk',cc:'manager@company.lk',bcc:'hr@company.lk'};
function email(s,t){
  const step={to:1,cc:2,bcc:3,reply:3}[s.show], press=s.dur*.35;
  box(60,310,960,640,30,WHITE);box(60,310,960,100,[30,30,0,0],BLUE);text('New Message',110,362,42,WHITE,'left');
  ['to','cc','bcc'].forEach((f,i)=>{const y=470+i*120, on=step===i+1&&s.show!=='reply';
    if(on)box(80,y-48,920,96,18,'rgba(250,204,21,.35)',YEL,6);
    text(['To','Cc','Bcc'][i],120,y,42,'#475569','left');
    const n=i+1<step||s.show==='reply'?99:on?Math.floor(seg(t,.5,press)*WHO[f].length):0;
    if(n>0){const v=WHO[f].slice(0,n);x.font='38px IN, SI';box(250,y-36,x.measureText(WHO[f]).width+50,72,36,GREY);text(v,275,y+2,38,NAVY,'left')}
    x.fillStyle='#e2e8f0';x.fillRect(100,y+58,880,3)});
  text('Subject: Monthly report',120,850,38,NAVY,'left');
  if(s.show!=='reply'){
    // who receives it, and whether the others can see them
    const list=[['Kasun','To'],['Manager','Cc'],['HR','Bcc']].slice(0,step);
    list.forEach(([n,f],i)=>pop(540+(i-(step-1)/2)*320,1170,seg(t,press+i*.2,press+.5+i*.2),()=>{
      const hide=f==='Bcc';box(-145,-150,290,300,34,'rgba(255,255,255,.10)',hide?YEL:BLUE,6);
      x.save();x.translate(0,-60);envelope(.5,hide?'#475569':BLUE);x.restore();text(n,0,30,46);text(hide?'Hidden':'Visible',0,100,40,hide?YEL:'#86efac')}));
    const fly=seg(t,press-.2,press+.5);if(fly>0&&fly<1){x.save();x.translate(540,lerp(850,1150,eio(fly)));envelope(.55*(1-fly*.4));x.restore()}
  } else {
    pop(540,1100,seg(t,press,press+.4),()=>{box(-400,-70,800,140,30,'#DC2626');text('HR clicks "Reply all"',0,4,52)});
    pop(540,1290,seg(t,press+1,press+1.4),()=>{box(-400,-70,800,140,30,WHITE);text('Now everyone sees HR!',0,4,52,'#DC2626')});
  }
}
function tipScene(s,t){
  box(60,330,960,720,30,WHITE);box(60,330,960,100,[30,30,0,0],BLUE);text(s.head,540,382,44,WHITE,'center',880);
  const n=s.lines.length;
  s.lines.forEach((l,i)=>{const at=.4+i*(s.dur*.6/n),p=eo(seg(t,at,at+.45)),y=740-(n-1)*85+i*170,on=t>at&&(i===n-1||t<.4+(i+1)*(s.dur*.6/n));
    if(p<=0)return;x.save();x.globalAlpha*=p;x.translate((1-p)*200,0);box(100,y-65,880,130,26,on?'rgba(250,204,21,.35)':GREY,on?YEL:null,6);box(130,y-35,70,70,35,BLUE);text(String(i+1),165,y+3,38);text(l,230,y+3,46,NAVY,'left',720);x.restore()});
  const k=s.keys;
  if(k){const w=k.length>2?250:300,gap=w+80,down=seg(t,s.dur*.45,s.dur*.5)*(1-seg(t,s.dur*.65,s.dur*.7));
    pop(540,1240,seg(t,.3,.7),()=>k.forEach((l,i)=>{const X=(i-(k.length-1)/2)*gap;keycap(l,X,0,w,down,down>.5);if(i)text('+',X-gap/2,8,70)}))}
}
function scene(s,t){
  if(s.type==='hook'&&s.title){
    pop(540,620,seg(t,.05,.6),()=>{x.rotate(Math.sin(t*2)*.05);if(/Gmail|Email|CC/i.test(S.title))envelope(1.4);else{box(-170,-170,340,340,70,BLUE);for(let i=-1;i<2;i++){box(i*90-12,-222,24,52,8,GREY);box(i*90-12,170,24,52,8,GREY);box(-222,i*90-12,52,24,8,GREY);box(170,i*90-12,52,24,8,GREY)}box(-85,-85,170,170,28,YEL);text('IT',0,6,96,NAVY)}});
    pop(540,940,seg(t,.4,.9),()=>{text(s.title,0,0,150,YEL,'center',980);text(s.sub,0,160,80,WHITE,'center',980)});
  } else if(s.type==='tip'){tipScene(s,t);
    pop(540,222,seg(t,.2,.6),()=>{box(-430,-48,860,96,48,YEL);text(s.badge,0,4,50,NAVY,'center',800)});
  } else if(s.type==='email'){email(s,t);
    pop(540,222,seg(t,.3,.7),()=>{box(-430,-48,860,96,48,YEL);text(s.badge,0,4,50,NAVY,'center',800)});
  } else if(s.type==='recap'&&s.items){
    s.items.forEach(([a,b],i)=>{const p=eo(seg(t,.15+i*.3,.7+i*.3)),gap=s.items.length>4?200:260,y=(gap<260?300:420)+i*gap;x.save();x.translate((1-p)*1100,0);box(90,y,900,gap-30,36,WHITE);box(120,y+22,280,gap-74,26,NAVY);const m=y+(gap-30)/2;text(a,260,m,68,WHITE,'center',250);text(b,700,m,52,BLUE,'center',520);x.restore()});
  } else if(s.type==='hook'){
    pop(540,640,seg(t,.05,.6),()=>{x.rotate(Math.sin(t*2)*.04);sheetIcon(1.25)});
    pop(540,940,seg(t,.4,.9),()=>{text('5 EXCEL',0,0,150,YEL);text('SHORTCUTS',0,160,128)});
    KEYS.forEach((k,i)=>pop(160+i*190,1310+Math.sin(t*3+i)*14,seg(t,1+i*.18,1.5+i*.18),()=>keycap(k[0],0,0,160,0,false)));
  } else if(s.type==='recap'){
    KEYS.forEach((k,i)=>{const p=eo(seg(t,.15+i*.25,.7+i*.25)),y=300+i*220;x.save();x.translate((1-p)*1100,0);box(90,y,900,190,36,WHITE);box(120,y+30,330,130,24,NAVY);text('Ctrl + '+k[0],285,y+97,58);text(k[1].toUpperCase(),720,y+97,82,BLUE);x.restore()});
  } else if(s.type==='cta'){
    pop(540,560,seg(t,0,.55),()=>{box(-170,-170,340,340,70,BLUE);box(-85,-85,170,170,28,YEL);for(let i=-1;i<2;i++){for(const [a,b,w,h] of [[i*90-12,-222,24,52],[i*90-12,170,24,52],[-222,i*90-12,52,24],[170,i*90-12,52,24]])box(a,b,w,h,8,GREY)}text('IT',0,6,96,NAVY)});
    pop(540,900,seg(t,.3,.8),()=>text('ByteSized IT',0,0,128));
    text('Small IT Tips. Big Productivity.',540,1020,48,YEL);
    const press=seg(t,1.6,1.8)*(1-seg(t,1.8,2));pop(540,1200,seg(t,.8,1.3),()=>{x.scale(1-press*.08,1-press*.08);box(-280,-70,560,140,70,t>1.8?'#475569':'#DC2626');text(t>1.8?'SUBSCRIBED':'SUBSCRIBE',t>1.8?-35:0,5,60);if(t>1.8)tick(205,0,24)});
    cursor(...move([950,1450],[660,1215],seg(t,.9,1.6)),seg(t,1.6,2));
  } else demo(s,t);
}
function caption(s,t){
  let k=-1;s.caps.forEach((c,i)=>{if(t>=c.a)k=i});if(k<0)return;const c=s.caps[k];
  pop(540,1515,seg(t,c.a,c.a+.22),()=>{x.font='62px IN, SI';const w=Math.min(960,x.measureText(c.c).width+70);box(-w/2,-62,w,124,28,'rgba(5,10,20,.88)');text(c.c,0,4,62,WHITE,'center',w-50)});
}
function draw(time){
  let i=S.scenes.findIndex(s=>time<s.at+s.dur);if(i<0)i=S.scenes.length-1;const s=S.scenes[i],t=time-s.at;
  bg(time);brand();x.save();
  const inn=eo(seg(t,0,.35)),outp=i<S.scenes.length-1?eio(seg(t,s.dur-.2,s.dur)):0;
  x.translate(540,900);x.scale(lerp(.94,1,inn)+t/s.dur*.02,lerp(.94,1,inn)+t/s.dur*.02);x.translate(-540-outp*260,-900);x.globalAlpha=inn*(1-outp);
  scene(s,t);x.restore();caption(s,t);
  box(0,0,W*time/T,10,0,YEL);
}

/* ---------- thumbnail 1280x720 ---------- */
function thumb(){
  const c=createCanvas(1080,1920), g=c.getContext('2d');
  const gr=g.createLinearGradient(0,0,1080,1920);gr.addColorStop(0,'#14532d');gr.addColorStop(.55,NAVY);gr.addColorStop(1,BLUE);g.fillStyle=gr;g.fillRect(0,0,1080,1920);
  g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';
  const wrap=(str,size,col,mid)=>{let lines;for(;;size-=4){g.font=`${size}px IN, SI`;lines=[];let cur='';
      for(const w of str.split(' ')){const next=cur?cur+' '+w:w;if(cur&&g.measureText(next).width>940){lines.push(cur);cur=w}else cur=next}lines.push(cur);
      if(lines.length<=3&&lines.every(l=>g.measureText(l).width<=960))break}
    lines.forEach((l,i)=>{const y=mid+(i-(lines.length-1)/2)*size*1.3;g.lineWidth=size*.16;g.strokeStyle=NAVY;g.strokeText(l,540,y);g.fillStyle=col;g.fillText(l,540,y)})};
  wrap(S.thumb[0],170,WHITE,470);wrap(S.thumb[1],100,YEL,930);
  g.save();g.translate(540,1270);g.scale(1.05,1.05);g.translate(-600,-505);
  (S.thumbBoxes||[['Ctrl',360,300],['+',600,80],[S.scenes[1].key||'C',810,210]]).forEach(([l,X,w])=>{const plain=l==='+'||l==='vs'||l==='to';
    if(!plain){g.fillStyle='#64748b';g.beginPath();g.roundRect(X-w/2,425,w,200,34);g.fill();g.fillStyle=WHITE;g.beginPath();g.roundRect(X-w/2,405,w,190,34);g.fill()}
    g.fillStyle=plain?WHITE:NAVY;let n=100;do{g.font=`${n}px IN`;n-=4}while(g.measureText(l).width>w-30&&!plain);g.fillText(l,X,505)});
  g.restore();
  g.fillStyle=YEL;g.beginPath();g.roundRect(290,1610,500,110,55);g.fill();g.fillStyle=NAVY;g.font='56px IN';g.fillText('ByteSized IT',540,1668);
  fs.writeFileSync(`${out}/${S.id}-thumbnail.jpg`,c.toBuffer('image/jpeg',92));
}

/* ---------- soundtrack (all generated, no copyright) ---------- */
function audio(){
  const a=new Float32Array(Math.ceil(T*SR));
  const add=(at,dur,fn)=>{const o=Math.floor(at*SR);for(let i=0;i<dur*SR&&o+i<a.length;i++)a[o+i]+=fn(i/SR)};
  const chords=[[262,330,392],[220,262,330],[175,220,262],[196,247,294]];
  for(let b=0;b*2<T;b++){const ch=chords[b%4];add(b*2,2,u=>ch.reduce((v,f)=>v+Math.sin(6.283*f*u),0)*.009*Math.min(1,u*4,(2-u)*4));
    for(let n=0;n<4;n++)add(b*2+n*.5,.4,u=>Math.sin(6.283*ch[n%3]*2*u)*.022*Math.exp(-u*11))}
  for(const s of S.scenes){
    add(s.at,.3,u=>(Math.random()*2-1)*.04*Math.sin(Math.PI*u/.3)**2);
    if(s.badge&&!s.key)add(s.at+s.dur*.35,.6,u=>Math.sin(6.283*880*u)*.07*Math.exp(-u*8));
    if(s.key){for(const d of [0,.09])add(s.at+s.dur*.42+d,.06,u=>(Math.random()*2-1)*.22*Math.exp(-u*90));add(s.at+s.dur*.42+.25,.6,u=>Math.sin(6.283*880*u)*.07*Math.exp(-u*8))}
    if(s.pcm){const o=Math.floor((s.at+.05)*SR);for(let i=0;i<s.pcm.length&&o+i<a.length;i++)a[o+i]+=s.pcm[i]}
  }
  let peak=0;for(const v of a)peak=Math.max(peak,Math.abs(v));if(peak>.95)for(let i=0;i<a.length;i++)a[i]*=.95/peak;
  fs.writeFileSync(`${out}/tmp/mix.f32`,Buffer.from(a.buffer));
}

/* ---------- output ---------- */
const fr=args.find(a=>a.startsWith('--frames='));
thumb();
fs.writeFileSync(`${out}/${S.id}-youtube.txt`,`TITLE\n${S.title}\n\nDESCRIPTION\n${S.description}\n`);
if(fr){for(const v of fr.split('=')[1].split(',')){draw(+v);fs.writeFileSync(`${out}/tmp/f${v}.png`,cv.toBuffer('image/png'))}process.exit()}
audio();
if(!silent)fs.appendFileSync(`${out}/${S.id}-youtube.txt`,`\nVOICE USED (do not copy to YouTube): ${used}\n`);
fs.appendFileSync(`${out}/${S.id}-youtube.txt`,`\nCHECK BEFORE UPLOADING\n${S.scenes.map(c=>'- '+[...(c.keys?[c.keys.join(' + ')]:[]),...(c.lines||[]),c.text].join(' | ')).join('\n')}\n`);
const name=`${out}/${S.id}${silent?'-preview':''}.mp4`;
const ff=spawn('ffmpeg',['-y','-v','error','-f','rawvideo','-pix_fmt','rgba','-s',`${W}x${H}`,'-r',String(FPS),'-i','-','-f','f32le','-ar',String(SR),'-ac','1','-i',`${out}/tmp/mix.f32`,'-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k',...(silent?[]:['-af','loudnorm=I=-14:TP=-1.5','-ar','48000']),'-movflags','+faststart','-shortest',name],{stdio:['pipe','inherit','inherit']});
for(let f=0;f<Math.floor(T*FPS);f++){draw(f/FPS);const d=x.getImageData(0,0,W,H).data;if(!ff.stdin.write(Buffer.from(d.buffer)))await new Promise(r=>ff.stdin.once('drain',r))}
ff.stdin.end();ff.on('close',c=>{console.log(name,T.toFixed(1)+'s');process.exit(c)});
