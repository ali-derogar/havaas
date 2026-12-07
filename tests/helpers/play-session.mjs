import { FACTORIES } from '../../src/games/index.js';
import { seededRandom } from '../../src/core/random.js';
import { GAME_MAP } from '../../src/config.js';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

export async function admitFixturePlay(call,sessionId){
 const path=`/play-quota/runs/${randomUUID()}`;
 const started=await call(path,{action:'start',sequence:1,sessionId,active:true});
 assert.equal(started.status,200,JSON.stringify(started.data));
 const finished=await call(path,{action:'finish',sequence:2});
 assert.equal(finished.status,200,JSON.stringify(finished.data));
}

export async function prepareFixtureSession(client,path,{headers,data}){
 const response=await client.post(path,{headers,data:{...data,clientPlayQuotaVersion:1}});
 if(!response.ok())return response;
 const {user}=await(await client.get('/api/auth/session')).json();
 if(user.role==='user'){
  const {id}=await response.json();
  await admitFixturePlay(async(route,body)=>{
   const result=await client.post('/api'+route,{headers,data:body});
   return {status:result.status(),data:await result.json()};
  },id);
 }
 return response;
}

export function playSession(run,{wrong=false,omit=false,timeout=false,skipSearchRounds=0}={}){
 let now=0;const s=FACTORIES[run.settings.gameId]({...run.settings,experienceVersion:run.settings.experienceVersion??1,practice:run.kind==='baseline',now:()=>now,random:seededRandom(run.settings.seed)}),kind=GAME_MAP[s.gameId].kind;
 if(kind==='reaction')while(!s.done){if(s.review){s.continueReview();continue;}if(s.transitionClock){now+=3000;s.tick();continue;}if(s.gate)s.acknowledge();now+=100;if(!omit&&(s.current.target||wrong)&&s.current.scored!==false)s.respond();now+=s.intervalMs-100;s.tick();}
 else if(kind==='search')while(!s.done){if(s.roundBreak){s.continueRound();continue;}if(s.review){s.continueReview();continue;}now+=s.timing.previewMs+100;if(omit||s.index<skipSearchRounds){now+=s.timing.searchMs;s.tick();continue;}const indices=s.current.choices.flatMap((c,i)=>c.target?[i]:[]);if(wrong)s.choose(s.current.choices.findIndex(c=>!c.target));for(const i of indices)s.choose(i);}
 else if(s.practice)while(!s.done){if(s.review){s.continueReview();continue;}const item=s.currentItem;now+=100;if(item.blocked)s.choose(item.id);if(item.required&&!omit)s.choose(item.id);else s.reject();}
 else if(timeout){now+=s.limitMs+100;s.tick();}
 else {for(const item of s.items.filter(i=>i.required)){now+=100;if(item.blocked)s.choose(item.id);s.choose(item.id);}s.depart();}
 return s.result;
}
