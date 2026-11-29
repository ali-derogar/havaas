import {t as uiText} from '../src/i18n.js';
import {transaction} from './db.js';
import {guardRevision,managedTransaction} from './management.js';
import {HttpError,requireValue as check,uuid} from './security.js';

const DAY_MS=24*60*60*1000;
const LEASE_MS=12000;
const remaining=quota=>Math.max(0,quota.limit_minutes*60000-quota.used_ms);
const live=run=>run?.state==='active'||run?.state==='paused';
const date=ms=>ms===null?null:new Date(ms);
const blocked=(code,message,quota)=>Object.assign(new HttpError(409,message,code),{details:{quota:status(quota)}});
const unavailable=()=>new HttpError(409,uiText('این بازی دیگر قابل ادامه نیست. برای بازی تازه دوباره تلاش کنید.'),'PLAY_RUN_UNAVAILABLE');

function checkAccount(req){
 const expected=req.get('X-Play-Quota-Account');
 check(expected===undefined||expected===req.user.id,uiText('حساب این مرورگر تغییر کرده است؛ دوباره وارد شوید.'),401,'ACCOUNT_CHANGED');
}
function status(quota){
 return {limitMinutes:quota.limit_minutes,usedMs:quota.used_ms,remainingMs:remaining(quota),
  windowEndsAt:date(quota.windowEndsAt),revision:quota.revision};
}
function settle(quota,run,now){
 if(run?.state==='active'){
  let from=run.accountedAt;
  const until=Math.min(now,run.leaseEndsAt);
  if(until>from){
   if(run.activeMs!==null)run.activeMs+=until-from;
   if(quota.windowEndsAt!==null&&until>=quota.windowEndsAt){
    from=Math.max(from,quota.windowEndsAt);
    quota.windowEndsAt=null;
    quota.used_ms=0;
   }
   if(until>from){
    quota.windowEndsAt??=from+DAY_MS;
    quota.used_ms+=until-from;
   }
   run.accountedAt=until;
  }
 }
 if(quota.windowEndsAt!==null&&now>=quota.windowEndsAt){
  quota.windowEndsAt=null;
  quota.used_ms=0;
 }
}
function charge(quota,durationMs,now){
 let remaining=durationMs,from=now;
 while(remaining>0){
  if(quota.windowEndsAt!==null&&from>=quota.windowEndsAt){quota.windowEndsAt=null;quota.used_ms=0;}
  quota.windowEndsAt??=from+DAY_MS;
  const applied=Math.min(remaining,quota.windowEndsAt-from);
  quota.used_ms+=applied;remaining-=applied;from+=applied;
 }
}
const runFrom=row=>row&&({...row,sequence:Number(row.sequence),accountedAt:+row.accounted_at,leaseEndsAt:+row.lease_ends_at,
 activeMs:row.active_ms===null?null:Number(row.active_ms),activatedAt:row.activated_at===null?null:+row.activated_at});
async function saveRun(db,run){
 await db.query('UPDATE play_quota_runs SET state=$2,sequence=$3,accounted_at=$4,lease_ends_at=$5,active_ms=$6,activated_at=$7 WHERE id=$1',
  [run.id,run.state,run.sequence,date(run.accountedAt),date(run.leaseEndsAt),run.activeMs,date(run.activatedAt)]);
}
async function withQuota(db,userId,clock,fn){
 await db.query('INSERT INTO play_quotas(user_id) VALUES($1) ON CONFLICT DO NOTHING',[userId]);
 const quota=(await db.query('SELECT * FROM play_quotas WHERE user_id=$1 FOR UPDATE',[userId])).rows[0];
 quota.windowEndsAt=quota.window_ends_at===null?null:+quota.window_ends_at;
 const run=quota.current_run_id&&runFrom((await db.query('SELECT * FROM play_quota_runs WHERE id=$1',[quota.current_run_id])).rows[0]);
 const now=Math.max(clock(),run?.accountedAt??0);
 settle(quota,run,now);
 const result=await fn(quota,run,now);
 if(run)await saveRun(db,run);
 await db.query('UPDATE play_quotas SET limit_minutes=$2,used_ms=$3,window_ends_at=$4,current_run_id=$5,revision=$6 WHERE user_id=$1',
  [userId,quota.limit_minutes,quota.used_ms,date(quota.windowEndsAt),quota.current_run_id,quota.revision]);
 return result;
}
function allowNew(quota){
 if(!remaining(quota))throw blocked('PLAY_QUOTA_EXHAUSTED',uiText('سهمیهٔ بازی تمام شده است.'),quota);
}
export function createPlayQuota(pool,{clock=Date.now}={}){
 const read=user=>user.role==='admin'?null:transaction(pool,db=>withQuota(db,user.id,clock,status));
 return {
  read,
  async checkNew(db,user){
   if(user.role!=='admin')await withQuota(db,user.id,clock,allowNew);
  },
  async complete(db,user,session,result){
   if(!session.play_quota_required)return;
   await withQuota(db,user.id,clock,async(quota,run,now)=>{
    const bound=run?.game_session_id===session.id?run:runFrom((await db.query(
     'SELECT * FROM play_quota_runs WHERE user_id=$1 AND game_session_id=$2 AND state IN (\'active\',\'paused\',\'finished\')',[user.id,session.id])).rows[0]);
    check(bound&&bound.activatedAt!==null,uiText('برای ثبت نتیجه، بازی باید با تأیید سرور شروع شده باشد.'),409,'PLAY_RUN_REQUIRED');
    if(bound.activeMs!==null&&result.durationMs>bound.activeMs){
     charge(quota,result.durationMs-bound.activeMs,now);
     bound.activeMs=result.durationMs;
    }
    if(live(bound)){
     bound.state='finished';
     quota.current_run_id=null;
    }
    if(bound!==run)await saveRun(db,bound);
   });
  },
  register(app,role){
   app.get('/api/play-quota',async(req,res)=>{
    checkAccount(req);
    res.json({quota:await read(req.user)});
   });
   app.patch('/api/users/:id/play-quota',async(req,res)=>{
    role(req,['admin']);
    const id=uuid(req.params.id),{limitMinutes,reset,expectedRevision}=req.body;
    check(reset===true?limitMinutes===undefined:reset===undefined&&Number.isInteger(limitMinutes)&&limitMinutes>=0&&limitMinutes<=1440,
     uiText('سقف بازی باید بین ۰ تا ۱۴۴۰ دقیقهٔ کامل باشد.'));
    const result=await managedTransaction(pool,req,async db=>{
     const target=(await db.query('SELECT role FROM users WHERE id=$1 FOR SHARE',[id])).rows[0];
     check(target,uiText('حساب پیدا نشد.'),404);
     check(target.role==='user',uiText('حساب ادمین از سهمیهٔ بازی معاف است.'),409,'PLAY_QUOTA_EXEMPT');
     return withQuota(db,id,clock,async(quota,run,now)=>{
      guardRevision(expectedRevision,quota.revision,{quota:status(quota)});
      if(reset===true){
       quota.used_ms=0;
       quota.windowEndsAt=run?.state==='active'&&run.leaseEndsAt>now?now+DAY_MS:null;
      }else{
       if(quota.limit_minutes===limitMinutes)return status(quota);
       quota.limit_minutes=limitMinutes;
      }
      quota.revision++;
      await db.query("INSERT INTO audit_events(actor_id,target_user_id,action,changed_fields) VALUES($1,$2,'play_quota.updated',$3)",
       [req.user.id,id,JSON.stringify([reset?'usageReset':'limitMinutes'])]);
      return status(quota);
     });
    });
    res.json({quota:result});
   });
   app.post('/api/play-quota/runs/:id',async(req,res)=>{
    checkAccount(req);
    role(req,['user']);
    const id=uuid(req.params.id).toLowerCase(),userId=req.user.id,{action,sequence,active,sessionId}=req.body;
    check(Number.isSafeInteger(sequence)&&sequence>0&&['start','heartbeat','resume','finish','abandon'].includes(action)
     &&(!['heartbeat','resume'].includes(action)||typeof active==='boolean')
     &&(action!=='start'||active===undefined||typeof active==='boolean'),uiText('درخواست زمان بازی معتبر نیست.'));
    if(action==='start'&&sessionId!==undefined)uuid(sessionId);
    const state=(active===true||action==='start'&&active===undefined)?'active':'paused';
    const result=await transaction(pool,db=>withQuota(db,userId,clock,async(quota,run,now)=>{
     const response=leaseEndsAt=>({quota:status(quota),leaseMs:Math.max(0,leaseEndsAt-now)});
     if(run?.id!==id){
      const previous=(await db.query('SELECT user_id,state FROM play_quota_runs WHERE id=$1',[id])).rows[0];
      if(previous){
       if(previous.user_id===userId&&!live(previous)&&['finish','abandon'].includes(action))return response(now);
       throw unavailable();
      }
      if(action==='abandon'&&sequence>1){
       // Closing the page can reach the server before its pending start request.
       const cancelled=await db.query(`INSERT INTO play_quota_runs(id,user_id,state,sequence,accounted_at,lease_ends_at,active_ms)
        VALUES($1,$2,'abandoned',$3,$4,$4,0) ON CONFLICT(id) DO NOTHING`,[id,userId,sequence,date(now)]);
       if(!cancelled.rowCount)throw unavailable();
       return response(now);
      }
      if(action!=='start')throw unavailable();
      if(live(run)&&run.leaseEndsAt>now)throw blocked('PLAY_RUN_BUSY',uiText('یک بازی در تب یا دستگاه دیگری باز است.'),quota);
      allowNew(quota);
      if(sessionId){
       const eligible=(await db.query(`SELECT 1 FROM game_sessions s JOIN children c ON c.id=s.child_id
        WHERE s.id=$1 AND s.actor_id=$2 AND c.owner_user_id=$2 AND s.play_quota_required AND s.result IS NULL
        AND NOT EXISTS(SELECT 1 FROM play_quota_runs r WHERE r.game_session_id=s.id
         AND (r.state='finished' OR (r.state IN ('active','paused') AND r.lease_ends_at>$3)))`,[sessionId,userId,date(now)])).rowCount;
       check(eligible,uiText('جلسهٔ متعلق به این حساب پیدا نشد.'),404);
       await db.query("UPDATE play_quota_runs SET state='replaced' WHERE game_session_id=$1 AND state IN ('active','paused') AND lease_ends_at<=$2",[sessionId,date(now)]);
      }
      if(run)run.state='replaced';
      const inserted=await db.query(`INSERT INTO play_quota_runs(id,user_id,game_session_id,state,sequence,accounted_at,lease_ends_at,active_ms,activated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,0,$8) ON CONFLICT(id) DO NOTHING`,[id,userId,sessionId??null,state,sequence,date(now),date(now+LEASE_MS),date(state==='active'?now:null)]);
      if(!inserted.rowCount)throw unavailable();
      quota.current_run_id=id;
      if(state==='active')quota.windowEndsAt??=now+DAY_MS;
      return response(now+LEASE_MS);
     }
     if(sequence<=run.sequence)return response(run.leaseEndsAt);
     if(action==='heartbeat'&&now>=run.leaseEndsAt){
      throw blocked('PLAY_LEASE_EXPIRED',uiText('برای ادامهٔ بازی، اتصال به سرور را برقرار کنید.'),quota);
     }
     run.sequence=sequence;
     if(action==='finish'||action==='abandon'){
      if(action==='finish')check(run.activatedAt!==null,uiText('برای ثبت نتیجه، بازی باید با تأیید سرور شروع شده باشد.'),409,'PLAY_RUN_REQUIRED');
      run.state=action==='finish'?'finished':'abandoned';
      run.leaseEndsAt=now;
      quota.current_run_id=null;
     }else{
      run.state=state;
      run.accountedAt=now;
      run.leaseEndsAt=now+LEASE_MS;
      if(run.state==='active'){
       run.activatedAt??=now;
       quota.windowEndsAt??=now+DAY_MS;
      }
     }
     return response(run.leaseEndsAt);
    }));
    res.json(result);
   });
  }
 };
}
