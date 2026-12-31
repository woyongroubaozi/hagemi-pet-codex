import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Waits,notice,signature} from '../sidecars/pet/lib/approval.mjs';
import {Monitor,Session} from '../sidecars/pet/lib/codex-monitor.mjs';
import {chooseState} from '../sidecars/pet/lib/director.mjs';
function harness(){
  let facts;
  const m=new Monitor({context:()=> 'minimal',onQuota(){},onEvent(){},onFacts:f=>facts=f});
  m.discover=()=>{};
  m.onError=e=>{throw e};
  const add=id=>{
    const s=new Session(id);s.id=id;s.read=()=>{};
    s.start=s.last=Date.now()-3*3600000;
    s.waits.start('turn');
    m.sessions.set(id,s);
    return s;
  };
  const tick=e=>{m.tick(false,e);return [facts.waitCount,facts.waitingSessions,chooseState(facts,{mood:'ok'})]};
  return {m,add,tick};
}
const hook=(session,id,kind='open')=>({kind,session,turn:'turn',id,sig:''});
test('parallel approvals outlive inactivity and unrelated results; just one session ends',()=>{
 const {tick,add}=harness();
 const a=add('a'),b=add('b');
 a.waits.open('1');a.waits.open('2');b.waits.open('1');
 assert.deepEqual(tick(),[3,2,'asking']);
 a.accept({type:'response_item',payload:{type:'function_call_output',call_id:'different'}},()=>{});
 assert.deepEqual(tick(),[3,2,'asking']);
 assert.deepEqual(tick(hook('a','1','done')),[2,2,'asking']);
 a.accept({type:'event_msg',payload:{type:'turn_aborted',turn_id:'turn'}},()=>{});
 assert.deepEqual(tick(),[1,1,'asking']);
 assert.deepEqual(tick(hook('a','2')),[1,1,'asking']);
 assert.equal(tick(hook('b','1','done'))[0],0);
});
test('tool requests are linked to exact output, including denial and concurrent input',()=>{
 const s=new Session('user');
 const item=p=>s.accept({type:'response_item',payload:p},()=>{});
 item({type:'function_call',name:'request_permissions',call_id:'A'});
 item({type:'function_call',name:'request_user_input',call_id:'B'});
 item({type:'function_call',name:'exec_command',call_id:'C'});
 item({type:'function_call_output',call_id:'C'});
 assert.equal(s.waits.pending.size,2);
 item({type:'function_call_output',call_id:'A',output:'denied'});
 assert.equal(s.waiting,true);
 item({type:'function_call_output',call_id:'B'});
 assert.equal(s.waiting,false);
});
test('permissions without call ids match by arguments, never by order',()=>{
 const w=new Waits();w.start('t');
 const sig=cmd=>signature('Bash',{command:cmd,description:'approval'});
 w.call('a',signature('exec_command',{cmd:'one'}));
 w.open('',sig('one'));w.open('',sig('two'));
 w.done('b',sig('two'));
 assert.deepEqual([...w.pending.keys()],['a']);
 w.done('a');w.open('a',sig('one'));assert.equal(w.pending.size,0);
 w.done('c',sig('early'));w.open('',sig('early'));assert.equal(w.pending.size,0);
});
test('guardian and sensitive fields are excluded; identical command in separate turns remains scoped',()=>{
 const p={session_id:'s',hook_event_name:'PermissionRequest',turn_id:'t',tool_name:'Bash',tool_input:{command:'SECRET'},tool_response:'SECRET'};
 assert.equal(notice({...p,agent_type:'guardian'}),undefined);
 assert.ok(!JSON.stringify(notice(p)).includes('SECRET'));
 const w=new Waits();w.start('t');w.open('A');w.start('next');w.open('B');w.done('B','','t');
 assert.deepEqual([...w.pending.keys()],['B']);
});
test('hook-only sessions and guardian exclusions',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const {m,tick}=harness();m.guardians.add('hidden');
 assert.equal(tick(hook('hidden','a'))[0],0);
 assert.equal(tick(hook('a','1'))[0],0);
 assert.equal(tick(hook('b','1'))[0],0);
 tick(hook('c','1'));tick(hook('c','1','done'));
 t.mock.timers.tick(4999);assert.equal(tick()[0],0);
 t.mock.timers.tick(1);assert.deepEqual(tick(),[2,2,'asking']);
 assert.deepEqual(tick(hook('b','1','done')),[1,1,'asking']);
 assert.equal(tick(hook('a','1','done'))[0],0);
});
test('guardian matches one parent and root, human and explicit requests stay immediate',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const {tick,add}=harness();
 const a=add('a'),b=add('b'),g=add('g');
 for(const s of [a,b,g])s.last=Date.now();
 const put=(s,type,payload)=>s.accept({type,payload},()=>{});
 put(g,'session_meta',{id:'g',parent_thread_id:'a',source:{subagent:{other:'guardian'}}});
 put(b,'turn_context',{turn_id:'turn',approvals_reviewer:'user'});
 assert.equal(tick(hook('a','auto'))[0],0);
 put(g,'event_msg',{type:'task_started',root_turn_id:'turn'});
 assert.deepEqual(tick(hook('b','manual')),[1,1,'asking']);
 tick(hook('b','manual','done'));
 put(g,'event_msg',{type:'task_started',root_turn_id:'old'});
 tick(hook('a','unknown'));
 t.mock.timers.tick(6000);
 assert.deepEqual(tick(),[1,1,'asking']);
 assert.equal(tick(hook('a','unknown','done'))[0],0);
 put(a,'event_msg',{type:'exec_approval_request',call_id:'auto'});
 assert.deepEqual(tick(),[1,1,'asking']);
 assert.equal(tick(hook('a','auto','done'))[0],0);
});
for(const mode of ['reviewer','repeat','idless','late completion','auto only']){
 test('guardian handoff: '+mode,t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {tick,add}=harness();
  const a=add('a'),g=add('g');
  a.last=g.last=Date.now();
  const put=(s,type,payload,at=Date.now())=>s.accept({type,payload,timestamp:new Date(at).toISOString()},()=>{});
  put(a,'turn_context',{turn_id:'turn',approvals_reviewer:'auto_review'});
  put(g,'session_meta',{id:'g',parent_thread_id:'a',source:{subagent:{other:'guardian'}}});
  put(g,'event_msg',{type:'task_started',root_turn_id:'turn',turn_id:'guard'});
  const request={...hook('a',mode==='idless'?'':'cmd'),sig:'abc'};
  assert.equal(tick(request)[0],0);
  t.mock.timers.tick(100);
  assert.equal(tick(request)[0],0);
  t.mock.timers.tick(6000);
  assert.equal(tick()[0],0);
  const completed=Date.now();
  const end=()=>put(g,'event_msg',{type:'task_complete',turn_id:'guard'},completed);
  if(mode!=='late completion')end();
  t.mock.timers.tick(100);
  assert.equal(tick()[0],0);
  if(mode==='reviewer')put(a,'turn_context',{turn_id:'turn',approvals_reviewer:'user'});
  else if(mode!=='auto only')tick(request);
  if(mode==='late completion')end();
  if(mode!=='auto only'){
    assert.deepEqual(tick(),[1,1,'asking']);
    assert.deepEqual(tick(request),[1,1,'asking']);
  }
  t.mock.timers.tick(6000);
  assert.equal(tick()[0],mode==='auto only'?0:1);
  const [count,,state]=tick({...request,kind:'done',id:'cmd'});
  assert.equal(count,0);
  assert.notEqual(state,'asking');
  assert.equal(a.waits.pending.size,0);
 });
}
