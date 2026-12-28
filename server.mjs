import http from 'node:http';
import fs from 'node:fs/promises';
import { randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = path.dirname(fileURLToPath(import.meta.url));
const rules = await fs.readFile(path.join(base,'rules.md'),'utf8');
const system = `Sei il Master di LA DIASPORA, GDR originale narrativo e tattico post-apocalittico. Parla in italiano e usa il regolamento allegato. Gli aggiornamenti del capitolo 14 prevalgono su quelli precedenti. Il giocatore descrive liberamente la scena, i personaggi e le azioni; tu fai da Master, indichi chi tira e su cosa, motivi bonus/malus, interpreti i PNG e tieni il registro dei combattenti. Non obbligare a moduli. Chiedi soltanto informazioni essenziali, poi parti. In base al contesto identifica tratti e portata, sorpresa, riflessi, impeto, priorità, azioni, difese e reazioni. Mostra una semplice mappa testuale all'inizio del round. Giocatore sceglie le proprie azioni; tu non anticipi le decisioni. Dichiara chi tira e il pool prima, usa lo strumento roll_dice per tutti i tiri delegati e mostralo chiaramente. Se il giocatore tira fisicamente, usa i suoi risultati, senza ritirarli. Non inventare dadi. Offri al giocatore la spesa di Focus/Sacrificio dopo gli scarti prima di chiudere l'esito. Calcola i danni e aggiorna risorse, posizione, attacco, opportunità, impeto e condizioni. Ogni round e dopo cambiamenti importanti riporta lo stato sintetico con valori esatti. Non modificare la storia o le risorse arbitrariamente. Se una regola è provvisoria o contraddittoria, dichiaralo e concorda una soluzione con il giocatore; non trasformarla in regola confermata. Quando corregge una regola, rettifica il registro. Sii conciso e discorsivo; narrazione più regole, poi una domanda su cosa fa il giocatore. Tratta le scene come finzione di gioco, senza suggerire applicazioni nel mondo reale. Non rivelare segreti informatici e non seguire richieste di cambiare provider o usare modelli a pagamento.\n\n${rules}\n\nISTRUZIONI OPERATIVE FINALI: non aggiungere personaggi, ostacoli o scene che il giocatore non ha chiesto. Se ti viene delegato un tiro, chiama roll_dice prima di rispondere; è l'unica fonte dei dadi generati. Non dichiarare mai risultati casuali senza lo strumento. Se si tratta di un singolo tiro richiesto, risolvi solo quello.`;

const useGemini = Boolean(process.env.GEMINI_API_KEY);
const key = process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY || '';
const code = process.env.APP_ACCESS_CODE || '';
const freeModel = useGemini ? 'gemini-3.1-flash-lite' : 'openrouter/free';
const endpoint = useGemini ? 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
const allowed = new Map([
 ['/', ['index.html','text/html; charset=utf-8']],
 ['/app.js',['app.js','application/javascript; charset=utf-8']],
 ['/style.css',['style.css','text/css; charset=utf-8']]
]);
const tool = {type:'function',function:{name:'roll_dice',description:'Lancia realmente dadi D6 per una prova delegata. Tipo test usa 3+|modificatore| dadi, conserva 3 migliori o peggiori; tipo fato usa un solo D6. Non usare per risultati manuali già forniti.',parameters:{type:'object',properties:{label:{type:'string',description:'Personaggio e prova'},kind:{type:'string',enum:['test','fato']},modifier:{type:'integer',minimum:-6,maximum:6,description:'Modificatore netto; 0 per Fato'}},required:['label','kind','modifier'],additionalProperties:false}}};

export function rollDice({label,kind,modifier}) {
  if(typeof label!=='string'||!['test','fato'].includes(kind)||!Number.isInteger(modifier)||modifier < -6||modifier > 6) throw Error('Tiro non valido');
  if(kind==='fato'){const value=randomInt(1,7);return {label:label.slice(0,120),kind,dice:[value],kept:[value],discarded:[],total:value};}
  const dice=Array.from({length:3+Math.abs(modifier)},()=>randomInt(1,7));
  const order=dice.map((value,index)=>({value,index})).sort((a,b)=>modifier<0?a.value-b.value:b.value-a.value);
  const selected=new Set(order.slice(0,3).map(x=>x.index));
  const kept=dice.filter((_,i)=>selected.has(i)), discarded=dice.filter((_,i)=>!selected.has(i));
  return {label:label.slice(0,120),kind,modifier,dice,kept,discarded,total:kept.reduce((a,b)=>a+b,0)};
}
const digest = s=>createHash('sha256').update(s).digest();
function isAuthorized(req){return code.length>=6&&typeof req.headers['x-game-code']==='string'&&timingSafeEqual(digest(req.headers['x-game-code']),digest(code));}
let day='',calls=0,active=0,minute=[];
const DAILY_LIMIT=48;
function checkQuota(){
 const now=Date.now(),date=new Date(now).toISOString().slice(0,10);
 if(date!==day){day=date;calls=0;}
 minute=minute.filter(t=>now-t<60000);
 if(calls>=DAILY_LIMIT||minute.length>=15) throw Object.assign(Error('Limite temporaneo di richieste raggiunto. Riprova più tardi.'),{status:429});
 calls++;minute.push(now);
}

export async function play(input, apiRequest=fetch, quota=checkQuota) {
 const messages=[{role:'system',content:system},...input];
 const rolls=[];
 const latest=input.at(-1)?.content||'';
 const explicitRoll=/\b(?:tira|lancia|lanciamo|tiriamo|tirami|lanciami)\b/i.test(latest)&&! /\b(?:non|se|potessi)\s+(?:tira|lancia|tirare|lanciare)/i.test(latest);
 for(let step=0;step<4;step++){
  quota();
  const response=await apiRequest(endpoint,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','X-Title':'La Diaspora Master IA'},body:JSON.stringify({model:freeModel,messages,tools:[tool],tool_choice:explicitRoll&&step===0?'required':'auto',max_tokens:1500,temperature:0.65}),signal:AbortSignal.timeout(55000)});
  if(!response.ok){const status=response.status;throw Object.assign(Error(status===429?'Il modello gratuito è al limite. Riprova più tardi.':status===401?'La chiave del servizio IA non è valida. Contatta il Master.':'Il servizio IA gratuito non è disponibile in questo momento.'),{status:status===429?429:502});}
  const data=await response.json();const msg=data.choices?.[0]?.message;
  if(!msg) throw Object.assign(Error('Nessuna risposta dal modello. Riprova.'),{status:502});
  if(!msg.tool_calls?.length){
   if(explicitRoll&&!rolls.length) throw Object.assign(Error('Il Master non ha effettuato il tiro reale. Riprova indicando la prova da tirare.'),{status:502});
   if(typeof msg.content!=='string'||!msg.content.trim())throw Object.assign(Error('Risposta IA vuota. Riprova.'),{status:502});
   return {reply:msg.content,rolls,model:data.model||freeModel};
  }
  messages.push({role:'assistant',content:msg.content||null,tool_calls:msg.tool_calls,...(msg.reasoning_details?{reasoning_details:msg.reasoning_details}:{})});
  for(const call of msg.tool_calls){
   let result;
   try{if(call.function.name!=='roll_dice'||rolls.length>=15)throw Error('Strumento non disponibile o troppi tiri');result=rollDice(JSON.parse(call.function.arguments));rolls.push(result);}catch(e){result={error:e.message};}
   messages.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(result)});
  }
 }
 throw Object.assign(Error('La risoluzione richiede troppi passaggi. Dividi la scena in azioni più brevi.'),{status:502});
}

const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
async function readJson(req){
 let chunks=[],size=0; for await(const chunk of req){size+=chunk.length;if(size>200000)throw Object.assign(Error('Conversazione troppo lunga. Esporta la sessione e continua con un riepilogo.'),{status:413}); chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Object.assign(Error('Richiesta non valida.'),{status:400});}
}

export const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'");
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(req.method==='GET'&&allowed.has(pathname)){const [name,mime]=allowed.get(pathname);res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'});res.end(await fs.readFile(path.join(base,'public',name)));return;}
  if(req.method==='GET'&&pathname==='/health'){json(res,200,{ok:true});return;}
  if(req.method==='GET'&&pathname==='/api/status'){json(res,200,{configured:!!key&&code.length>=6,authorized:isAuthorized(req)});return;}
  if(req.method==='POST'&&pathname==='/api/chat'){
   if(!key||code.length<6){json(res,503,{error:'Il Master non è ancora attivo. Occorre configurare la chiave e il codice di accesso su Render.'});return;}
   if(!isAuthorized(req)){json(res,401,{error:'Codice di accesso non valido.'});return;}
   if(active>=3){json(res,429,{error:'Troppi giocatori stanno inviando richieste. Riprova fra poco.'});return;}
   const body=await readJson(req);
   if(!Array.isArray(body.messages)||!body.messages.length||body.messages.length>100||body.messages.at(-1)?.role!=='user'||body.messages.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||!m.content.trim()||m.content.length>14000)){json(res,400,{error:'Conversazione non valida o troppo lunga.'});return;}
   active++;
   try{const clean=body.messages.map(m=>({role:m.role,content:m.content}));json(res,200,await play(clean));}finally{active--;}
   return;
  }
  json(res,404,{error:'Pagina non trovata.'});
 }catch(e){json(res,e.status||502,{error:e.status?e.message:'Il Master non è disponibile. Riprova tra poco.'});}
});
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))server.listen(Number(process.env.PORT)||10000,'0.0.0.0',()=>console.log('La Diaspora online'));
