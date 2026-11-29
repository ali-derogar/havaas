import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { GAMES, LEVELS } from '../src/config.js';
import { mockRemote } from './helpers/remote-fixture.mjs';
import { CLIENTS_KEY } from '../src/core/clients.js';
import { EQUIPMENT } from '../src/games/adventure.js';
import { normalizeSettings } from '../server/domain.js';
import { playSession } from './helpers/play-session.mjs';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
let iteration=0;
const closeFixture=()=>globalThis.window.dispatchEvent(new globalThis.window.Event('pagehide'));
test.after(()=>{if(iteration)closeFixture();});
async function fixture({blockedStorage=false,withProfile=true,autoReady=true,autoReview=true,autoRound=true,records=[]}={}) {
  if(iteration)closeFixture();
  const {window,document}=parseHTML(html);let now=0,next=0;const queue=new Map(),values=new Map();
  if(withProfile)values.set(CLIENTS_KEY,JSON.stringify({version:1,activeId:'child-1',profiles:[{id:'child-1',firstName:'سارا',lastName:'احمدی',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید',concerns:''}],records}));
  const remote=mockRemote(values);globalThis.fetch=remote;
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const location=new URL('http://localhost:4173/');
  Object.assign(globalThis,{window,document,location,history:{pushState(_state,_unused,path){location.href=new URL(path,location).href;}},matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{queue.set(++next,fn);return next;},cancelAnimationFrame:id=>queue.delete(id)});
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){if(blockedStorage)throw new Error('Storage denied');return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};}});
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.focus=function(){};
  const modal=document.querySelector('#modal');
  Object.defineProperty(modal,'open',{get(){return this.hasAttribute('open');}});
  modal.showModal=function(){this.setAttribute('open','');};modal.close=function(){this.removeAttribute('open');};
  await import(`../src/app.js?fixture=${iteration++}`);
  const click=async(action,selector='')=>{
    const el=document.querySelector(`[data-action="${action}"]${selector}`);assert.ok(el,`missing ${action}${selector}`);assert.ok(!el.hasAttribute('disabled'),`disabled ${action}`);
    el.dispatchEvent(new window.Event('click',{bubbles:true}));await flush();await prepare();await review();await round();return el;
  };
  const advance=async ms=>{now+=ms;const callbacks=[...queue.values()];queue.clear();for(const fn of callbacks)fn(now);await flush();await review();await round();};
  const prepare=async()=>{if(autoReady&&document.querySelector('[data-action="begin-game"]')){await click('begin-game');await advance(3000);}};
  const review=async()=>{if(autoReview&&document.querySelector('[data-action="continue-review"]'))await click('continue-review');};
  const round=async()=>{if(autoRound&&document.querySelector('[data-action="next-round"]'))await click('next-round');};
  const register=async(firstName='سارا',lastName='احمدی')=>{const form=document.querySelector('#profile-form');for(const [name,value] of Object.entries({firstName,lastName,birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید',concerns:''})){const el=form.querySelector(`[name="${name}"]`);if(name==='grade')Object.defineProperty(el,'value',{configurable:true,value});else el.value=value;}form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await flush();await prepare();};
  const slowRendering=cost=>{
    const descriptor=Object.getOwnPropertyDescriptor(window.Element.prototype,'innerHTML');
    Object.defineProperty(window.Element.prototype,'innerHTML',{...descriptor,set(value){now+=cost;descriptor.set.call(this,value);}});
    return ()=>Object.defineProperty(window.Element.prototype,'innerHTML',descriptor);
  };
  const setPolicy=async level=>{const gameId=location.hash.slice(1);remote.setPolicy(gameId,level);await click('home');await click('open',`[data-game="${gameId}"]`);};
  return {document,window,click,advance,flush,values,location,register,slowRendering,setPolicy};
}

const trialMs=ui=>Number(ui.document.querySelector('.play-panel')?.dataset.intervalMs)||1000;
async function finishReaction(ui, practice, n=0) {
  let steps=0;
  while(!ui.document.querySelector('.result-card')&&steps++<180) {
    if(ui.document.querySelector('[data-action="acknowledge"]'))await ui.click('acknowledge');
    // Exercise the physical Space-key handler, including ignored warm-up presses.
    const event=new ui.window.Event('keydown',{bubbles:true,cancelable:true});Object.defineProperties(event,{code:{value:'Space'},repeat:{value:false}});
    const interval=Number(ui.document.querySelector('.play-panel').dataset.intervalMs)||1000;
    await ui.advance(180);ui.document.dispatchEvent(event);await ui.advance(interval-180);
  }
  assert.ok(steps<180,'reaction interface did not finish');
  assert.ok(ui.document.querySelector('.result-card'));
  const stats=ui.document.querySelector('.result-stats').textContent;
  assert.ok(stats.includes(practice?'۲':'۳۰'),stats);
}
async function finishSearch(ui, rounds) {
  for(let i=0;i<rounds;i++) {assert.ok(ui.document.querySelector('.search-preview'));await ui.advance(2000);assert.ok(ui.document.querySelector('.search-grid'));await ui.advance(30000);}
  assert.ok(ui.document.querySelector('.result-card'));
}
async function finishAdventure(ui,id,practice,level) {
  const required=EQUIPMENT[id].slice(0,practice?3:LEVELS[level].required).map(e=>e[1]);
  let guard=0;
  while(!ui.document.querySelector('.result-card')&&guard++<50) {
    const blocked=[...ui.document.querySelectorAll('.scene-object.blocked')];
    if(blocked.length){await ui.click('item',`[data-index="${blocked[0].dataset.index}"]`);continue;}
    const items=[...ui.document.querySelectorAll('.scene-object:not(.collected):not(.rejected)')];
    if(practice) {
      if(required.includes(items[0].querySelector('span').textContent))await ui.click('item',`[data-index="${items[0].dataset.index}"]`);else await ui.click('reject-item');
    } else {
      const target=items.find(el=>required.includes(el.querySelector('span').textContent));
      if(target)await ui.click('item',`[data-index="${target.dataset.index}"]`);else await ui.click('depart');
    }
    await ui.advance(100);
  }
  assert.ok(guard<50,'adventure interface did not finish');assert.ok(ui.document.querySelector('.result-card'));
}

async function finishWeakPractice(ui,game) {
  if(game.kind==='reaction')return finishReaction(ui,true);
  if(game.kind==='search')return finishSearch(ui,5);
  for(let i=0;i<12&&!ui.document.querySelector('.result-card');i++){
    const blocked=ui.document.querySelector('.scene-object.blocked');
    if(blocked)await ui.click('item',`[data-index="${blocked.dataset.index}"]`);
    else await ui.click('reject-item');
    await ui.advance(100);
  }
  assert.ok(ui.document.querySelector('.result-card'));
}
const initialBaselines=count=>GAMES.slice(0,count).map(game=>({
  id:`seed-${game.id}`,profileId:'child-1',kind:'baseline',
  result:playSession({kind:'baseline',settings:{...normalizeSettings({gameId:game.id}),level:'easy',seed:42}}),
}));

test('interface: an unassigned game and variant use the default difficulty',async()=>{
  const ui=await fixture({autoReady:false});
  const data=JSON.parse(ui.values.get(CLIENTS_KEY));
  data.difficulties=[{gameId:'traffic',variant:'standard',protocolVersion:normalizeSettings({gameId:'traffic'}).protocolVersion,mode:'fixed',level:'hard'}];
  ui.values.set(CLIENTS_KEY,JSON.stringify(data));
  const selected=()=>ui.document.querySelector('.level-button[aria-pressed="true"]').dataset.level;
  await ui.click('open','[data-game="traffic"]');
  assert.equal(selected(),'hard');
  await ui.click('traffic-mode','[data-mode="signs"]');
  assert.equal(selected(),'easy');
  await ui.click('traffic-mode','[data-mode="circles"]');
  assert.equal(selected(),'hard');
  await ui.click('home');
  await ui.click('open','[data-game="nback"]');
  assert.equal(selected(),'easy');
});

for(const game of GAMES)test(`interface: ${game.id} suggests a free repeat at the completed level without blocking the main game`,async()=>{
  const ui=await fixture();await ui.click('open',`[data-game="${game.id}"]`);await ui.setPolicy('hard');await ui.click('practice');
  await finishWeakPractice(ui,game);
  assert.equal(ui.document.querySelector('.result-actions>.primary').dataset.action,'repeat-practice');
  assert.ok(ui.document.querySelector('.result-learning').hasAttribute('open'));
  assert.match(ui.document.querySelector('.result-caption').textContent,/پیشنهاد می‌کنیم/);
  assert.equal(ui.document.querySelector('[data-action="main-game"]').disabled,false);
  const saved=ui.values.get(CLIENTS_KEY),fetcher=globalThis.fetch;let starts=0;
  globalThis.fetch=async(url,options)=>{if(options?.method==='POST'&&String(url).endsWith('/sessions'))starts++;return fetcher(url,options);};
  await ui.click('repeat-practice');assert.equal(ui.document.querySelector('.level-pill').textContent,'آسان');
  await ui.click('pause');await ui.click('restart');assert.equal(ui.document.querySelector('.level-pill').textContent,'آسان');
  await finishWeakPractice(ui,game);
  assert.equal(starts,0);assert.equal(ui.values.get(CLIENTS_KEY),saved,'free practice must not alter records or policies');
  assert.doesNotMatch(ui.document.querySelector('.result-caption').textContent,/قانون بازی رو یاد گرفتی/);
  assert.equal(ui.document.querySelector('.result-actions>.primary').dataset.action,'repeat-practice');
  await ui.click('main-game');assert.equal(starts,1);assert.equal(ui.document.querySelector('.level-pill').textContent,'سخت');
});

test('interface: successful practice prioritizes the main game and offers a repeat at the previous level',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="ark"]');await ui.click('practice');await finishAdventure(ui,'ark',true,'easy');
  assert.equal(ui.document.querySelector('.result-actions>.primary').dataset.action,'main-game');
  assert.equal(ui.document.querySelector('.result-learning'),null);
  const saved=ui.values.get(CLIENTS_KEY);
  assert.equal(JSON.parse(saved).difficulties[0].level,'medium');
  await ui.click('repeat-practice');assert.equal(ui.document.querySelector('.level-pill').textContent,'آسان');
  await finishAdventure(ui,'ark',true,'easy');assert.equal(ui.values.get(CLIENTS_KEY),saved);
  assert.equal(ui.document.querySelector('.result-actions>.primary').dataset.action,'main-game');
});

for(const count of [3,6])test(`interface: a free repeat preserves the guided assessment after ${count+1} baselines`,async()=>{
  const ui=await fixture({records:initialBaselines(count)});await ui.click('assessment');await ui.click('assessment-next');await ui.click('practice');
  const game=GAMES[count];await finishWeakPractice(ui,game);const saved=ui.values.get(CLIENTS_KEY);
  await ui.click('repeat-practice');await ui.click('pause');await ui.click('restart');await finishWeakPractice(ui,game);
  assert.equal(ui.values.get(CLIENTS_KEY),saved);
  const onward=ui.document.querySelector(`.result-actions>[data-action="${count===6?'assessment':'assessment-next'}"]`);
  assert.equal(onward.disabled,false);
  await ui.click(count===6?'assessment':'assessment-next');
  if(count===6)assert.equal(ui.document.querySelectorAll('.assessment-state.done').length,7);
  else assert.ok(ui.document.querySelector('h1').textContent.includes(GAMES[count+1].title));
});

test('interface: the seventh assessment updates its actions after save retry even when refreshing fails',async()=>{
  const ui=await fixture({records:initialBaselines(6)}),fetcher=globalThis.fetch;let failSave=true,failRefresh=false;
  globalThis.fetch=async(url,options)=>{
    if(failSave&&String(url).endsWith('/complete'))throw new TypeError('Save unavailable');
    if(failRefresh&&String(url).includes('/bootstrap'))throw new TypeError('Refresh unavailable');
    return fetcher(url,options);
  };
  await ui.click('assessment');await ui.click('assessment-next');await ui.click('practice');await finishWeakPractice(ui,GAMES[6]);
  assert.ok(ui.document.querySelector('[data-action="retry-save"]'));
  assert.ok([...ui.document.querySelectorAll('.result-actions button')].every(button=>button.disabled));
  assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records.length,6);
  failSave=false;failRefresh=true;await ui.click('retry-save');await ui.advance(0);
  assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records.length,7);
  assert.match(ui.document.querySelector('.local-note').textContent,/نتیجه ذخیره شد/);
  assert.equal(ui.document.querySelector('.result-actions [data-action="assessment-next"]'),null);
  assert.match(ui.document.querySelector('.result-actions [data-action="assessment"]').textContent,/جمع‌بندی ارزیابی هفت بازی/);
  assert.ok([...ui.document.querySelectorAll('.result-actions button')].every(button=>!button.disabled));
});

for(const game of GAMES) for(const level of Object.keys(LEVELS)) {
  test(`interface: ${game.id}/${level}, home → tutorial → main → result → replay`,async()=>{
    const ui=await fixture();
    assert.equal(ui.document.querySelectorAll('.game-card').length,7);
    await ui.click('open',`[data-game="${game.id}"]`);assert.ok(ui.document.querySelector('h1').textContent.includes(game.title));
    await ui.setPolicy(level);assert.equal(ui.document.querySelector('.level-button.selected').dataset.level,level);
    await ui.click('practice');
    if(game.kind==='reaction')await finishReaction(ui,true);else if(game.kind==='search')await finishSearch(ui,5);else await finishAdventure(ui,game.id,true,level);
    assert.equal(ui.values.has('havaas:v1'),false,'practice must not persist a result');
    const baseline=JSON.parse(ui.values.get(CLIENTS_KEY)).records;assert.equal(baseline.length,1);assert.equal(baseline[0].kind,'baseline');
    await ui.click('detail');await ui.setPolicy(level);await ui.click('main-game');
    if(game.kind==='reaction')await finishReaction(ui,false);else if(game.kind==='search')await finishSearch(ui,10);else await finishAdventure(ui,game.id,false,level);
    const saved=JSON.parse(ui.values.get(CLIENTS_KEY));assert.equal(saved.records.length,2);assert.equal(saved.records[1].kind,'training');assert.equal(saved.records[1].result.gameId,game.id);assert.equal(saved.records[1].result.level,level);
    await ui.click('replay');assert.ok(ui.document.querySelector('.play-panel'));await ui.click('pause');assert.ok(ui.document.querySelector('#modal').open);
    await ui.click('home');assert.equal(ui.document.querySelectorAll('.game-card').length,7);assert.ok(!ui.document.querySelector('#modal').open);
  });
}
test('interface: filters and sound preference work without an account',async()=>{
  const ui=await fixture();await ui.click('filter','[data-filter="memory"]');assert.equal(ui.document.querySelectorAll('.game-card').length,2);
  await ui.click('filter','[data-filter="all"]');assert.equal(ui.document.querySelectorAll('.game-card').length,7);
  await ui.click('sound');assert.equal(JSON.parse(ui.values.get('havaas:v1')).sound,true);
  await ui.click('sound');assert.equal(JSON.parse(ui.values.get('havaas:v1')).sound,false);
  await ui.click('about');assert.ok(ui.document.querySelector('#modal').open);await ui.click('close-modal');assert.ok(!ui.document.querySelector('#modal').open);
});
test('interface: pause, restart and visibility change keep the session responsive',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="traffic"]');await ui.click('practice');await ui.advance(200);
  await ui.click('pause');const before=ui.document.querySelector('#time').textContent;await ui.advance(50000);assert.equal(ui.document.querySelector('#time').textContent,before);
  await ui.click('resume');await ui.advance(300);assert.ok(!ui.document.querySelector('#modal').open);
  Object.defineProperty(ui.document,'hidden',{configurable:true,value:true});ui.document.dispatchEvent(new ui.window.Event('visibilitychange'));
  assert.ok(ui.document.querySelector('#modal').open);
  Object.defineProperty(ui.document,'hidden',{configurable:true,value:false});
  await ui.click('restart');assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۵');
});
test('interface: a late quota resume cannot close a restart launch or revive the old game',async()=>{
 const ui=await fixture({autoReady:false});await ui.click('open','[data-game="traffic"]');await ui.click('practice');await ui.click('begin-game');await ui.advance(3000);
 const originalNow=Date.now,originalFetch=globalThis.fetch;Date.now=()=>originalNow()+13000;await ui.advance(0);assert.ok(ui.document.querySelector('#modal').open);
 let releaseResume,resumeReceived,releaseLaunch,holdLaunch=false;
 const heldResume=new Promise(resolve=>{releaseResume=resolve;}),serverResume=new Promise(resolve=>{resumeReceived=resolve;}),heldLaunch=new Promise(resolve=>{releaseLaunch=resolve;});
 globalThis.fetch=async(url,options={})=>{
  const path=new URL(url,'http://localhost').pathname,body=typeof options.body==='string'?JSON.parse(options.body):options.body||{};
  if(path.startsWith('/api/play-quota/runs/')&&body.action==='resume'){const response=await originalFetch(url,options);resumeReceived();await heldResume;return response;}
  if(holdLaunch&&path==='/api/play-quota')await heldLaunch;
  return originalFetch(url,options);
 };
 try{
  await ui.click('resume');await serverResume;const position=ui.document.querySelector('#position').textContent;
  holdLaunch=true;await ui.click('restart');releaseResume();await ui.flush();
  assert.ok(ui.document.querySelector('#modal').open);await ui.advance(1000);assert.equal(ui.document.querySelector('#position').textContent,position);
  holdLaunch=false;releaseLaunch();for(let i=0;i<5;i++)await ui.flush();assert.ok(ui.document.querySelector('.game-preparation'));
 }finally{
  releaseResume?.();holdLaunch=false;releaseLaunch?.();await ui.flush();globalThis.fetch=originalFetch;Date.now=originalNow;
 }
});
test('interface: a failed quota start retries with a fresh run',async()=>{
 const ui=await fixture({autoReady:false,records:initialBaselines(7)}),fetcher=globalThis.fetch,starts=[];
 globalThis.fetch=async(url,options={})=>{
  const path=new URL(url,'http://localhost').pathname,body=options.body?JSON.parse(options.body):{};
  if(path.startsWith('/api/play-quota/runs/')&&body.action==='start'){
   starts.push(path);
   if(starts.length===1)throw new TypeError('Start unavailable');
  }
  return fetcher(url,options);
 };
 try{
  await ui.click('open','[data-game="traffic"]');await ui.click('main-game');for(let i=0;i<5&&!ui.document.querySelector('[data-action="begin-game"]');i++)await ui.flush();
  assert.ok(ui.document.querySelector('[data-action="begin-game"]'),ui.document.querySelector('#app-status')?.textContent||ui.location.hash);
  await ui.click('begin-game');await ui.advance(3000);await ui.flush();
  assert.equal(starts.length,1);assert.ok(ui.document.querySelector('[data-action="begin-game"]'));
  await ui.click('begin-game');await ui.advance(3000);await ui.flush();
  assert.equal(starts.length,2);assert.notEqual(starts[0],starts[1]);
  assert.equal(ui.document.querySelector('.play-panel').dataset.phase,'playing');
 }finally{globalThis.fetch=fetcher;}
});
test('interface: quota expiry settles an expired reaction trial before resume',async()=>{
 const ui=await fixture({autoReady:false,autoReview:false,records:initialBaselines(7)}),originalNow=Date.now;
 try{
  await ui.click('open','[data-game="traffic"]');await ui.click('main-game');for(let i=0;i<5&&!ui.document.querySelector('[data-action="begin-game"]');i++)await ui.flush();
  assert.ok(ui.document.querySelector('[data-action="begin-game"]'),ui.document.querySelector('#app-status')?.textContent||ui.location.hash);
  await ui.click('begin-game');await ui.advance(3000);await ui.flush();
  assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۱۵۰');
  Date.now=()=>originalNow()+13000;await ui.advance(trialMs(ui));
  assert.ok(ui.document.querySelector('#modal').open);
  Date.now=originalNow;await ui.click('resume');await ui.flush();
  assert.ok(!ui.document.querySelector('#modal').open);assert.equal(ui.document.querySelector('#position').textContent,'۲ از ۱۵۰');
  await ui.advance(trialMs(ui)-1);assert.equal(ui.document.querySelector('#position').textContent,'۲ از ۱۵۰');
  await ui.advance(1);assert.equal(ui.document.querySelector('#position').textContent,'۳ از ۱۵۰');
 }finally{Date.now=originalNow;}
});
test('interface: denied localStorage does not interrupt a full game',async()=>{
  const ui=await fixture({blockedStorage:true});await ui.click('open','[data-game="ark"]');await ui.click('practice');await finishAdventure(ui,'ark',true,'easy');
  await ui.click('detail');await ui.setPolicy('easy');await ui.click('main-game');await finishAdventure(ui,'ark',false,'easy');assert.ok(ui.document.querySelector('.local-note').textContent.includes('نتیجه ذخیره شد'));assert.ok(ui.document.querySelector('.best-score').textContent.includes('۴ از ۴'));await ui.click('home');assert.equal(ui.document.querySelectorAll('.game-card').length,7);
});
test('interface: pause and restart also work at a Stroop rule transition',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="stroop"]');await ui.click('practice');await finishReaction(ui,true);await ui.click('main-game');
  for(let i=0;i<40;i++)await ui.advance(trialMs(ui));
  assert.ok(ui.document.querySelector('.automatic-rule-notice'));await ui.click('pause');assert.ok(ui.document.querySelector('#modal').open);
  await ui.click('resume');assert.ok(ui.document.querySelector('.automatic-rule-notice'));await ui.click('pause');await ui.click('restart');
  assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۱۵۰');assert.ok(!ui.document.querySelector('[data-action="acknowledge"]'));
});

test('interface: an unassigned user cannot register or edit a clinical profile',async()=>{
 const ui=await fixture({withProfile:false});assert.ok(ui.document.querySelector('.profile-strip').textContent.includes('مدیر مرکز'));assert.equal(ui.document.querySelector('#profile-form'),null);assert.equal(ui.document.querySelector('[data-action="profiles"]'),null);
});
test('interface: the user report offers a narrative, chart and own history without raw exports or clinical editing',async()=>{
 const ui=await fixture();await ui.click('open','[data-game="ark"]');await ui.click('practice');await finishAdventure(ui,'ark',true,'easy');await ui.click('main-game');await finishAdventure(ui,'ark',false,'medium');
 await ui.click('dashboard');assert.ok(ui.document.querySelector('.report-metrics'));assert.ok(ui.document.querySelector('.parent-narrative'));assert.ok(ui.document.querySelector('.progress-chart'));assert.equal(ui.document.querySelectorAll('.session-history tbody tr').length,1);
 for(const selector of ['.outcome-details','[data-action="export-profile"]','[data-action="export-trials"]','#report-profile','[data-action="profiles"]'])assert.equal(ui.document.querySelector(selector),null,selector);
 assert.ok(ui.document.querySelector('[data-action="report-links"]'));assert.equal(ui.document.querySelector('.report-tabs'),null);
});
test('interface: variants teach and complete through the real controls',async()=>{
  for(const [id,action,selector,variant] of [['traffic','traffic-mode','[data-mode="signs"]','signs'],['nback','material','[data-material="numbers"]','numbers'],['nback','material','[data-material="toys"]','toys'],['search','material','[data-material="letters"]','letters']]) {
    const ui=await fixture();await ui.click('open',`[data-game="${id}"]`);await ui.click(action,selector);await ui.click('practice');
    if(id==='search')await finishSearch(ui,5);else await finishReaction(ui,true);
    assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records[0].result.variant,variant);
    const saved=ui.values.get(CLIENTS_KEY),label=ui.document.querySelector('.variant-note').textContent;
    await ui.click('repeat-practice');if(id==='search')await finishSearch(ui,5);else await finishReaction(ui,true);
    assert.equal(ui.document.querySelector('.variant-note').textContent,label);assert.equal(ui.values.get(CLIENTS_KEY),saved);
    await ui.click('main-game');if(id==='search')await finishSearch(ui,10);else await finishReaction(ui,false);
    assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records[1].result.variant,variant);
  }
});

test('interface: hunt renders simultaneous choices and preserves the selected attention mode when changing theme',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="hunt"]');await ui.click('hunt-mode','[data-mode="divided"]');await ui.click('theme','[data-theme="fish"]');
  assert.match(ui.document.querySelector('#session-summary').textContent,/۲٬۰۰۰.*میلی‌ثانیه نمایش.*۴.*شکل هم‌زمان/);
  assert.equal(ui.document.querySelector('.hunt-mode.selected').dataset.mode,'divided');await ui.click('practice');
  assert.equal(ui.document.querySelectorAll('.hunt-choice').length,4);assert.equal(ui.document.querySelectorAll('.target-mini').length,2);
  const choice=ui.document.querySelector('.hunt-choice');assert.ok(choice.hasAttribute('data-choice'));
  await ui.click('stimulus-response',`[data-choice="${choice.dataset.choice}"]`);await ui.advance(1000);assert.equal(ui.document.querySelectorAll('.hunt-choice').length,4);
});
test('interface: space explains the mission and reports mandatory obstacle clearing',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="space"]');await ui.click('practice');assert.ok(ui.document.querySelector('.mission-brief').textContent.includes('سفر فضایی'));await finishAdventure(ui,'space',true,'easy');
  await ui.click('main-game');const level=ui.document.querySelector('.level-pill').textContent==='متوسط'?'medium':'easy';await finishAdventure(ui,'space',false,level);
  await ui.click('dashboard');assert.ok(ui.document.querySelector('.mission-report').textContent.includes('موانع کناررفته'));
  const saved=JSON.parse(ui.values.get(CLIENTS_KEY)).records.at(-1).result;assert.ok(saved.departed);assert.equal(saved.obstaclesCleared,LEVELS[level].obstacles);
});


test('interface: slow DOM rendering does not consume the 300ms stimulus exposure',async()=>{
  const ui=await fixture(),restore=ui.slowRendering(400);
  try {
    await ui.click('open','[data-game="hunt"]');await ui.click('practice');await finishReaction(ui,true);await ui.click('detail');await ui.setPolicy('hard');await ui.click('main-game');
    assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');
    assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۱۵۰');
    await ui.advance(299);assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');
    await ui.advance(1);assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'hidden');
    await ui.advance(700);assert.equal(ui.document.querySelector('#position').textContent,'۲ از ۱۵۰');
    assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');
  } finally {restore();}
});

test('interface: untimed Stroop and n-back lessons respond interactively without recording assessment results',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="stroop"]');
  for(let i=0;i<8;i++) {await ui.click('lesson-answer',`[data-response="${i%2===0}"]`);assert.ok(ui.document.querySelector('.lesson-feedback.good'));await ui.click('lesson-next');}
  assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records.length,0);
  await ui.click('home');await ui.click('open','[data-game="nback"]');await ui.setPolicy('hard');assert.equal(ui.document.querySelectorAll('.lesson-token').length,1);assert.equal(ui.document.querySelector('[data-action="lesson-answer"]'),null);await ui.click('lesson-memory-next');await ui.click('lesson-memory-next');await ui.click('lesson-memory-next');
  await ui.click('lesson-answer','[data-response="false"]');assert.ok(ui.document.querySelector('.lesson-feedback.wrong'));assert.equal(ui.document.querySelectorAll('.lesson-token').length,4);await ui.click('lesson-next');await ui.click('lesson-memory-help');await ui.click('lesson-answer','[data-response="false"]');assert.ok(ui.document.querySelector('.lesson-feedback.good'));
});
test('interface: the guided initial assessment completes all seven components and opens baseline reports',async()=>{
  const ui=await fixture();await ui.click('assessment');assert.equal(ui.document.querySelectorAll('.assessment-step').length,7);await ui.click('assessment-next');
  for(const [index,game] of GAMES.entries()) {
    assert.ok(ui.document.querySelector('.guided-banner'));assert.ok(ui.document.querySelector('h1').textContent.includes(game.title));
    assert.equal(ui.document.querySelector('.level-button.selected').dataset.level,'easy');assert.ok(ui.document.querySelector('[data-action="level"]').disabled);
    await ui.click('practice');
    if(game.kind==='reaction')await finishReaction(ui,true);else if(game.kind==='search')await finishSearch(ui,5);else await finishAdventure(ui,game.id,true,'easy');
    const records=JSON.parse(ui.values.get(CLIENTS_KEY)).records;assert.equal(records.length,index+1);assert.equal(records[index].kind,'baseline');assert.equal(records[index].result.gameId,game.id);assert.equal(records[index].result.level,'easy');
    if(index<6)await ui.click('assessment-next');
  }
  assert.equal(ui.document.querySelector('.result-actions [data-action="assessment-next"]'),null);
  assert.match(ui.document.querySelector('.result-actions [data-action="assessment"]').textContent,/جمع‌بندی ارزیابی هفت بازی/);
  await ui.click('assessment');assert.equal(ui.document.querySelectorAll('.assessment-state.done').length,7);assert.equal(ui.document.querySelector('[data-action="assessment-next"]'),null);
  await ui.click('assessment-reports');assert.equal(ui.document.querySelectorAll('.session-history tbody tr').length,7);assert.ok(ui.document.querySelector('.report-focus').textContent.includes('ارزیابی پایه'));
  await ui.click('home');await ui.click('assessment');await ui.click('assessment-train','[data-game="ark"]');assert.equal(ui.document.querySelector('.level-button.selected').dataset.level,'medium');assert.equal(ui.document.querySelector('.guided-banner'),null);assert.ok(ui.document.querySelector('[data-action="main-game"]'));
});
test('interface: dual letter search previews both targets and completes only after the second discovery',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="search"]');await ui.click('search-mode','[data-mode="dual"]');await ui.click('material','[data-material="letters"]');await ui.click('search-layout','[data-layout="scattered"]');await ui.click('practice');
  for(let round=0;round<5;round++) {
    const targets=[...ui.document.querySelectorAll('.preview-target .symbol')].map(el=>el.outerHTML);assert.equal(targets.length,2);await ui.advance(2000);
    const indices=[...ui.document.querySelectorAll('.search-choice')].flatMap(el=>targets.includes(el.querySelector('.symbol').outerHTML)?[el.dataset.index]:[]);assert.equal(indices.length,2);
    await ui.click('search-choice',`[data-index="${indices[0]}"]`);assert.equal(ui.document.querySelectorAll('.search-choice.found').length,1);assert.ok(!ui.document.querySelector('.search-preview'));
    await ui.click('search-choice',`[data-index="${indices[1]}"]`);
  }
  const result=JSON.parse(ui.values.get(CLIENTS_KEY)).records[0].result;assert.equal(result.score,10);assert.equal(result.maxScore,10);assert.equal(result.variant,'letters-scattered-dual');
});

test('interface: slow search rendering preserves preview time and response timing',async()=>{
  const ui=await fixture(),restore=ui.slowRendering(400);
  try {
    await ui.click('open','[data-game="search"]');await ui.click('practice');
    for(let round=0;round<5;round++) {
      const target=ui.document.querySelector('.preview-target .symbol').outerHTML;
      await ui.advance(1999);assert.ok(ui.document.querySelector('.search-preview'));
      await ui.advance(1);assert.ok(ui.document.querySelector('.search-grid'));
      const option=[...ui.document.querySelectorAll('.search-choice')].find(el=>el.querySelector('.symbol').outerHTML===target);
      await ui.advance(150);await ui.click('search-choice',`[data-index="${option.dataset.index}"]`);
    }
    const result=JSON.parse(ui.values.get(CLIENTS_KEY)).records[0].result;assert.equal(result.meanReactionMs,150);assert.equal(result.hits,5);
  } finally {restore();}
});
test('interface: packing all equipment without departing before timeout does not award completion stars',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="ark"]');await ui.click('practice');await finishAdventure(ui,'ark',true,'easy');await ui.click('detail');await ui.setPolicy('easy');await ui.click('main-game');
  const required=EQUIPMENT.ark.slice(0,4).map(e=>e[1]);
  for(const name of required){const item=[...ui.document.querySelectorAll('.scene-object')].find(el=>el.querySelector('span').textContent===name);await ui.click('item',`[data-index="${item.dataset.index}"]`);}
  await ui.advance(60000);assert.ok(ui.document.querySelector('.result-card'));assert.equal(ui.document.querySelectorAll('.result-stars .earned').length,0);
  const result=JSON.parse(ui.values.get(CLIENTS_KEY)).records.at(-1).result;assert.equal(result.completed,false);assert.equal(result.hits,4);assert.equal(result.departed,false);
});

test('interface: viewing a completed result opens that record even after earlier assessment report filters',async()=>{
  const ui=await fixture();await ui.click('assessment');await ui.click('assessment-reports');await ui.click('home');await ui.click('open','[data-game="search"]');await ui.click('search-mode','[data-mode="dual"]');await ui.click('practice');await finishSearch(ui,5);
  await ui.click('dashboard');assert.ok(ui.document.querySelector('.report-metrics'));assert.ok(ui.document.querySelector('.report-focus').textContent.includes('ارزیابی پایه'));assert.ok(ui.document.querySelector('.report-focus').textContent.includes('دو هدف'));
  await ui.click('home');await ui.click('open','[data-game="search"]');await ui.click('main-game');await finishSearch(ui,10);await ui.click('dashboard');
  assert.ok(ui.document.querySelector('.report-metrics'));assert.ok(ui.document.querySelector('.report-focus').textContent.includes('بازی اصلی'));assert.equal(ui.document.querySelectorAll('.session-history tbody tr').length,1);
});

test('interface: readiness and paused countdown never consume a reaction trial',async()=>{
  const ui=await fixture({autoReady:false,autoReview:false});await ui.click('open','[data-game="traffic"]');await ui.click('practice');
  assert.ok(ui.document.querySelector('.game-preparation'));assert.equal(ui.document.querySelector('.stimulus-shell'),null);
  await ui.advance(60000);assert.ok(ui.document.querySelector('.game-preparation'));assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۰');
  await ui.click('begin-game');await ui.advance(1000);assert.equal(ui.document.querySelector('#countdown-number').textContent,'۲');
  await ui.click('pause');await ui.advance(40000);await ui.click('resume');await ui.advance(1999);assert.ok(ui.document.querySelector('.game-countdown'));
  await ui.advance(1);assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۵');assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۰');
  await ui.advance(trialMs(ui));assert.ok(ui.document.querySelector('.practice-review'));assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۲');
});
test('interface: reviewing a response survives a long pause and advances exactly one trial',async()=>{
  const ui=await fixture({autoReview:false});await ui.click('open','[data-game="hunt"]');await ui.click('practice');
  await ui.advance(100);await ui.click('respond');assert.ok(ui.document.querySelector('[data-action="respond"]').disabled);await ui.advance(trialMs(ui)-100);
  assert.ok(ui.document.querySelector('.practice-review'));assert.equal(ui.document.querySelector('[data-action="respond"]'),null);
  await ui.advance(90000);assert.ok(ui.document.querySelector('.practice-review'));assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۲');
  await ui.click('pause');await ui.click('resume');await ui.advance(90000);assert.ok(ui.document.querySelector('.practice-review'));
  await ui.click('continue-review');assert.equal(ui.document.querySelector('#position').textContent,'۲ از ۵');assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۲');
});
test('interface: the next search preview gets two full seconds after an untimed review',async()=>{
  const ui=await fixture({autoReview:false});await ui.click('open','[data-game="search"]');await ui.click('practice');
  const target=ui.document.querySelector('.preview-target .symbol').outerHTML;await ui.advance(2000);await ui.advance(150);
  const choice=[...ui.document.querySelectorAll('.search-choice')].find(el=>el.querySelector('.symbol').outerHTML===target);await ui.click('search-choice',`[data-index="${choice.dataset.index}"]`);
  assert.ok(ui.document.querySelector('.practice-review.good'));await ui.advance(60000);assert.ok(ui.document.querySelector('.practice-review'));
  await ui.click('continue-review');assert.equal(ui.document.querySelector('#preview-seconds').textContent,'۲ ثانیه');await ui.advance(1999);assert.ok(ui.document.querySelector('.search-preview'));await ui.advance(1);assert.ok(ui.document.querySelector('.search-grid'));
});
test('interface: n-back reviews reveal the reference only after responding',async()=>{
  const ui=await fixture({autoReview:false});await ui.click('open','[data-game="nback"]');await ui.click('material','[data-material="toys"]');await ui.click('practice');
  assert.ok(ui.document.querySelector('.memory-status'));assert.equal(ui.document.querySelector('.memory-sequence'),null);
  await ui.advance(trialMs(ui));assert.equal(ui.document.querySelector('.practice-review'),null);assert.equal(ui.document.querySelector('.memory-sequence'),null);
  await ui.advance(trialMs(ui));assert.ok(ui.document.querySelector('.practice-review .memory-token.reference'));assert.equal(ui.document.querySelectorAll('.practice-review .memory-token').length,2);
  await ui.click('continue-review');assert.equal(ui.document.querySelector('.memory-sequence'),null);
});

test('interface: switching tabs freezes the countdown until the child explicitly resumes',async()=>{
  const ui=await fixture({autoReady:false});await ui.click('open','[data-game="traffic"]');await ui.click('practice');await ui.click('begin-game');await ui.advance(1000);
  Object.defineProperty(ui.document,'hidden',{configurable:true,value:true});ui.document.dispatchEvent(new ui.window.Event('visibilitychange'));assert.ok(ui.document.querySelector('#modal').open);
  await ui.advance(60000);assert.equal(ui.document.querySelector('#countdown-number').textContent,'۲');
  Object.defineProperty(ui.document,'hidden',{configurable:true,value:false});await ui.click('resume');await ui.advance(1999);assert.ok(ui.document.querySelector('.game-countdown'));await ui.advance(1);assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');
});
test('interface: Space preserves native keyboard activation for search choices and pause controls',async()=>{
  const ui=await fixture();await ui.click('open','[data-game="search"]');await ui.click('practice');await ui.advance(2000);
  for(const button of [ui.document.querySelector('.search-choice'),ui.document.querySelector('[data-action="pause"]')]){
    const event=new ui.window.Event('keydown',{bubbles:true,cancelable:true});Object.defineProperties(event,{code:{value:'Space'},repeat:{value:false}});button.dispatchEvent(event);assert.equal(event.defaultPrevented,false);
  }
  assert.ok(ui.document.querySelector('.search-grid'));
});

test('interface: rendering adventure scenes and reviews does not inflate decision duration',async()=>{
  const ui=await fixture(),restore=ui.slowRendering(400);
  try{
    await ui.click('open','[data-game="space"]');await ui.click('practice');await finishAdventure(ui,'space',true,'easy');
    const result=JSON.parse(ui.values.get(CLIENTS_KEY)).records[0].result;assert.equal(result.durationMs,400);assert.equal(result.correctResponses,5);
  }finally{restore();}
});

test('interface: a session waits for the server and runs its authoritative settings snapshot',async()=>{
  const ui=await fixture({autoReady:false}),fetcher=globalThis.fetch;let release;
  const held=new Promise(resolve=>{release=resolve;});
  globalThis.fetch=async(url,options)=>{
    const response=await fetcher(url,options);
    if(String(url).endsWith('/sessions')&&options?.method==='POST'){
      await held;const data=await response.json();return {...response,json:async()=>({...data,settings:{...data.settings,trafficMode:'signs',variant:'signs'}})};
    }
    return response;
  };
  await ui.click('open','[data-game="traffic"]');await ui.click('practice');assert.equal(ui.document.querySelector('.play-panel'),null);
  await ui.click('home');assert.ok(ui.document.querySelector('.intro-layout'));release();await ui.advance(0);
  assert.ok(ui.document.querySelector('.game-preparation'));assert.ok(ui.document.querySelector('.game-preparation h2').textContent.includes('فلش آبی'));
  await ui.click('begin-game');await ui.advance(3000);assert.ok(ui.document.querySelector('#instruction').textContent.includes('یک‌طرفه'));
});

test('interface: untimed dual search teaches exact matching, retries mistakes and records nothing',async()=>{
 const ui=await fixture();await ui.click('open','[data-game="search"]');await ui.click('material','[data-material="letters"]');await ui.click('search-mode','[data-mode="dual"]');
 const targets=[...ui.document.querySelectorAll('.lesson-search-samples .symbol')].map(el=>el.outerHTML),choices=[...ui.document.querySelectorAll('.lesson-choice')];assert.equal(targets.length,2);
 const correct=choices.filter(el=>targets.includes(el.querySelector('.symbol').outerHTML)),wrong=choices.find(el=>!targets.includes(el.querySelector('.symbol').outerHTML));
 await ui.click('lesson-choice',`[data-index="${wrong.dataset.index}"]`);assert.ok(ui.document.querySelector('.lesson-feedback.wrong'));assert.equal(ui.document.querySelector('[data-action="lesson-next"]'),null);
 await ui.click('lesson-choice',`[data-index="${correct[0].dataset.index}"]`);assert.equal(ui.document.querySelectorAll('.lesson-choice.found').length,1);assert.equal(ui.document.querySelector('[data-action="lesson-next"]'),null);
 await ui.click('lesson-choice',`[data-index="${correct[1].dataset.index}"]`);assert.ok(ui.document.querySelector('[data-action="lesson-next"]'));await ui.click('lesson-next');assert.equal(ui.document.querySelectorAll('.lesson-choice').length,0);assert.equal(ui.document.querySelectorAll('.lesson-search-samples .symbol').length,2);
 await ui.click('lesson-hide');assert.equal(ui.document.querySelectorAll('.lesson-search-samples .symbol').length,0);assert.equal(ui.document.querySelectorAll('.lesson-choice').length,4);await ui.click('lesson-show');assert.equal(ui.document.querySelectorAll('.lesson-search-samples .symbol').length,2);assert.equal(ui.document.querySelectorAll('.lesson-choice').length,0);
 assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records.length,0);
});
test('interface: divided hunt correctly teaches responding to the red target',async()=>{
 const ui=await fixture();await ui.click('open','[data-game="hunt"]');await ui.click('hunt-mode','[data-mode="divided"]');
 await ui.click('lesson-answer','[data-response="true"]');await ui.click('lesson-next');await ui.click('lesson-answer','[data-response="false"]');await ui.click('lesson-next');
 assert.ok(ui.document.querySelector('#lesson-box>p').textContent.includes('دو نمونه'));assert.ok(ui.document.querySelector('#lesson-box .symbol')); await ui.click('lesson-answer','[data-response="true"]');assert.ok(ui.document.querySelector('.lesson-feedback.good'));
});
test('interface: response is timed at pointer-down and a late pointer click never answers the next trial',async()=>{
 const ui=await fixture();await ui.click('open','[data-game="traffic"]');await ui.click('practice');await finishReaction(ui,true);await ui.click('main-game');
 assert.equal(ui.document.body.dataset.screen,'play');await ui.advance(100);
 const pointer=new ui.window.Event('pointerdown',{bubbles:true,cancelable:true});Object.defineProperties(pointer,{button:{value:0},isPrimary:{value:true}});ui.document.querySelector('[data-action="respond"]').dispatchEvent(pointer);
 assert.ok(ui.document.querySelector('[data-action="respond"]').disabled);await ui.advance(trialMs(ui)-100);
 const release=new ui.window.Event('click',{bubbles:true,cancelable:true});Object.defineProperty(release,'detail',{value:1});ui.document.querySelector('[data-action="respond"]').dispatchEvent(release);
 await ui.advance(trialMs(ui));await finishReaction(ui,false);
 const result=JSON.parse(ui.values.get(CLIENTS_KEY)).records.at(-1).result;assert.equal(result.outcomes[0].reactionMs,100);assert.equal(result.outcomes[0].response,true);assert.equal(result.outcomes[1].response,false);assert.equal(ui.document.body.dataset.screen,'result');
});
test('interface: optional result recap uses actual n-back references after gameplay ends',async()=>{
 const ui=await fixture();await ui.click('open','[data-game="nback"]');await ui.click('practice');await finishReaction(ui,true);
 assert.ok(ui.document.querySelector('.result-learning'));assert.ok(ui.document.querySelector('.result-learning .memory-token.reference'));
 const result=JSON.parse(ui.values.get(CLIENTS_KEY)).records.at(-1).result;const before=result.durationMs;await ui.advance(60000);assert.equal(JSON.parse(ui.values.get(CLIENTS_KEY)).records.at(-1).result.durationMs,before);
});

test('interface: main search automatically starts the next full preview and can pause it',async()=>{
 const ui=await fixture({autoRound:false});await ui.click('open','[data-game="search"]');await ui.click('practice');await finishSearch(ui,5);await ui.click('main-game');
 const target=ui.document.querySelector('.preview-target .symbol').outerHTML;await ui.advance(2000);await ui.advance(150);
 const option=[...ui.document.querySelectorAll('.search-choice')].find(el=>el.querySelector('.symbol').outerHTML===target);await ui.click('search-choice',`[data-index="${option.dataset.index}"]`);
 assert.equal(ui.document.querySelector('.round-intermission'),null);assert.ok(ui.document.querySelector('.search-preview'));assert.equal(ui.document.querySelector('#position').textContent,'۲ از ۱۰');
 await ui.advance(999);await ui.click('pause');await ui.advance(90000);assert.ok(ui.document.querySelector('.search-preview'));await ui.click('resume');
 await ui.advance(1000);assert.ok(ui.document.querySelector('.search-preview'));await ui.advance(1);assert.ok(ui.document.querySelector('.search-grid'));
});

test('interface: device rotation pauses a timed reaction without recording extra responses',async()=>{
 const ui=await fixture({autoReview:false});await ui.click('open','[data-game="traffic"]');await ui.click('practice');await ui.advance(100);
 ui.window.dispatchEvent(new ui.window.Event('orientationchange'));assert.ok(ui.document.querySelector('#modal').open);const before=ui.document.querySelector('#time').textContent;await ui.advance(90000);assert.equal(ui.document.querySelector('#time').textContent,before);
 await ui.click('resume');assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');await ui.advance(trialMs(ui));assert.ok(ui.document.querySelector('.practice-review'));assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۵');
});

test('interface: device rotation also freezes the remaining countdown',async()=>{
 const ui=await fixture({autoReady:false,autoReview:false});await ui.click('open','[data-game="traffic"]');await ui.click('practice');await ui.click('begin-game');await ui.advance(1000);
 ui.window.dispatchEvent(new ui.window.Event('orientationchange'));assert.ok(ui.document.querySelector('#modal').open);
 await ui.advance(60000);assert.equal(ui.document.querySelector('#countdown-number').textContent,'۲');assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۰');
 await ui.click('resume');await ui.advance(1999);assert.ok(ui.document.querySelector('.game-countdown'));await ui.advance(1);
 assert.equal(ui.document.querySelector('#position').textContent,'۱ از ۵');assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');
});

test('interface: illustration decoding completes before the game clock is created',async()=>{
 const ui=await fixture({autoReady:false}),original=globalThis.Image;let finishDecode;
 class DeferredImage {set src(value){queueMicrotask(()=>this.onload());}decode(){return new Promise(resolve=>{finishDecode=resolve;});}}
 globalThis.Image=DeferredImage;
 try{
  await ui.click('open','[data-game="ark"]');await ui.click('practice');assert.equal(ui.document.querySelector('.play-panel'),null);await ui.advance(90000);assert.equal(ui.document.querySelector('.play-panel'),null);
  finishDecode();await ui.advance(0);assert.ok(ui.document.querySelector('.game-preparation'));await ui.click('begin-game');await ui.advance(3000);assert.equal(ui.document.querySelector('#time').textContent,'۰۰:۰۰');assert.ok(ui.document.querySelector('.adventure-scene .world-backdrop'));
 }finally{if(original===undefined)delete globalThis.Image;else globalThis.Image=original;}
});

test('interface: a rule notice keeps its full three seconds even when building the screen is slow',async()=>{
 const ui=await fixture();await ui.click('open','[data-game="stroop"]');await ui.click('practice');await finishReaction(ui,true);await ui.click('main-game');
 for(let i=0;i<39;i++)await ui.advance(trialMs(ui));
 const restore=ui.slowRendering(1500);
 try{
  await ui.advance(trialMs(ui));assert.ok(ui.document.querySelector('.automatic-rule-notice'));
  const active=ui.document.querySelector('#time').textContent;
  await ui.advance(0);assert.ok(ui.document.querySelector('.automatic-rule-notice'),'rendering must not consume the rule notice');
  await ui.advance(2999);assert.ok(ui.document.querySelector('.automatic-rule-notice'));assert.equal(ui.document.querySelector('#time').textContent,active);
  await ui.advance(1);assert.equal(ui.document.querySelector('.automatic-rule-notice'),null);assert.equal(ui.document.querySelector('.studio-stage').dataset.rulePhase,'1');assert.equal(ui.document.querySelector('.stimulus-shell').style.visibility,'visible');assert.equal(ui.document.querySelector('#time').textContent,active);
 }finally{restore();}
});

test('interface: starting immediately after changing material cannot be cancelled by its late guide refresh',async()=>{
 const ui=await fixture({autoReady:false});await ui.click('open','[data-game="nback"]');
 const fetcher=globalThis.fetch;let releaseGuide,releaseStart;
 const guide=new Promise(resolve=>{releaseGuide=resolve;}),start=new Promise(resolve=>{releaseStart=resolve;});let starts=0;
 globalThis.fetch=async(url,options)=>{
  const response=await fetcher(url,options);
  if(String(url).includes('/bootstrap'))await guide;
  if(String(url).endsWith('/sessions')&&options?.method==='POST'){starts++;await start;}
  return response;
 };
 await ui.click('material','[data-material="numbers"]');await ui.click('practice');assert.equal(starts,1);
 releaseGuide();await ui.advance(0);releaseStart();await ui.advance(0);
 assert.ok(ui.document.querySelector('.memory-preparation'),'the requested session must survive the older guide response');
 await ui.click('begin-game');await ui.advance(3000);assert.match(ui.document.querySelector('.memory-stage .symbol text').textContent,/^[0-9]$/);
});

test('interface: a failed start after changing material restores a coherent guide without another network request',async()=>{
 const ui=await fixture({autoReady:false});await ui.click('open','[data-game="nback"]');
 const fetcher=globalThis.fetch;let releaseGuide,failStart=true,refreshes=0;
 const guide=new Promise(resolve=>{releaseGuide=resolve;});
 globalThis.fetch=async(url,options)=>{
  if(String(url).endsWith('/sessions')&&options?.method==='POST'&&failStart)throw new Error('ارتباط قطع شد');
  if(String(url).includes('/bootstrap')){refreshes++;if(refreshes>1)throw new Error('هنوز آفلاین است');const response=await fetcher(url,options);await guide;return response;}
  return fetcher(url,options);
 };
 await ui.click('material','[data-material="numbers"]');await ui.click('practice');releaseGuide();await ui.advance(0);
 assert.equal(ui.document.querySelector('[data-action="material"].selected').dataset.material,'numbers','the selected mode must match the next session even after its start fails');
 assert.equal(ui.document.querySelector('[data-action="practice"]').disabled,false);assert.equal(refreshes,1,'restoring the guide must work offline');
 failStart=false;await ui.click('practice');assert.ok(ui.document.querySelector('.memory-preparation'));await ui.click('begin-game');await ui.advance(3000);assert.match(ui.document.querySelector('.memory-stage .symbol text').textContent,/^[0-9]$/);
});
