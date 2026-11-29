import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.js';
import {seedAccounts,testDatabase} from './helpers/database.mjs';
import {playSession} from './helpers/play-session.mjs';

const source=process.env.TEST_DATABASE_URL||process.env.DATABASE_URL;
const DAY=86400000;
let now=Date.parse('2026-11-28T12:00:00Z'),db,server,base,seed,admin,player,secondDevice,other;
class Client {
 cookie='';
 csrf='';
 async call(path,method='GET',body,headers={}){
  const response=await fetch(base+'/api'+path,{method,headers:{Cookie:this.cookie,
   ...(method==='GET'?{}:{'Content-Type':'application/json','X-CSRF-Token':this.csrf}),...headers},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const cookie=response.headers.getSetCookie()[0];
  if(cookie)this.cookie=cookie.split(';')[0];
  const data=await response.json();
  if(data.csrfToken)this.csrf=data.csrfToken;
  return {status:response.status,data};
 }
 async login(account){
  await this.call('/auth/session');
  assert.equal((await this.call('/auth/login','POST',{identifier:account.username,password:seed.password})).status,200);
  return this;
 }
}
before(async()=>{
 if(!source)return;
 db=await testDatabase(source,`havaas_quota_${process.pid}`);
 seed=await seedAccounts(db.pool);
 server=createApp({pool:db.pool,secret:'quota-test-secret-at-least-thirty-two-characters',playQuotaClock:()=>now}).listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 base=`http://127.0.0.1:${server.address().port}`;
 [admin,player,secondDevice,other]=await Promise.all([seed.users.admin,seed.users.user,seed.users.user,seed.users.otherUser].map(account=>new Client().login(account)));
});
after(async()=>{
 if(!db)return;
 await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
 await db.close();
});
const own=async(client=player)=>(await client.call('/play-quota')).data.quota;
const change=(id,body,client=admin)=>client.call(`/users/${id}/play-quota`,'PATCH',body);
const runPath=()=>`/play-quota/runs/${randomUUID()}`;
const stamp=ms=>new Date(ms).toISOString();
function send(path,action,sequence,extra={},client=player){return client.call(path,'POST',{action,sequence,...extra});}

test('quota starts on admission, accounts for active time once and lets an admitted game finish past its limit',{skip:!source},async()=>{
 assert.deepEqual(await own(),{limitMinutes:20,usedMs:0,remainingMs:1200000,windowEndsAt:null,revision:1});
 assert.equal(await own(admin),null);
 const userId=seed.users.user.id,sessionPath=`/children/${seed.children[0].id}/sessions`,options={gameId:'traffic',kind:'baseline'};
 assert.equal((await player.call(sessionPath,'POST',options)).data.code,'CLIENT_UPDATE_REQUIRED');
 assert.equal((await change(userId,{limitMinutes:1,expectedRevision:1},player)).status,403);
 assert.equal((await change(seed.users.admin.id,{limitMinutes:1,expectedRevision:1})).data.code,'PLAY_QUOTA_EXEMPT');
 assert.equal((await change(userId,{limitMinutes:2.5,expectedRevision:1})).status,400);
 assert.equal((await change(userId,{limitMinutes:1,expectedRevision:1})).data.quota.remainingMs,60000);
 assert.equal((await change(userId,{limitMinutes:2,expectedRevision:1})).status,409);

 const prepared=await player.call(sessionPath,'POST',{...options,clientPlayQuotaVersion:1});
 assert.equal(prepared.status,201);
 const completion=`${sessionPath}/${prepared.data.id}/complete`,result={result:playSession(prepared.data)};
 assert.equal((await player.call(completion,'POST',result)).data.code,'PLAY_RUN_REQUIRED');
 assert.equal((await own()).windowEndsAt,null);
 now+=3000;
 const candidates=[runPath(),runPath()];
 const replies=await Promise.all(candidates.map((path,index)=>send(path,'start',1,{sessionId:prepared.data.id},index?secondDevice:player)));
 const winner=replies.findIndex(reply=>reply.status===200),path=candidates[winner],started=now;
 assert.equal(replies[1-winner].data.code,'PLAY_RUN_BUSY');
 assert.equal(replies[winner].data.quota.windowEndsAt,stamp(started+DAY));

 now+=4000;
 const paused=await send(path.replace(/[^/]+$/,id=>id.toUpperCase()),'heartbeat',3,{active:false});
 assert.equal(paused.data.quota.usedMs,4000);
 now+=4000;
 assert.equal((await send(path,'heartbeat',2,{active:true})).data.quota.usedMs,4000);
 now+=30000;
 assert.equal((await own(secondDevice)).usedMs,4000);
 assert.equal((await send(path,'heartbeat',4,{active:true})).data.code,'PLAY_LEASE_EXPIRED');
 assert.equal((await send(path,'resume',5,{active:true},other)).status,409);
 assert.equal((await send(path,'resume',5,{active:true})).status,200);
 for(let sequence=6;sequence<21;sequence++){
  now+=4000;
  assert.equal((await send(path,'heartbeat',sequence,{active:true})).status,200);
 }
 assert.equal((await own()).usedMs,64000);
 assert.equal((await own()).remainingMs,0);
 assert.equal((await player.call(sessionPath,'POST',{...options,clientPlayQuotaVersion:1})).data.code,'PLAY_QUOTA_EXHAUSTED');
 const lock=await db.pool.connect();
 let timeout,completionRequests;
 try{
  await lock.query('BEGIN');
  // A quota admission takes this lock through its game_session_id foreign key.
  await lock.query('SELECT id FROM game_sessions WHERE id=$1 FOR KEY SHARE',[prepared.data.id]);
  completionRequests=Promise.all([player,secondDevice].map(client=>client.call(completion,'POST',result)));
  const completed=await Promise.race([
   completionRequests,
   new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Completion waited for the admission key lock')),4000);}),
  ]);
  assert.deepEqual(completed.map(reply=>reply.status),[200,200]);
  assert.deepEqual(completed[0].data.record,completed[1].data.record);
 }finally{
  clearTimeout(timeout);
  try{await lock.query('ROLLBACK');}finally{lock.release();}
  await completionRequests?.catch(()=>{});
 }
 assert.equal((await send(path,'finish',21)).status,200);
 assert.equal((await send(runPath(),'start',1)).data.code,'PLAY_QUOTA_EXHAUSTED');
 assert.equal((await own(other)).remainingMs,1200000);
 assert.equal((await admin.call(sessionPath,'POST',options)).status,201);
});

test('quota rolls over during play, applies admin edits and releases an expired run for a different device',{skip:!source},async()=>{
 const userId=seed.users.user.id,accountPath=`/users/${userId}`,oldWindow=(await own()).windowEndsAt;
 now=Date.parse(oldWindow)-5000;
 const changed=await change(userId,{limitMinutes:2,expectedRevision:2});
 assert.equal(changed.data.quota.usedMs,64000);
 const first=runPath();
 assert.equal((await send(first,'start',1)).status,200);
 now+=8000;
 const across=await send(first,'heartbeat',2,{active:true});
 assert.equal(across.data.quota.usedMs,3000);
 assert.equal(across.data.quota.windowEndsAt,stamp(Date.parse(oldWindow)+DAY));
 const reset=await change(userId,{reset:true,expectedRevision:3});
 assert.equal(reset.data.quota.usedMs,0);
 assert.equal(reset.data.quota.windowEndsAt,stamp(now+DAY));
 now+=15000;
 assert.equal((await own()).usedMs,12000);
 const replacement=runPath();
 assert.equal((await send(replacement,'start',1,{},secondDevice)).status,200);
 assert.equal((await send(first,'resume',3,{active:true})).data.code,'PLAY_RUN_UNAVAILABLE');
 assert.equal((await send(first,'abandon',4)).status,200);
 assert.equal((await send(replacement,'finish',2,{},secondDevice)).status,200);
 const after=await change(userId,{reset:true,expectedRevision:4});
 assert.equal(after.data.quota.windowEndsAt,null);
 assert.deepEqual((await admin.call(accountPath)).data.playQuota,await own());
 now+=DAY;
 assert.equal((await own()).windowEndsAt,null);
 const events=await admin.call(`/admin/audit-events?action=play_quota.updated&userId=${userId}`);
 assert.equal(events.data.events.filter(event=>event.changedFields.includes('usageReset')).length,2);
 assert.ok(events.data.events.every(event=>event.actorId===seed.users.admin.id));
});

test('a cancelled launch stays cancelled when its start request arrives late',{skip:!source},async()=>{
 const cancelled=runPath();
 const discarded=await send(cancelled,'abandon',2,{},other);
 assert.equal(discarded.status,200);
 assert.equal(discarded.data.leaseMs,0);
 assert.equal((await send(cancelled,'start',1,{},other)).data.code,'PLAY_RUN_UNAVAILABLE');
 assert.equal((await send(cancelled,'abandon',2,{},other)).status,200);
 assert.equal((await own(other)).windowEndsAt,null);
 const fresh=runPath();
 assert.equal((await send(fresh,'start',1,{},other)).status,200);
 assert.equal((await send(fresh,'finish',2,{},other)).status,200);
});

test('quota requests from a tab showing a different account are rejected',{skip:!source},async()=>{
 const headers={'X-Play-Quota-Account':seed.users.otherUser.id},previous=await own();
 assert.equal((await player.call('/play-quota','GET',undefined,headers)).data.code,'ACCOUNT_CHANGED');
 assert.equal((await player.call(runPath(),'POST',{action:'start',sequence:1},headers)).data.code,'ACCOUNT_CHANGED');
 assert.deepEqual(await own(),previous);
});

test('an admitted game uses time only once the browser is actively playing',{skip:!source},async()=>{
 const path=runPath();
 const start=await send(path,'start',1,{active:false});
 assert.equal(start.status,200);
 assert.equal(start.data.quota.windowEndsAt,null);
 now+=8000;
 assert.equal((await own()).usedMs,0);
 assert.equal((await own()).windowEndsAt,null);
 const active=await send(path,'heartbeat',2,{active:true});
 assert.equal(active.data.quota.windowEndsAt,stamp(now+DAY));
 now+=500;
 assert.equal((await send(path,'finish',3)).data.quota.usedMs,500);
});

test('a never-active run cannot finish or save a result',{skip:!source},async()=>{
 const sessionPath=`/children/${seed.children[1].id}/sessions`;
 const prepared=await other.call(sessionPath,'POST',{gameId:'traffic',kind:'baseline',clientPlayQuotaVersion:1});
 assert.equal(prepared.status,201);
 const path=runPath();
 assert.equal((await send(path,'start',1,{active:false,sessionId:prepared.data.id},other)).status,200);
 const completion=`${sessionPath}/${prepared.data.id}/complete`,result={result:playSession(prepared.data)};
 assert.equal((await other.call(completion,'POST',result)).data.code,'PLAY_RUN_REQUIRED');
 assert.equal((await send(path,'finish',2,{},other)).data.code,'PLAY_RUN_REQUIRED');
 assert.equal((await send(path,'resume',3,{active:true},other)).status,200);
 assert.equal((await send(path,'finish',4,{},other)).status,200);
 assert.equal((await other.call(completion,'POST',result)).status,200);
 const row=(await db.pool.query('SELECT active_ms FROM play_quota_runs WHERE id=$1',[path.split('/').at(-1)])).rows[0];
 assert.equal(Number(row.active_ms),playSession(prepared.data).durationMs);
});

test('immediate canonical completion is charged once for its validated duration',{skip:!source},async()=>{
 const current=await own(other);assert.equal((await change(seed.users.otherUser.id,{reset:true,expectedRevision:current.revision})).status,200);
 const sessionPath=`/children/${seed.children[1].id}/sessions`;
 const prepared=await other.call(sessionPath,'POST',{gameId:'traffic',kind:'baseline',clientPlayQuotaVersion:1});
 assert.equal(prepared.status,201);
 const path=runPath(),result=playSession(prepared.data);
 assert.equal((await send(path,'start',1,{active:true,sessionId:prepared.data.id},other)).status,200);
 const completion=`${sessionPath}/${prepared.data.id}/complete`;
 assert.equal((await other.call(completion,'POST',{result})).status,200);
 assert.equal((await own(other)).usedMs,result.durationMs);
 assert.equal((await other.call(completion,'POST',{result})).status,200);
 assert.equal((await own(other)).usedMs,result.durationMs);
});

test('cumulative active time survives an admin reset and only the duration shortfall is charged',{skip:!source},async()=>{
 const userId=seed.users.otherUser.id,current=await own(other);
 assert.equal((await change(userId,{reset:true,expectedRevision:current.revision})).status,200);
 const sessionPath=`/children/${seed.children[1].id}/sessions`;
 const prepared=await other.call(sessionPath,'POST',{gameId:'traffic',kind:'baseline',clientPlayQuotaVersion:1});
 assert.equal(prepared.status,201);
 const path=runPath(),result=playSession(prepared.data);
 assert.equal((await send(path,'start',1,{active:true,sessionId:prepared.data.id},other)).status,200);
 now+=2000;assert.equal((await send(path,'heartbeat',2,{active:true},other)).status,200);
 let row=(await db.pool.query('SELECT active_ms FROM play_quota_runs WHERE id=$1',[path.split('/').at(-1)])).rows[0];
 assert.equal(Number(row.active_ms),2000);
 const beforeReset=await own(other);
 assert.equal((await change(userId,{reset:true,expectedRevision:beforeReset.revision})).status,200);
 row=(await db.pool.query('SELECT active_ms FROM play_quota_runs WHERE id=$1',[path.split('/').at(-1)])).rows[0];
 assert.equal(Number(row.active_ms),2000);assert.equal((await own(other)).usedMs,0);
 assert.equal((await other.call(`${sessionPath}/${prepared.data.id}/complete`,'POST',{result})).status,200);
 assert.equal((await own(other)).usedMs,result.durationMs-2000);
});

test('cumulative active time survives a quota window rollover',{skip:!source},async()=>{
 const userId=seed.users.otherUser.id,current=await own(other);
 assert.equal((await change(userId,{reset:true,expectedRevision:current.revision})).status,200);
 const path=runPath();assert.equal((await send(path,'start',1,{active:true},other)).status,200);
 const windowEnds=Date.parse((await own(other)).windowEndsAt);
 now=windowEnds-5000;const resumed=await send(path,'resume',2,{active:true},other);assert.equal(resumed.status,200,JSON.stringify(resumed.data));
 now+=10000;const across=await send(path,'heartbeat',3,{active:true},other);
 assert.equal(across.status,200);assert.equal(across.data.quota.usedMs,5000);
 assert.equal(across.data.quota.windowEndsAt,stamp(windowEnds+DAY));
 const row=(await db.pool.query('SELECT active_ms FROM play_quota_runs WHERE id=$1',[path.split('/').at(-1)])).rows[0];
 assert.equal(Number(row.active_ms),22000);
 assert.equal((await send(path,'finish',4,{},other)).status,200);
});

test('a prepared session can bind a fresh run after abandonment or lease expiry',{skip:!source},async()=>{
 const userId=seed.users.otherUser.id,current=await own(other);
 assert.equal((await change(userId,{reset:true,expectedRevision:current.revision})).status,200);
 const sessionPath=`/children/${seed.children[1].id}/sessions`;
 const prepared=await other.call(sessionPath,'POST',{gameId:'traffic',kind:'baseline',clientPlayQuotaVersion:1});
 assert.equal(prepared.status,201);
 const abandoned=runPath();
 assert.equal((await send(abandoned,'start',1,{active:false,sessionId:prepared.data.id},other)).status,200);
 assert.equal((await send(abandoned,'abandon',2,{},other)).status,200);
 const fresh=runPath();assert.equal((await send(fresh,'start',1,{active:false,sessionId:prepared.data.id},other)).status,200);
 assert.equal((await send(fresh,'abandon',2,{},other)).status,200);
 now+=13000;
 const expired=runPath();assert.equal((await send(expired,'start',1,{active:false,sessionId:prepared.data.id},other)).status,200);
 assert.equal((await send(fresh,'resume',3,{active:true},other)).data.code,'PLAY_RUN_UNAVAILABLE');
 assert.equal((await send(expired,'resume',2,{active:true},other)).status,200);
 assert.equal((await send(expired,'finish',3,{},other)).status,200);
 assert.equal((await other.call(`${sessionPath}/${prepared.data.id}/complete`,'POST',{result:playSession(prepared.data)})).status,200);
});
