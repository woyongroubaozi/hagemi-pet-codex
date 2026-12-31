// Passive observer. No stdout, no decisions, no transcript or command text on disk.
import {connect} from 'node:net';
import {notice,pipe} from './lib/approval.mjs';
try {
  let input='';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input+=chunk;
  const e=notice(JSON.parse(input));
  if(e){
    const socket=connect(pipe);
    socket.on('error',()=>{});
    socket.setTimeout(800,()=>socket.destroy());
    socket.once('connect',()=>socket.end(JSON.stringify(e)));
  }
} catch {}

