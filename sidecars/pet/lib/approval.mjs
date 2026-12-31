import {createHash, randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {homedir} from 'node:os';

export const pipe = '\\\\.\\pipe\\HagemiCodex-' + createHash('sha256').update(homedir().toLowerCase()).digest('hex').slice(0,20);
function sorted(value) {
  if(Array.isArray(value))return value.map(sorted);
  if(value && typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])]));
  return value;
}
export function signature(name, input) {
  if(!name || input==null)return '';
  const tool=/^(exec_command|shell_command|shell|Bash)$/i.test(name)?'Bash':name;
  const args=tool==='Bash'||tool==='apply_patch' ? input.command??input.cmd??input.patch??input : sorted(input);
  return createHash('sha256').update(JSON.stringify([tool,args])).digest('hex');
}
export function notice(p){
  if(!p?.session_id || p.agent_type==='guardian')return;
  const kind={PermissionRequest:'open',PostToolUse:'done'}[p.hook_event_name];
  if(!kind)return;
  const fileId=String(p.transcript_path||'').match(/-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i)?.[1];
  return {kind,session:fileId||p.agent_id||p.session_id,turn:p.turn_id||'',
    id:p.tool_use_id||p.call_id||p.request_id||'',sig:signature(p.tool_name,p.tool_input),at:Date.now()};
}

// Requests belong to one thread. Never let a different call's result clear the whole set.
export class Waits {
  constructor(){this.pending=new Map();this.calls=new Map();this.closed=new Map();this.ended=new Set();this.turn='';this.recent=new Map()}
  start(turn){
    if(turn && this.turn===turn)return;
    this.end(this.turn);
    this.turn=turn||'';
  }
  end(turn){
    if(turn && this.turn && turn!==this.turn)return;
    if(turn)this.ended.add(turn);
    if(this.ended.size>64)this.ended.delete(this.ended.values().next().value);
    this.pending.clear();this.calls.clear();this.closed.clear();this.recent.clear();this.turn='';
  }
  call(id,sig){
    if(!id||!sig||this.closed.has(id))return;
    this.calls.set(id,sig);
    const entry=[...this.pending].find(([,e])=>!e.id && e.sig===sig);
    if(entry){this.pending.delete(entry[0]);this.pending.set(id,{...entry[1],id})}
  }
  open(id,sig='',kind='approval',turn=this.turn,hook){
    if(turn&&this.ended.has(turn))return;
    if(turn && this.turn && this.turn!==turn)return;
    if(turn)this.turn=turn;
    if(!id && sig)id=[...this.calls].find(([key,value])=>value===sig&&!this.pending.has(key))?.[0];
    if(!id && sig && Date.now()-(this.recent.get(sig)||0)<1500)return;
    if(id&&this.closed.has(id))return;
    let existing=id&&this.pending.get(id);
    // PermissionRequest can omit the call ID. Reuse only an unambiguous
    // guardian request in this turn, after checking unused calls above.
    if(!existing&&hook&&sig){
      const matches=[...this.pending.values()].filter(r=>r.sig===sig&&(!id||!r.id));
      if(matches.length===1&&matches[0].hook?.automatic){
        existing=matches[0];
        if(id)this.call(id,sig);
      }
    }
    if(existing){
      // An explicit request in the transcript supersedes a provisional hook.
      if(!hook)delete existing.hook;
      else if(existing.hook?.automatic)existing.hook.repeatedAt=hook.at;
      return;
    }
    if(id && !sig)sig=this.calls.get(id)||'';
    const key=id||randomUUID();
    this.pending.set(key,{id,sig,kind,turn,hook});
  }
  done(id,sig='',turn=this.turn){
    if(turn&&this.turn&&turn!==this.turn)return;
    if(id&&this.closed.has(id)&&(!sig||this.closed.get(id)===sig))return;
    sig ||= this.calls.get(id);
    if(sig)this.recent.set(sig,Date.now());
    if(id){this.closed.set(id,sig);this.calls.delete(id)}
    if(id&&this.pending.delete(id))return;
    if(!sig)return;
    const entry=[...this.pending].find(([,e])=>e.sig===sig&&(!id||!e.id));
    if(entry)this.pending.delete(entry[0]);
  }
}

export function listenApprovals(receive,address=pipe){
  const server=createServer(socket=>{
    let text='';
    socket.setEncoding('utf8').setTimeout(1200,()=>socket.destroy());
    socket.on('error',()=>{});
    socket.on('data',part=>{text+=part;if(text.length>2048)socket.destroy()});
    socket.on('end',()=>{
      try{
        const e=JSON.parse(text);
        if(!['open','done'].includes(e.kind)||!e.session||![e.session,e.turn,e.id,e.sig].every(x=>typeof x==='string'&&x.length<=256))return;
        receive(e);
      }catch{}
    });
  });
  server.on('error',()=>{});
  return server.listen(address);
}
