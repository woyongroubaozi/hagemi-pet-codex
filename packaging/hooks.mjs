import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
const root=resolve(import.meta.dirname,'..');
const remove=process.argv[2]==='remove';
if(!remove&&process.argv[2]!=='install')throw Error('Use install or remove');
const dir=process.env.CODEX_HOME||join(homedir(),'.codex');
const file=join(dir,'hooks.json');
const quote=p=>{
  p=p.replaceAll('\\','/');
  if(/[&;|$%!\x60"<>^]/.test(p))throw Error('Unsupported path');
  return /[\s()]/.test(p)?'"'+p+'"':p;
};
const command=[join(root,'node.exe'),join(root,'sidecars/pet/approval-hook.mjs')].map(quote).join(' ');
const original=fs.existsSync(file)?fs.readFileSync(file,'utf8'):null;
const config=original===null?{}:JSON.parse(original.replace(/^\uFEFF/,''));
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
if(!object(config)||!object(config.hooks??={}))throw Error('Unexpected config');
let dirty=false;
for(const name of ['PermissionRequest','PostToolUse']){
 const groups=config.hooks[name]??[];
 if(!Array.isArray(groups))throw Error('Unexpected events');
 const own=h=>h?.type==='command'&&h.command===command;
 if(!groups.some(g=>g.hooks?.some(own))){
   if(remove)continue;
   config.hooks[name]=groups.concat({matcher:'.*',hooks:[{type:'command',command,async:true,timeout:3}]});
 }else{
   if(!remove)continue;
   config.hooks[name]=groups.flatMap(g=>{
     if(!g.hooks?.some(own))return [g];
     const hooks=g.hooks.filter(h=>!own(h));
     return hooks.length?[{...g,hooks}]:[];
   });
   if(!config.hooks[name].length)delete config.hooks[name];
 }
 dirty=true;
}
if(dirty){
 fs.mkdirSync(dir,{recursive:true});
 const tmp=file+'.'+randomUUID();
 fs.writeFileSync(tmp,JSON.stringify(config,null,2)+'\n',{flag:'wx'});
 if(original!==null){
   fs.copyFileSync(file,tmp+'.bak',fs.constants.COPYFILE_EXCL);
   if(fs.readFileSync(file,'utf8')!==original)throw Error('Configuration changed');
 }else if(fs.existsSync(file))throw Error('Configuration created concurrently');
 fs.renameSync(tmp,file);
}
