import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayQuotaRun} from '../src/play-quota.js';

const quota={limitMinutes:20,usedMs:0,remainingMs:1200000,windowEndsAt:null,revision:1};
const create=request=>new PlayQuotaRun({request,accountId:'account',onStatus(){},onExpired(){}});

test('a quota lease starts when its response arrives instead of when the request was sent',async()=>{
 const originalNow=Date.now;let now=1000;Date.now=()=>now;
 const run=create(async()=>{now+=2500;return {quota,leaseMs:12000};});
 try{
  const response=await run.command('start',{active:false});
  assert.equal(response.sentAt,1000);assert.equal(response.receivedAt,3500);
  run.accept(response);assert.equal(run.deadline,15500);
  run.accept({...response,receivedAt:20000});assert.equal(run.deadline,15500);
 }finally{Date.now=originalNow;clearTimeout(run.expiryTimer);}
});

test('a failed or timed-out start sends an abandon before leaving an orphan lease',async()=>{
 const actions=[],run=create(async(_path,options)=>{const {action}=options.body;actions.push(action);if(action==='start')throw new DOMException('Timed out','AbortError');return {quota,leaseMs:12000};});
 await assert.rejects(run.start(),{name:'AbortError'});
 assert.deepEqual(actions,['start','abandon']);assert.equal(run.stopped,'abandon');
});

test('a failed resume restores the paused heartbeat instead of leaving server play active',async()=>{
 const actions=[],run=create(async(_path,options)=>{const body=options.body;actions.push([body.action,body.active]);if(body.action==='resume')throw new Error('Network failed');return {quota,leaseMs:12000};});
 await assert.rejects(run.resume(),/Network failed/);
 assert.equal(run.active,false);assert.deepEqual(actions,[['resume',true],['heartbeat',false]]);
});

test('resume asks the server to activate play before the client continues',async()=>{
 const actions=[],run=create(async(_path,options)=>{const body=options.body;actions.push(body);return {quota,leaseMs:12000};});
 try{
  assert.equal(await run.resume(),true);assert.deepEqual(actions.map(body=>[body.action,body.active]),[['resume',true]]);assert.equal(run.active,true);
 }finally{await run.stop('finish');}
});

test('a pending resume cannot emit an active heartbeat or accept a conflicting pause',async()=>{
 const actions=[];let releaseResume,resumeReceived;
 const heldResume=new Promise(resolve=>{releaseResume=resolve;}),received=new Promise(resolve=>{resumeReceived=resolve;});
 const run=create(async(_path,options)=>{
  const body=options.body;actions.push([body.action,body.active]);
  if(body.action==='resume'){resumeReceived();await heldResume;}
  return {quota,leaseMs:12000};
 });
 try{
  await run.start();
  const resuming=run.resume();await received;
  await run.pulse();await run.setActive(false);
  assert.deepEqual(actions,[['start',false],['resume',true]]);
  releaseResume();assert.equal(await resuming,true);assert.equal(run.active,true);
 }finally{releaseResume();await run.stop('finish');}
});

test('a fresh heartbeat renews a lease even when its response arrives on the old deadline',async()=>{
 const originalNow=Date.now;let now=1000;Date.now=()=>now;
 const run=create(async()=>({quota,leaseMs:12000}));
 try{
  await run.start();assert.equal(run.deadline,13000);
  now=13000;await run.pulse();
  assert.equal(run.expired,false);assert.equal(run.deadline,25000);assert.equal(run.acknowledged,2);
 }finally{Date.now=originalNow;clearTimeout(run.expiryTimer);clearInterval(run.heartbeatTimer);}
});
