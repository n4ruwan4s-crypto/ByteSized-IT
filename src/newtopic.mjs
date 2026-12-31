// Writes a new topic to content/NNN.json with Gemini and prints its number.
import fs from 'fs';
const key=process.env.GEMINI_API_KEY; if(!key){console.error('GEMINI_API_KEY secret is missing.');process.exit(1)}
const old=fs.readdirSync('content').filter(f=>/^\d+\.json$/.test(f));
const id=String(Math.max(0,...old.map(f=>parseInt(f)))+1).padStart(3,'0');
const done=old.map(f=>JSON.parse(fs.readFileSync('content/'+f)).title);
const MODELS=['gemini-flash-latest','gemini-3.5-flash','gemini-3.5-flash-lite'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function ask(prompt){
  let last;
  for(const m of MODELS){
    try{
      const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,{method:'POST',headers:{'x-goog-api-key':key,'content-type':'application/json'},
        body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{responseMimeType:'application/json'}}),signal:AbortSignal.timeout(120000)});
      if(!r.ok)throw new Error(`${r.status} ${(await r.text()).slice(0,200)}`);
      return JSON.parse((await r.json()).candidates[0].content.parts.filter(p=>!p.thought).map(p=>p.text||'').join(''));
    }catch(e){last=e;console.error(`${m} failed: ${e.message.replace(/\s+/g,' ')}`);await sleep(5000)}
  }
  throw last;
}
// keep only characters the video fonts can draw
const clean=(v,max)=>{const t=String(v??'').replace(/→/g,'to').replace(/[^\x20-\x7E\u00A0-\u00FF\u0D80-\u0DFF\u200C\u200D]/g,'').replace(/\s+/g,' ').trim();if(!t||t.length>max)throw new Error(`text missing or too long (${max}): ${t}`);return t};
function build(j){
  if(!(j.tips?.length>=3&&j.tips.length<=5))throw new Error('need 3 to 5 tips');
  if(!(j.recap?.length>=2&&j.recap.length<=5))throw new Error('need 2 to 5 recap rows');
  const title=String(j.title).trim().slice(0,95), big=clean(j.big,18), sub=clean(j.sub,34);
  if(done.includes(title))throw new Error('topic already made');
  const tips=j.tips.map(t=>({type:'tip',sec:8,badge:clean(t.badge,26),head:clean(t.head,30),lines:t.lines.slice(0,3).map(l=>clean(l,34)),
    ...(t.keys?.length?{keys:t.keys.slice(0,3).map(k=>clean(k,5))}:{}),text:clean(t.say,150)}));
  const recap=j.recap.map(([a,b])=>[clean(a,14),clean(b,26)]);
  const tags=(j.hashtags||[]).map(h=>'#'+String(h).replace(/[#\s]/g,'')).slice(0,4).join(' ');
  return {id,title,thumb:[big,sub],thumbBoxes:[[clean(j.box1,8),330,320],['+',600,80],[clean(j.box2,8),860,320]],
    description:`${title}\n\n${recap.map(([a,b])=>`✅ ${a} - ${b}`).join('\n')}\n\nමේ වගේ තවත් IT Tips සඳහා ByteSized IT Subscribe කරන්න!\n\nSmall IT Tips. Big Productivity. 🚀\n\n#ByteSizedIT ${tags} #SinhalaTutorials #ITTips #Shorts`,
    scenes:[{type:'hook',sec:5,title:big,sub,text:clean(j.hook,120)},...tips,
      {type:'recap',sec:7,items:recap,text:'මතක තියාගන්න. මේ දේවල් ඔබේ වැඩ පහසු කරයි!'},
      {type:'cta',sec:5,text:'මේ වගේ තවත් ප්‍රයෝජනවත් IT Tips සඳහා ByteSized IT Subscribe කරන්න!'}]};
}
const FORMAT=`Reply with JSON only:
{"title":"Sinhala YouTube title, max 90 characters, one emoji at the end","big":"short headline, max 18 characters","sub":"Sinhala subtitle, max 30 characters","box1":"max 8 characters","box2":"max 8 characters","hook":"one spoken Sinhala sentence, max 100 characters","tips":[{"badge":"max 24 characters","head":"app or screen name, max 28 characters","lines":["1 to 3 short on-screen steps, each max 32 characters"],"keys":["only for a real keyboard shortcut, e.g. Ctrl, Shift, V; otherwise empty"],"say":"spoken Sinhala narration for this tip, max 130 characters"}],"recap":[["max 12 characters","max 24 characters"]],"hashtags":["ExcelTips"]}
3 to 5 tips, 2 to 5 recap rows. No emoji or arrows except in title. Use natural spoken Sri Lankan Sinhala; keep software names, menu names and keys in English.`;
let script,error='';
for(let n=1;n<=3&&!script;n++){
  try{
    const draft=await ask(`Write a YouTube Short for "ByteSized IT", a Sinhala channel of practical IT tips for office workers and students.
Pick ONE new topic from: Excel, Word, PowerPoint, Outlook, Gmail, Google Drive/Docs/Sheets, Windows, web browsers, online safety, free AI tools.
Only use features you are certain exist, with exact current menu names. Never invent shortcuts.
These are already made, so choose something clearly different:\n- ${done.join('\n- ')}\n${error}\n${FORMAT}`);
    const checked=await ask(`You are a strict fact checker. Check every menu name, step and keyboard shortcut in this script for Windows desktop or web versions, and fix any mistake or unnatural Sinhala. Remove a tip if you are not certain it is correct (keep at least 3).
${FORMAT}\nScript:\n${JSON.stringify(draft)}`);
    script=build(checked);
  }catch(e){console.error(`Attempt ${n} failed: ${e.message}`);error=`A previous attempt was rejected: ${e.message}`;if(n<3)await sleep(30000)}
}
if(!script){console.error('Could not write a new topic. If the errors above say 429, the free quota is used up; try again after 1:30 pm Sri Lanka time.');process.exit(1)}
fs.writeFileSync(`content/${id}.json`,JSON.stringify(script,null,1));
console.log(id);
