import {watch,existsSync,readdirSync,statSync,openSync,readSync,closeSync} from 'node:fs';
import {join,basename} from 'node:path';
import {homedir} from 'node:os';
import {toolCategory} from './monitor.mjs';
import {windowsOf} from './codex-api.mjs';
import {Waits,signature,listenApprovals} from './approval.mjs';

export function category(p){
  const name=p.name||'';
  if(/request_user_input|request_permissions|ask_permission/.test(name))return 'asking';
  if(/spawn_agent|followup_task|wait_agent/.test(name))return 'delegating';
  if(/apply_patch|write_file/.test(name))return 'writing';
  if(/^(exec|exec_command|shell_command|shell)$/.test(name)){
    const command=String(p.input||p.arguments||'').slice(0,2000);
    if(/image_gen__/.test(command))return 'drawing';
    if(/web__run/.test(command))return 'searching';
    if(/apply_patch|Set-Content|WriteAll|Copy-Item|New-Item|Out-File/i.test(command))return 'writing';
    if(/Get-Content|Get-ChildItem|readFile|\brg\b|\bcat\b/i.test(command))return 'reading';
  }
  return toolCategory(name);
}

const CONFIRM_MS=5000;
export class Session {
  waits=new Waits();
  get waiting(){return this.waits.pending.size>0}
  constructor(file){Object.assign(this,{file,offset:0,tail:Buffer.alloc(0),last:0,start:0,toolCount:0,recentTools:[],recentTurns:[],stats:{},calls:new Set()})}
  accept({type,payload:p,timestamp},emit,level='minimal'){
    if(!p)return;
    const t=Date.parse(timestamp)||Date.now();
    if(this.guardian){
      if(type==='event_msg' && ['task_started','turn_started'].includes(p.type)){
        this.last=t;
        this.currentReview={at:t,root:p.root_turn_id,turn:p.turn_id};
        this.reviews.push(this.currentReview);
      }else if(type==='event_msg' && ['task_complete','turn_complete','turn_aborted','error'].includes(p.type)){
        const review=this.currentReview;
        if(review&&(!p.turn_id||!review.turn||review.turn===p.turn_id)){
          review.ended=t;
          this.currentReview=null;
        }
      }
      return;
    }
    const event=(type,extra={})=>emit({type,...extra});
    if(type==='session_meta'){
      this.id=p.id||p.session_id;
      // Only skip Codex's internal reviewer, never approval events on a user thread.
      if ([p.source, p.thread_source].some(source =>
        source?.subagent?.other === 'guardian' || source?.subagent === 'guardian')) {
        this.guardian = true;
        this.parent=p.parent_thread_id;
        this.reviews=[];
        this.last=t;
        return;
      }
      this.sub=!!(p.source?.subagent||p.source==='subagent'||p.thread_source?.subagent);
      this.workspace=basename(p.cwd||'');return;
    }
    if(type==='turn_context'){
      this.stats.model=p.model;
      if(!p.turn_id||!this.waits.turn||p.turn_id===this.waits.turn){
        this.reviewer=p.approvals_reviewer;
        this.reviewTurn=p.turn_id||this.waits.turn;
      }
      return;
    }
    if(type==='token_usage_record'){this.stats.model=p.model||this.stats.model;return}
    if(type==='response_item'&&p.type==='message'&&level!=='minimal'&&['user','assistant'].includes(p.role)){
      const text=(p.content||[]).filter(c=>['input_text','output_text'].includes(c.type)).map(c=>c.text).join(' ').trim();
      if(!text||/^<(environment_context|permissions|turn_aborted)|^# AGENTS\.md/.test(text))return;
      if(p.role==='user')this.title=text.slice(0,70);
      if(level==='snippets'){
        this.recentTurns.push({role:p.role==='user'?'user':'agent',text:text.slice(0,1000)});
        this.recentTurns=this.recentTurns.slice(-6);
      }
      return;
    }
    if(type==='response_item'&&['custom_tool_call','function_call','web_search_call','image_generation_call'].includes(p.type)){
      this.start||=t;this.last=t;this.toolCount++;
      this.lastTool=p.name||p.type;this.category=category({...p,name:this.lastTool});
      this.toolAt=t;
      let args=p.arguments??p.input;
      if(typeof args==='string' && args.startsWith('{'))try{args=JSON.parse(args)}catch{}
      this.waits.call(p.call_id,signature(p.name,args));
      if(this.category==='asking')this.waits.open(p.call_id,'',/user_input/.test(this.lastTool)?'input':'approval');
      this.recentTools=[...this.recentTools.slice(-5),this.lastTool];
      event('tool',{category:this.category,name:this.lastTool});return;
    }
    if(type==='response_item'&&p.type?.endsWith('_call_output')){this.waits.done(p.call_id);this.last=t;return}
    if(type==='compacted'){event('compact');return}
    if(type!=='event_msg')return;
    this.last=t;
    switch(p.type){
      case 'task_started':case 'turn_started':
        this.waits.start(p.turn_id);
        this.rootTurn=p.root_turn_id||p.turn_id;
        this.reviewer=this.reviewTurn===p.turn_id?this.reviewer:undefined;
        this.start=t;this.toolCount=0;this.category=null;this.recentTools=[];this.title='';
        event(this.sub?'subagent_start':'turn_start');break;
      case 'token_count':{
        const u=p.info?.last_token_usage;
        if(u)Object.assign(this.stats,{contextUsed:u.total_tokens,contextMax:p.info.model_context_window,cacheRead:u.cached_input_tokens,cacheHitRate:u.input_tokens?u.cached_input_tokens/u.input_tokens:null});
        if(!p.rate_limits?.limit_id||p.rate_limits.limit_id==='codex'){
          const buckets=windowsOf(p.rate_limits);
          if(buckets.length)this.quota={at:t,buckets};
        }
        break;
      }
      case 'item_completed':{
        const item=p.item||{};
        if(item.id && ['CommandExecution','FileChange','McpToolCall','DynamicToolCall'].includes(item.type)){
          this.waits.done(item.id,'',p.turn_id);
        }
        if(item.type==='ContextCompaction')event('compact');
        if(item.type==='FileChange'){this.category='writing';this.toolAt=t}
        if(item.type==='CommandExecution'&&item.exit_code>0)event('step_error');
        if(item.type==='AgentMessage'&&p.completed_at_ms>p.started_at_ms&&p.content_token_count)
          this.stats.speed=1000*p.content_token_count/(p.completed_at_ms-p.started_at_ms);
        break;
      }
      case 'request_permissions':case 'exec_approval_request':case 'apply_patch_approval_request':case 'request_user_input':
        this.start||=t;
        this.waits.open(p.call_id||p.tool_use_id||p.request_id||p.id,'',p.type==='request_user_input'?'input':'approval',p.turn_id);break;
      case 'approval_response':case 'exec_approval_response':case 'apply_patch_approval_response':case 'request_permissions_response':case 'user_input_response':
        this.waits.done(p.call_id||p.tool_use_id||p.request_id||p.id,'',p.turn_id);break;
      case 'task_complete':case 'turn_complete':case 'turn_aborted':case 'error':
        if(this.start)event(this.sub?'subagent_done':'turn_end',{toolCount:this.toolCount,durationMs:t-this.start,termination:p.type==='error'?'ERROR':p.type==='turn_aborted'?'CANCEL':'OK',recentTools:this.recentTools,recentTurns:this.recentTurns,title:this.title});
        this.waits.end(p.turn_id||this.waits.turn);
        this.start=0;this.category=null;break;
    }
  }
  read(emit,level,initial){
    const size=statSync(this.file).size;
    if(size===this.offset)return;
    if(size<this.offset){this.offset=0;this.tail=Buffer.alloc(0)}
    const fd=openSync(this.file,'r');
    try{
      const parse=line=>{try{const row=JSON.parse(line);this.accept(row,initial?()=>{}:emit,level)}catch{}};
      if(!this.offset&&size>2097152){
        const head=Buffer.alloc(262144);readSync(fd,head,0,head.length,0);
        parse(head.toString().split('\n')[0]);
        this.offset=size-2097152;this.skip=true;
      }
      const buf=Buffer.alloc(Math.min(size-this.offset,4194304));
      const n=readSync(fd,buf,0,buf.length,this.offset);this.offset+=n;
      const bytes=Buffer.concat([this.tail,buf.subarray(0,n)]);
      let start=0,end;
      while((end=bytes.indexOf(10,start))!==-1){
        if(!this.skip)parse(bytes.toString('utf8',start,end));
        this.skip=false;start=end+1;
      }
      this.tail=Buffer.from(bytes.subarray(start));
      if(this.tail.length>8388608){this.tail=Buffer.alloc(0);this.skip=true}
    }finally{closeSync(fd)}
  }
}
export class Monitor {
  guardians=new Set();
  detached=new Map();
  hook(e){
    if(this.guardians.has(e.session))return;
    const s=[...this.sessions.values()].find(x=>x.id===e.session);
    const waits=s?.waits||this.detached.get(e.session)||new Waits();
    if(e.kind==='open')waits.open(e.id,e.sig,'approval',e.turn||waits.turn,{at:Date.now()});
    else waits.done(e.id,e.sig,e.turn);
    if(!s && waits.pending.size)this.detached.set(e.session,waits);
    else this.detached.delete(e.session);
  }
  visible(id,waits,s,now,reviews){
    const pending=[...waits.pending.values()];
    const hooks=pending.filter(r=>r.hook&&!r.hook.visible);
    for(const r of hooks){
      const human=s?.reviewer==='user'&&(!r.turn||r.turn===s.reviewTurn);
      const {automatic,repeatedAt}=r.hook;
      // A retry during review is not evidence of a human prompt. Check the
      // transcript timestamp even if the completion arrived after the hook.
      if(human||(automatic?.ended && repeatedAt>=automatic.ended)){
        r.hook.visible=true;
      }
    }
    // Guardian has its own turn ID. Match one hook per start, even for
    // simultaneous calls. Keep the match while the approved command runs.
    for(const review of reviews.get(id)||[]){
      if(review.used)continue;
      let best,delta=CONFIRM_MS;
      for(const r of hooks){
        if(r.hook.visible||r.hook.automatic)continue;
        const root=s?.rootTurn||r.turn;
        if(root&&review.root&&root!==review.root)continue;
        const d=Math.abs(r.hook.at-review.at);
        if(d<=delta){best=r;delta=d}
      }
      if(best){best.hook.automatic=review;review.used=true}
    }
    for(const r of hooks)if(!r.hook.automatic&&now-r.hook.at>=CONFIRM_MS)r.hook.visible=true;
    return pending.filter(r=>!r.hook||r.hook.visible);
  }
  constructor(options){Object.assign(this,options);this.root=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'sessions');this.sessions=new Map();this.boot=Date.now()}
  setHostFocus(){}
  ignoreNew(){}
  discover(){
    for(let i=0;i<3;i++){
      const d=new Date(Date.now()-86400000*i);
      const dir=join(this.root,String(d.getFullYear()),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0'));
      if(!existsSync(dir))continue;
      for(const file of readdirSync(dir)){
        if(!/^rollout-.*\.jsonl$/.test(file))continue;
        const path=join(dir,file);
        if(!this.sessions.has(path)&&Date.now()-statSync(path).mtimeMs<3600000)this.sessions.set(path,new Session(path));
      }
    }
  }
  tick(initial=false,notice=null){
    try{
      const now=Date.now(),level=this.context();
      if(!this.scan||now-this.scan>30000){this.discover();this.scan=now}
      const reviews=new Map();
      for(const [path,s] of this.sessions){
        if(level!=='snippets')s.recentTurns=[];
        if(level==='minimal')s.title='';
        try{s.read(this.onEvent,level,initial)}catch{this.sessions.delete(path);continue}
        if(s.guardian){
          this.guardians.add(s.id);this.detached.delete(s.id);
          s.reviews=s.reviews.filter(r=>!r.used&&now-r.at<=2*CONFIRM_MS);
          if(s.parent&&s.reviews.length)reviews.set(s.parent,[...reviews.get(s.parent)||[],...s.reviews]);
          if(now-s.last>3600000)this.sessions.delete(path);
          continue;
        }
        const early=this.detached.get(s.id);
        if(early){
          for(const e of early.pending.values())s.waits.open(e.id,e.sig,e.kind,e.turn,e.hook);
          this.detached.delete(s.id);
        }
        if(!s.waiting&&s.last&&now-s.last>3600000)this.sessions.delete(path);
      }
      if(notice)this.hook(notice);
      const all=[...this.sessions.values()].filter(s=>!s.guardian).sort((a,b)=>b.last-a.last);
      const waiting=new Map();
      for(const [id,w,s] of [...all.map(s=>[s.id,s.waits,s]),...this.detached]){
        if(!w.pending.size)continue;
        const visible=this.visible(id,w,s,now,reviews);
        if(visible.length)waiting.set(w,visible);
      }
      const active=all.filter(s=>waiting.has(s.waits)||(s.start&&now-s.last<1200000));
      const requests=[...waiting.values()].flat();
      const approvals=requests.filter(r=>r.kind==='approval').length;
      const main=active.filter(s=>!s.sub),f=main[0]||active[0]||all[0];
      const q=all.map(s=>s.quota).filter(Boolean).sort((a,b)=>b.at-a.at)[0];
      if(q&&q.at>(this.lastQuota||0)){this.lastQuota=q.at;this.onQuota(q)}
      const focus=f&&{id:f.file,workspace:f.workspace,turnSteps:f.toolCount,runTimeMs:active.includes(f)?now-f.start:0,stats:f.stats};
      this.onFacts({focus,connected:existsSync(this.root),running:main.length,subagents:active.length-main.length,
        longestRunMs:Math.max(0,...active.map(s=>s.start?now-s.start:0)),waiting:requests.length>0,
        waitCount:requests.length,waitingSessions:waiting.size,approvals,
        idleMs:now-(f?.last||this.boot),category:active.includes(f)&&f.category!=='asking'&&now-f.toolAt<4500?f.category:null,
        title:f?.title,recentTurns:f?.recentTurns,recentTools:f?.recentTools,lastTool:f?.lastTool,toolCount:f?.toolCount||0});
    }catch(error){this.onError?.(error)}
  }
  start(){
    this.tick(true);
    this.approvalServer=listenApprovals(e=>this.tick(false,e));
    try{
      this.watcher=watch(this.root,{recursive:true},(_,name)=>{
        if(!name||!/^rollout-.*\.jsonl$/.test(basename(name)))return;
        const path=join(this.root,name);
        if(!this.sessions.has(path))this.sessions.set(path,new Session(path));
      });
      this.watcher.on('error',()=>this.watcher.close());
    }catch{}
    this.timer=setInterval(()=>this.tick(),1000);
  }
  stop(){clearInterval(this.timer);this.watcher?.close();this.approvalServer?.close()}
}
