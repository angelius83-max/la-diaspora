const $=id=>document.getElementById(id);
let history=[];try{const saved=JSON.parse(localStorage.getItem('diaspora-session-v1')||'[]');if(Array.isArray(saved))history=saved.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string');}catch{}
let code=sessionStorage.getItem('diaspora-code')||'',busy=false,ready=false;
const status=(text,error=false)=>{$('status').textContent=text;$('status').classList.toggle('error',error);};
function render(){
 $('conversation').querySelectorAll('.message').forEach(x=>x.remove());$('welcome').hidden=history.length>0;
 for(const m of history){const box=document.createElement('article');box.className='message '+m.role;const name=document.createElement('div');name.className='speaker';name.textContent=m.role==='user'?'Tu':'Master';const text=document.createElement('div');text.className='message-text';text.textContent=m.content;box.append(name,text);
 if(m.rolls?.length){const list=document.createElement('div');list.className='dice';for(const r of m.rolls){const die=document.createElement('div');die.className='die-report';die.textContent=r.label+' · ['+r.dice.join(', ')+'] → '+r.total+(r.discarded.length?' (scartati: '+r.discarded.join(', ')+')':'');list.append(die)}box.append(list)}$('conversation').append(box)}
 try{localStorage.setItem('diaspora-session-v1',JSON.stringify(history));}catch{status('Memoria del browser piena: esporta la sessione.',true);}
 if(history.length)requestAnimationFrame(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'smooth'}));
 $('send').disabled=!ready||busy;$('input').disabled=busy;
}
async function check(){
 try{const response=await fetch('/api/status',{headers:{'X-Game-Code':code}});const data=await response.json();ready=data.configured&&data.authorized;$('login').hidden=!data.configured||ready;if(!data.configured)status('Il Master è in configurazione. Il proprietario deve ancora attivare l’IA.',true);else if(!ready)status('Inserisci il codice del tuo gruppo.');else status('Master pronto · IA gratuita');}catch{status('Connessione non riuscita. Riprova.',true);ready=false}render();
}
$('unlock').onclick=()=>{code=$('access').value;sessionStorage.setItem('diaspora-code',code);$('access').value='';check()};
$('access').addEventListener('keydown',e=>{if(e.key==='Enter')$('unlock').click()});
$('form').addEventListener('submit',async e=>{e.preventDefault();const text=$('input').value.trim();if(!text||busy||!ready)return;if(history.length>=99){status('Sessione lunga: esportala e riparti con un riepilogo.',true);return}busy=true;history.push({role:'user',content:text});$('input').value='';status('Il Master sta elaborando…');render();try{const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json','X-Game-Code':code},body:JSON.stringify({messages:history.map(({role,content})=>({role,content}))})});const data=await res.json();if(!res.ok)throw Error(data.error||'Errore');history.push({role:'assistant',content:data.reply,rolls:data.rolls});status('Master pronto · IA gratuita');}catch(e){history.pop();$('input').value=text;status(e.message||'Riprova.',true)}finally{busy=false;render();$('input').focus();}});
$('new').onclick=()=>{if(busy)return;if(history.length&&!confirm('Iniziare una nuova sessione? Esporta prima quella attuale se vuoi conservarla.'))return;history=[];render();$('input').focus()};
$('export').onclick=()=>{const text=history.map(m=>(m.role==='user'?'GIOCATORE':'MASTER')+'\n'+m.content+(m.rolls?.length?'\n'+m.rolls.map(r=>r.label+': '+r.dice.join(', ')+' → '+r.total).join('\n'):'')).join('\n\n-----\n\n');const url=URL.createObjectURL(new Blob([text||'La Diaspora – nuova sessione'],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='La-Diaspora-sessione.txt';a.click();URL.revokeObjectURL(url)};
document.querySelectorAll('[data-prompt]').forEach(x=>x.onclick=()=>{$('input').value=x.dataset.prompt;$('input').focus()});
$('input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&ready&&!busy){e.preventDefault();$('form').requestSubmit()}});
render();check();
