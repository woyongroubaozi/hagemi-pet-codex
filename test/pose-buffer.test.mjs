import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoseBuffer } from '../sidecars/pet/lib/director.mjs';

test('short parallel spikes do not displace a single task', () => {
  const show = createPoseBuffer();
  assert.equal(show('reading', 0), 'reading');
  assert.equal(show('busy', 1000), 'reading');
  assert.equal(show('swamped', 4000), 'reading');
  assert.equal(show('reading', 5000), 'reading');
  assert.equal(show('busy', 6000), 'reading');
  assert.equal(show('busy', 11000), 'busy');
  assert.equal(show('swamped', 12000), 'busy');
  assert.equal(show('swamped', 17000), 'busy');
  assert.equal(show('swamped', 20999), 'busy');
  assert.equal(show('swamped', 21000), 'swamped');
});
test('count oscillations stay on a stable busy pose while approval bypasses the filter', () => {
  const show = createPoseBuffer();
  show('idle',0);
  for (let i=1; i<=60; i++) {
    const actual = show(i%2 ? 'swamped':'busy',i*1000);
    if(i>=10) assert.equal(actual,'busy');
  }
  assert.equal(show('asking',60100),'asking');
  assert.equal(show('busy',60200),'busy');
  assert.equal(show('idle',61000),'busy');
  assert.equal(show('idle',64000),'busy');
  assert.equal(show('idle',70200),'idle');
});
test('single task changes settle while rapid tools cannot pin the idle pose', () => {
  const show = createPoseBuffer();
  show('idle',0);
  for(let i=1;i<10;i++) assert.equal(show(i%2?'reading':'busy',1000*i),'idle');
  assert.equal(show('writing',10000),'thinking');
  assert.equal(show('writing',19999),'thinking');
  assert.equal(show('writing',20000),'writing');
  assert.equal(show('running',29500),'writing');
  assert.equal(show('running',30000),'writing');
  assert.equal(show('running',31500),'running');
});
test('exit from parallel work survives a changing tool category', () => {
  const show = createPoseBuffer();
  show('swamped',0);
  for (let i=10;i<=14;i++) assert.equal(show(i%2?'writing':'reading',i*1000),'swamped');
  assert.equal(show('writing',15000),'thinking');
});
