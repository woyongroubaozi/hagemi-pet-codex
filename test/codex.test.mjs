import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Session,category} from '../sidecars/pet/lib/codex-monitor.mjs';
import {windowsOf} from '../sidecars/pet/lib/codex-api.mjs';
import {CodexClient} from '../sidecars/pet/lib/codex-api.mjs';
import {Chat} from '../sidecars/pet/lib/chat.mjs';
test('official and local quota windows use matching units',()=>{
 const reset=Math.floor(Date.now()/1000)+3600;
 const a=windowsOf({primary:{windowDurationMins:300,usedPercent:25,resetsAt:reset}});
 assert.equal(a[0].remaining,.75);assert.equal(a[0].resetAt,reset*1000);
 assert.deepEqual(a,windowsOf({primary:{window_minutes:300,used_percent:25,resets_at:reset}}));
 assert.equal(windowsOf({secondary:{windowDurationMins:10080,usedPercent:0}})[0].window,'weekly');
 assert.deepEqual(windowsOf(null),[]);
});
test('local lifecycle, no snippets by default, usage and interruption',()=>{
 const s=new Session('fixture'),events=[];
 const put=(type,payload)=>s.accept({type,payload},e=>events.push(e.type));
 put('event_msg',{type:'task_started'});put('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'private'}]});
 put('response_item',{type:'custom_tool_call',name:'exec',input:'Get-Content file'});
 assert.equal(s.category,'reading');assert.deepEqual(s.recentTurns,[]);
 put('event_msg',{type:'token_count',info:{model_context_window:200,last_token_usage:{total_tokens:125}}});
 assert.equal(s.stats.contextUsed,125);
 put('event_msg',{type:'turn_aborted'});assert.equal(s.start,0);
 assert.deepEqual(events,['turn_start','tool','turn_end']);
});
test('subagent lifecycle and approval',()=>{
 const s=new Session('fixture'),events=[];
 s.accept({type:'session_meta',payload:{source:{subagent:{}}}},()=>{});
 for(const type of ['task_started','exec_approval_request','task_complete']){
   s.accept({type:'event_msg',payload:{type}},e=>events.push(e.type));
   assert.equal(s.waiting,type==='exec_approval_request');
 }
 assert.deepEqual(events,['subagent_start','subagent_done']);
 assert.equal(category({name:'exec',input:'tools.apply_patch'}),'writing');
});
test('Codex receives only requested image without Antigravity vision probe',async()=>{
 const ls=new CodexClient(),calls=[];
 ls.call=async(_,args)=>{calls.push(args);return {response:'happy|Hello!'}};
 const model={label:'Codex Auto',id:'Codex Auto'};
 const chat=new Chat({ls,models:{configs:[model],refresh:async()=>[model],resolve:()=>model},getLanguage:()=>'en',getSettings:()=>({ai:{models:[model.label]}})});
 await chat.send({text:'hello',image:'YWJj'});
 assert.equal(calls.length,1);assert.equal(calls[0].media[0].inlineData,'YWJj');
 assert.equal(chat.messages.at(-1).text,'Hello!');
});

test('guardian metadata suppresses events and context without matching ordinary text',()=>{
 for(const field of ['source','thread_source']){
   const s=new Session('fixture'),events=[];
   const put=(type,payload)=>s.accept({type,payload},e=>events.push(e.type),'snippets');
   put('session_meta',{[field]:{subagent:{other:'guardian'}}});
   put('event_msg',{type:'task_started'});
   put('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'private'}]});
   put('event_msg',{type:'exec_approval_request'});
   put('event_msg',{type:'task_complete'});
   assert.equal(s.guardian,true); assert.equal(s.start,0);
   assert.deepEqual(s.recentTurns,[]); assert.deepEqual(events,[]);
 }
 const user=new Session('guardian');
 user.accept({type:'session_meta',payload:{source:'vscode',cwd:'guardian'}},()=>{});
 user.accept({type:'event_msg',payload:{type:'task_started'}},()=>{});
 user.accept({type:'event_msg',payload:{type:'exec_approval_request'}},()=>{});
 assert.equal(user.waiting,true);
});
