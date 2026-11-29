import {lt, numberLocale, t as uiText} from './i18n.js';

const HEARTBEAT_MS=4000;
const REQUEST_TIMEOUT_MS=12000;
export const quotaHeaders=accountId=>({'X-Play-Quota-Account':accountId});

export const quotaTime=ms=>{
 const seconds=Math.ceil(ms/1000),format=new Intl.NumberFormat(numberLocale(),{minimumIntegerDigits:2,useGrouping:false});
 return `${format.format(Math.floor(seconds/60))}:${format.format(seconds%60)}`;
};
export const quotaDate=value=>new Intl.DateTimeFormat(numberLocale(),{timeZone:'Asia/Tehran',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
export function exhaustedMessage(quota){
 return quota?.windowEndsAt&&quota.limitMinutes>0
  ?lt`سهمیهٔ بازی تمام شده است. زمان تمدید ${quotaDate(quota.windowEndsAt)}`
  :uiText('سهمیهٔ بازی تمام شده است.');
}

export class PlayQuotaRun {
 constructor({request,accountId,sessionId,onStatus,onExpired}){
  Object.assign(this,{request,accountId,sessionId,onStatus,onExpired});
  if(crypto.randomUUID)this.id=crypto.randomUUID();
  else {
   const bytes=crypto.getRandomValues(new Uint8Array(16));
   bytes[6]=(bytes[6]&15)|64;
   bytes[8]=(bytes[8]&63)|128;
   const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
   this.id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
  }
  this.sequence=0;
  this.acknowledged=0;
  this.deadline=0;
  this.started=false;
  this.active=false;
  this.acquiring=false;
 }
 async command(action,body={},keepalive=false){
  const sequence=++this.sequence,sentAt=Date.now();
  const data=await this.request(`/play-quota/runs/${this.id}`,{method:'POST',body:{action,sequence,...body},
   headers:quotaHeaders(this.accountId),keepalive,signal:AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
  return {data,sentAt,receivedAt:Date.now(),sequence};
 }
 accept({data,receivedAt,sequence}){
  if(this.stopped||sequence<=this.acknowledged)return;
  this.acknowledged=sequence;
  this.deadline=receivedAt+data.leaseMs;
  clearTimeout(this.expiryTimer);
  const delay=Math.max(0,Math.min(data.leaseMs,this.deadline-Date.now()));
  this.expiryTimer=setTimeout(()=>this.expire(),delay);
  this.onStatus(data.quota);
 }
 async acquire(action,active){
  if(this.acquiring||this.stopped)return false;
  this.acquiring=true;
  try{
   const response=await this.command(action,{active,...(action==='start'&&this.sessionId?{sessionId:this.sessionId}:{})});
   if(this.stopped){
    // Retry the close if the start succeeded while the page was moving away.
    if(action==='start')void this.command(this.stopped,{},true).catch(()=>{});
    return false;
   }
   this.active=active;
   this.started=true;
   this.expired=false;
   this.accept(response);
   this.heartbeatTimer??=setInterval(()=>{
    if(!document.hidden&&!this.acquiring&&this.valid())void this.pulse();
   },HEARTBEAT_MS);
   return this.valid();
  }catch(error){
   if(!this.stopped&&action==='start')await this.stop('abandon');
   if(!this.stopped&&action==='resume'){
    this.active=false;
    void this.command('heartbeat',{active:false},true).catch(()=>{});
   }
   throw error;
  }finally{
   this.acquiring=false;
  }
 }
 start(){return this.acquire('start',false);}
 resume(){return this.acquire('resume',true);}
 expire(error){
  if(this.expired||this.stopped)return;
  this.expired=true;
  this.onExpired(error);
 }
 valid(){
  if(!this.started||this.stopped||this.expired)return false;
  if(Date.now()<this.deadline)return true;
  this.expire();
  return false;
 }
 async pulse(){
  if(this.acquiring)return;
  const sequence=this.sequence+1;
  try{
   const response=await this.command('heartbeat',{active:this.active},!this.active);
   if(!this.expired)this.accept(response);
  }catch(error){
   if(sequence>=this.acknowledged&&((error.status>=400&&error.status<500)||error.code==='INVALID_RESPONSE'))this.expire(error);
  }
 }
 setActive(active){
  if(this.acquiring)return Promise.resolve(false);
  if(this.active===active||!this.valid())return Promise.resolve(this.valid());
  this.active=active;
  return this.pulse();
 }
 async stop(action){
  if(this.stopped)return;
  this.stopped=action;
  clearTimeout(this.expiryTimer);
  clearInterval(this.heartbeatTimer);
  if(this.sequence)await this.command(action,{},true).catch(()=>{});
 }
}
