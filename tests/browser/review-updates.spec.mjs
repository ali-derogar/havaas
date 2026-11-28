import {trialMs,waitForPlay} from '../helpers/browser-timing.mjs';
import {test,expect,request} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {playSession,prepareFixtureSession} from '../helpers/play-session.mjs';

let seed;
test.beforeAll(async()=>{seed=JSON.parse(await readFile('.local/e2e-credentials.json','utf8'));});
async function clock(page){await page.addInitScript(()=>{let now=0,id=0;const callbacks=new Map();performance.now=()=>now;requestAnimationFrame=fn=>{callbacks.set(++id,fn);return id;};cancelAnimationFrame=id=>callbacks.delete(id);window.advanceGame=ms=>{now+=ms;const current=[...callbacks.values()];callbacks.clear();for(const fn of current)fn(now);};});}
async function advance(page,ms){await page.evaluate(ms=>window.advanceGame(ms),ms);}
async function click(page,action,selector=''){await page.locator(`[data-action="${action}"]${selector}:visible`).first().click();}
async function login(page){await page.goto('/');await page.locator('#login-form [name=identifier]').fill(seed.users.otherUser.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.hero')).toBeVisible();}
async function start(page,game,practice=true){await click(page,'open',`[data-game="${game}"]`);await click(page,practice?'practice':'main-game');await expect(page.locator('.game-preparation')).toBeVisible();}
async function begin(page){await click(page,'begin-game');await advance(page,3000);await waitForPlay(page);}
async function leave(page){await click(page,'pause');await click(page,'home');await expect(page.locator('.hero')).toBeVisible();}
async function baseline(page,gameId){const {csrfToken}=await(await page.request.get('/api/auth/session')).json();const run=await(await prepareFixtureSession(page.request,`/api/children/${seed.children[1].id}/sessions`,{headers:{'X-CSRF-Token':csrfToken},data:{clientExperienceVersion:4,gameId,kind:'baseline'}})).json();expect((await page.request.post(`/api/children/${seed.children[1].id}/sessions/${run.id}/complete`,{headers:{'X-CSRF-Token':csrfToken},data:{result:playSession(run)}})).ok()).toBe(true);}
async function policy(gameId,level){const api=await request.newContext({baseURL:'http://127.0.0.1:4181'});try{let auth=await(await api.get('/api/auth/session')).json();auth=await(await api.post('/api/auth/login',{headers:{'X-CSRF-Token':auth.csrfToken},data:{identifier:seed.users.admin.username,password:seed.password}})).json();expect((await api.patch(`/api/children/${seed.children[1].id}/difficulty`,{headers:{'X-CSRF-Token':auth.csrfToken},data:{gameId,level,mode:'fixed'}})).ok()).toBe(true);}finally{await api.dispose();}}

test('review: all 53 Persian clips preserve the recordings and decode as audible speech without clipping',async({page})=>{
 await page.goto('/');
 const clips=await page.evaluate(async()=>{
  const manifest=await(await fetch('/assets/audio/scripts.json')).json(),context=new OfflineAudioContext(1,1,24000),results=[];
  for(const key of Object.keys(manifest.scripts)){
   const response=await fetch(`/assets/audio/${key}.mp3`);if(!response.ok)throw Error(`Audio missing: ${key}`);
   const buffer=await context.decodeAudioData(await response.arrayBuffer()),samples=buffer.getChannelData(0);
   let square=0,clipped=0;for(const sample of samples){square+=sample*sample;if(Math.abs(sample)>=.999)clipped++;}
   results.push({key,duration:buffer.duration,channels:buffer.numberOfChannels,rms:Math.sqrt(square/samples.length),clipped:clipped/samples.length});
  }
  return {voice:manifest.voice,recorded:Object.keys(manifest.clips).length,generated:Object.keys(manifest.generated).length,results};
 });
 expect(clips.voice).toBe('user-provided-recordings');expect(clips.recorded).toBe(53);expect(clips.generated).toBe(0);expect(clips.results).toHaveLength(53);
 for(const clip of clips.results){expect(clip.duration,clip.key).toBeGreaterThan(1);expect(clip.duration,clip.key).toBeLessThan(22);expect(clip.channels,clip.key).toBe(1);expect(clip.rms,clip.key).toBeGreaterThan(.01);expect(clip.clipped,clip.key).toBeLessThan(.001);}
});

test('review: the lesson guide stays active through an answer and stops when the language changes',async({page})=>{
 await login(page);
 await page.evaluate(()=>{const play=HTMLMediaElement.prototype.play;window.lessonAudio=[];HTMLMediaElement.prototype.play=function(){window.lessonAudio.push(this);return play.call(this);};});
 await click(page,'open','[data-game="traffic"]');
 const guide=page.locator('#lesson-box [data-action="listen-guide"]');
 const status=page.locator('#lesson-box .audio-guide-status');
 await guide.click();await expect(guide).toHaveAttribute('aria-pressed','true');
 await click(page,'lesson-answer');await expect(guide).toHaveAttribute('aria-pressed','true');
 await expect(status).toHaveText('در حال پخش راهنمای صوتی');
 await page.locator('header [data-locale-select]').selectOption('en');
 await expect(guide).toHaveAttribute('aria-label','Play audio instructions');
 await expect(guide).toHaveAttribute('aria-pressed','false');
 expect(await page.evaluate(()=>window.lessonAudio.every(audio=>audio.paused))).toBe(true);
 await guide.click();await expect(guide).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>new URL(window.lessonAudio.at(-1).currentSrc).pathname)).toBe('/assets/audio/en/traffic-route.mp3');
 await click(page,'lesson-answer');await expect(guide).toHaveAttribute('aria-pressed','true');
 await expect(status).toHaveText('Playing audio instructions');
 await click(page,'lesson-next');await expect(guide).toHaveAttribute('aria-pressed','false');
 expect(await page.evaluate(()=>window.lessonAudio.every(audio=>audio.paused))).toBe(true);
});

test('review: Persian audio really plays, stops before countdown, and traffic reaches its flag without retreating',async({page})=>{
 await clock(page);await login(page);await baseline(page,'traffic');
 const completions=[];page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/complete'))completions.push(req);});
 await page.evaluate(()=>{const play=HTMLMediaElement.prototype.play;window.playedGuides=[];HTMLMediaElement.prototype.play=function(){window.playedGuides.push(this);return play.call(this);};});
 await start(page,'traffic');
 const clip=page.waitForResponse(r=>r.url().includes('/assets/audio/traffic-route.mp3')&&r.ok());await click(page,'listen-guide');await clip;
 await expect(page.locator('.game-preparation .guide-audio-button')).toHaveAttribute('aria-pressed','true');
 await expect.poll(()=>page.evaluate(()=>window.playedGuides[0]?.duration)).toBeGreaterThan(1);
 await page.screenshot({path:'.local/verification/review-spoken-guide.png',fullPage:true});
 await click(page,'begin-game');expect(await page.evaluate(()=>window.playedGuides.every(audio=>audio.paused))).toBe(true);await advance(page,3000);await waitForPlay(page);
 let previous=0,arrived=false;
 for(let i=0;i<5;i++){
  const green=await page.locator('.stimulus-shell').evaluate(el=>el.innerHTML.includes('#0ba867'));
  await advance(page,100);if(green)await click(page,'respond');
  const before=Number(await page.locator('.traffic-road').getAttribute('data-progress'));expect(before).toBeGreaterThanOrEqual(previous);previous=before;
  if(before===1){arrived=true;await expect(page.locator('.road-destination')).toHaveClass(/arrived/);await page.screenshot({path:'.local/verification/review-traffic-arrived.png',fullPage:true});}
  await advance(page,(await trialMs(page))-100);
  if(i<4){await click(page,'continue-review');expect(Number(await page.locator('.traffic-road').getAttribute('data-progress'))).toBeGreaterThanOrEqual(previous);}
 }
 expect(arrived).toBe(true);await click(page,'continue-review');await expect(page.locator('.result-card')).toBeVisible();await expect(page.locator('[data-action=main-game]')).toBeEnabled();expect(completions).toHaveLength(0);
});

test('review: moving birds remain selectable and pause freezes their route',async({page})=>{
 await clock(page);await login(page);await click(page,'open','[data-game="hunt"]');await click(page,'theme','[data-theme="bird"]');await click(page,'practice');await expect(page.locator('.game-preparation')).toBeVisible();await begin(page);
 const positions=()=>page.locator('.hunt-choice').evaluateAll(nodes=>nodes.map(node=>node.style.left));
 const initial=await positions();await advance(page,500);const moved=await positions();expect(moved).not.toEqual(initial);
 await click(page,'pause');await advance(page,20000);expect(await positions()).toEqual(moved);await click(page,'resume');expect(await positions()).toEqual(moved);
 const target=await page.evaluate(()=>{const goals=[...document.querySelectorAll('.target-mini .symbol')].map(el=>el.outerHTML);return [...document.querySelectorAll('.hunt-choice')].findIndex(el=>goals.includes(el.querySelector('.symbol').outerHTML));});
 if(target>=0)await click(page,'stimulus-response',`[data-choice="${target}"]`);
 await page.screenshot({path:'.local/verification/review-moving-birds.png',fullPage:true});
 await page.setViewportSize({width:360,height:740});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.locator('.response-button')).toBeInViewport();
 await page.screenshot({path:'.local/verification/review-moving-birds-mobile.png',fullPage:true});
});

test('review: crowded mission fields keep every object reachable and the spacecraft moves on the active clock',async({page})=>{
 await clock(page);await login(page);await baseline(page,'ark');await baseline(page,'space');await policy('ark','hard');await policy('space','hard');await page.reload();await expect(page.locator('.hero')).toBeVisible();
 for(const gameId of ['ark','space']){
  await start(page,gameId,false);await begin(page);await expect(page.locator('.scene-object')).toHaveCount(36);await expect(page.locator('.scattered-objects')).toBeVisible();
  for(const width of [360,768,1440]){
   await page.setViewportSize({width,height:900});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   const blocked=await page.locator('.scene-object').evaluateAll(nodes=>nodes.filter(node=>{
    node.scrollIntoView({block:'center',behavior:'instant'});const rect=node.getBoundingClientRect(),hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);return hit?.closest('.scene-object')!==node;
   }).map(node=>node.dataset.index));expect(blocked).toEqual([]);
   await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`.local/verification/review-${gameId}-crowded-${width}.png`,fullPage:true});
  }
  if(gameId==='space'){
   const ship=page.locator('.adventure-scene.space .scene-vehicle'),before=await ship.getAttribute('style');await advance(page,1000);const after=await ship.getAttribute('style');expect(after).not.toEqual(before);
   await click(page,'pause');await advance(page,20000);expect(await ship.getAttribute('style')).toEqual(after);await click(page,'resume');
  }
  await leave(page);
 }
});

test('review: second pass keeps spoken Stroop instructions aligned with all four illustrated rules',async({page})=>{
 await clock(page);await page.addInitScript(()=>{window.guideStarts=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.guideStarts.push(this.src.split('/').at(-1));return play.call(this);};});
 await login(page);await click(page,'open','[data-game="stroop"]');let sessions=0;
 page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/sessions'))sessions++;});
 for(let index=0;index<8;index++){
  const phase=Math.floor(index/2),box=page.locator('#lesson-box');
  await expect(box.locator('.stroop-rule-picture')).toHaveAttribute('data-rule-phase',String(phase));
  await expect(box.locator('[data-action=listen-guide]')).toHaveAttribute('data-guide',`stroop-${phase}-yellow`);
  await box.locator('[data-action=listen-guide]').click();
  await expect.poll(()=>page.evaluate(()=>window.guideStarts.at(-1))).toBe(`stroop-${phase}-yellow.mp3`);
  if(index===6){await page.setViewportSize({width:360,height:900});await box.screenshot({path:'.local/verification/review-second-stroop.png'});}
  await box.locator(`[data-action=lesson-answer][data-response="${index%2===0}"]`).click();
  await expect(box.locator('.lesson-feedback.good')).toBeVisible();await click(page,'lesson-next');
 }
 expect(sessions).toBe(0);
});

test('review: second pass teaches N-back sequentially without revealing the reference during scored play',async({page})=>{
 await clock(page);await login(page);await policy('nback','hard');await click(page,'open','[data-game="nback"]');const box=page.locator('#lesson-box');
 await expect(box.locator('.lesson-token')).toHaveCount(1);await expect(box.locator('[data-action=lesson-answer]')).toHaveCount(0);
 for(let index=1;index<=3;index++){await click(page,'lesson-memory-next');await expect(box.locator('.memory-walkthrough')).toHaveAttribute('data-memory-step',String(index));await expect(box.locator('.lesson-token')).toHaveCount(1);}
 await expect(box.locator('[data-action=lesson-answer]')).toHaveCount(2);await expect(box.locator('.reference')).toHaveCount(0);
 await box.locator('[data-action=lesson-answer][data-response=false]').click();await expect(box.locator('.lesson-feedback.wrong')).toBeVisible();await expect(box.locator('.lesson-token')).toHaveCount(4);
 await page.setViewportSize({width:360,height:900});await box.screenshot({path:'.local/verification/review-second-memory.png'});
 await click(page,'lesson-next');await click(page,'lesson-memory-help');await expect(box.locator('.lesson-token.reference')).toHaveCount(1);
 await box.locator('[data-action=lesson-answer][data-response=false]').click();await expect(box.locator('.lesson-feedback.good')).toBeVisible();
 await baseline(page,'nback');await click(page,'home');await start(page,'nback',false);await begin(page);
 await expect(page.locator('.memory-token.reference,.lesson-token')).toHaveCount(0);await expect(page.locator('.stimulus-shell .symbol')).toHaveCount(1);
});

test('review: second pass presents spoken pictorial needs and offers on-demand explanations in frozen practice reviews',async({page})=>{
 await clock(page);await page.addInitScript(()=>{window.guideStarts=[];window.guideMedia=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.guideStarts.push(this.src.split('/').at(-1));window.guideMedia.push(this);return play.call(this);};});
 await login(page);await start(page,'ark');
 const needs=page.locator('.game-preparation .need-audio');await expect(needs).toHaveCount(3);await expect(needs.locator('.need-art')).toHaveCount(3);
 await page.locator('.need-audio[data-guide=water]').click();await expect.poll(()=>page.evaluate(()=>window.guideStarts.at(-1))).toBe('water.mp3');
 await expect(page.locator('.need-audio[data-guide=water]')).toHaveAttribute('aria-pressed','true');await advance(page,20000);await expect(page.locator('#time')).toHaveText('۰۰:۰۰');
 await page.setViewportSize({width:360,height:900});await page.screenshot({path:'.local/verification/review-second-mission-needs.png',fullPage:true});await begin(page);
 expect(await page.evaluate(()=>window.guideMedia.every(audio=>audio.paused))).toBe(true);
 const item=page.locator('.scene-object');await item.click();await expect(page.locator('.practice-review')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>window.guideStarts.at(-1))).toMatch(/(water|food|medkit|not-needed)\.mp3/);
 const frozen=await page.locator('#time').textContent();await advance(page,20000);await expect(page.locator('#time')).toHaveText(frozen);
 await click(page,'continue-review');expect(await page.evaluate(()=>window.guideMedia.every(audio=>audio.paused))).toBe(true);
 await leave(page);await baseline(page,'ark');await policy('ark','hard');await start(page,'ark',false);await begin(page);
 await expect(page.locator('.mission-brief .need-art')).toHaveCount(6);await expect(page.locator('.mission-brief [data-action=listen-guide]')).toHaveCount(0);
 await expect(page.locator('.mission-story')).not.toHaveAttribute('open','');await expect(page.locator('.mission-story p')).toBeHidden();
});

test('review: keyboard hunting evaluates the focused lookalike instead of the whole target scene',async({page})=>{
 await clock(page);await login(page);await start(page,'hunt');await begin(page);
 for(let trial=0;trial<5;trial++){
  const field=await page.evaluate(()=>{
   const targets=[...document.querySelectorAll('.target-mini .symbol')].map(node=>node.outerHTML);
   const choices=[...document.querySelectorAll('.hunt-choice')].map(node=>node.querySelector('.symbol').outerHTML);
   return {hasTarget:choices.some(choice=>targets.includes(choice)),wrong:choices.findIndex(choice=>!targets.includes(choice))};
  });
  if(field.hasTarget){
   const wrong=page.locator(`.hunt-choice[data-choice="${field.wrong}"]`);await wrong.focus();await page.keyboard.press('Space');
   await expect(page.locator('.play-panel')).toHaveAttribute('data-response','wrong');
   await expect(wrong).toHaveAttribute('data-picked','wrong');
   await advance(page,await trialMs(page));await expect(page.locator('.practice-review.retry')).toBeVisible();return;
  }
  await advance(page,await trialMs(page));await click(page,'continue-review');
 }
 throw Error('Practice must contain two target trials');
});

test('review: search keeps keyboard focus after a rejected choice and direction keys select a nearby option',async({page})=>{
 await clock(page);await login(page);await baseline(page,'search');await policy('search','hard');await page.reload();await expect(page.locator('.hero')).toBeVisible();
 await start(page,'search',false);await begin(page);const target=await page.locator('.preview-target .symbol').evaluate(node=>node.outerHTML);
 await advance(page,2000);
 const wrong=await page.locator('.search-choice').evaluateAll((nodes,target)=>nodes.find(node=>node.querySelector('.symbol').outerHTML!==target).dataset.index,target);
 await page.locator(`.search-choice[data-index="${wrong}"]`).focus();await page.keyboard.press('Space');
 await expect(page.locator('.search-choice.rejected>.icon')).toHaveCount(1);
 await expect(page.locator('.search-choice:focus:not(:disabled)')).toHaveCount(1);
 const previous=await page.locator('.search-choice:focus').getAttribute('data-index');
 const center=await page.locator('.search-choice:focus').boundingBox();const direction=center.x>360?'ArrowLeft':'ArrowRight';
 await page.keyboard.press(direction);await expect(page.locator('.search-choice:focus')).not.toHaveAttribute('data-index',previous);
 for(const width of [360,768,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await page.setViewportSize({width:360,height:800});await page.screenshot({path:'.local/verification/review-v8-search.png',fullPage:true});
});

test('review: mission clock and departure dock stay visible while a child searches a crowded field',async({page})=>{
 await clock(page);await login(page);await baseline(page,'ark');await baseline(page,'space');await policy('ark','hard');await policy('space','hard');await page.reload();await expect(page.locator('.hero')).toBeVisible();
 for(const gameId of ['ark','space']){
  await page.setViewportSize({width:360,height:740});await start(page,gameId,false);await begin(page);
  for(const index of [0,18,35]){
   await page.locator('.scene-object').nth(index).scrollIntoViewIfNeeded();
   await expect(page.locator('.inventory')).toBeInViewport();await expect(page.locator('[data-action=depart]')).toBeInViewport();await expect(page.locator('.play-hud')).toBeInViewport();
  }
  await page.locator('.adventure-scene').evaluate(node=>node.scrollIntoView({block:'start'}));
  await page.screenshot({path:`.local/verification/review-v8-${gameId}-mobile.png`});
  await page.setViewportSize({width:1440,height:900});await page.screenshot({path:`.local/verification/review-v8-${gameId}-desktop.png`,fullPage:true});
  await leave(page);
 }
});
