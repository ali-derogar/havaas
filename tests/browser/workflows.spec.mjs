import {prepareFixtureSession} from '../helpers/play-session.mjs';
import {trialMs,waitForPlay} from '../helpers/browser-timing.mjs';
import { test,expect,request } from '@playwright/test';
import { readFile,writeFile } from 'node:fs/promises';
let seed,adminApi,adminCsrf;
test.beforeAll(async()=>{seed=JSON.parse(await readFile('.local/e2e-credentials.json','utf8'));adminApi=await request.newContext({baseURL:'http://127.0.0.1:4181'});adminCsrf=(await (await adminApi.get('/api/auth/session')).json()).csrfToken;const auth=await adminApi.post('/api/auth/login',{headers:{'X-CSRF-Token':adminCsrf},data:{identifier:seed.users.admin.username,password:seed.password}});adminCsrf=(await auth.json()).csrfToken;});
test.afterAll(async()=>{await adminApi?.dispose();});
async function setLevel(gameId,level,extra={}){const response=await adminApi.patch(`/api/children/${seed.children[0].id}/difficulty`,{headers:{'X-CSRF-Token':adminCsrf},data:{gameId,level,mode:'fixed',...extra}});expect(response.ok()).toBe(true);}
async function clock(page){await page.addInitScript(()=>{let now=0,id=0;const callbacks=new Map();performance.now=()=>now;requestAnimationFrame=fn=>{callbacks.set(++id,fn);return id;};cancelAnimationFrame=id=>callbacks.delete(id);window.advanceGame=ms=>{now+=ms;const current=[...callbacks.values()];callbacks.clear();for(const fn of current)fn(now);};});}
async function click(page,action,selector=''){
 if(action==='inspect-user'&&await page.locator(`[data-action="inspect-user"]${selector}`).count()===0){
  await click(page,'admin-users');
  if(await page.locator(`[data-action="inspect-user"]${selector}`).count()===0){
   const id=selector.match(/data-user="([^"]+)"/)?.[1],user=(await(await adminApi.get(`/api/users/${id}`)).json()).user;
   await page.locator('#user-filter-form [name=search]').fill(user.username);const refreshed=page.waitForResponse(r=>r.url().includes('/api/users?')&&r.status()===200);await page.locator('#user-filter-form button[type=submit]').click();await refreshed;
  }
 }
 if(['export-profile','export-trials'].includes(action)&&await page.locator('[data-action="user-tab"][data-tab="sessions"]').count())await click(page,'user-tab','[data-tab="sessions"]');
 const target=page.locator(`[data-action="${action}"]${selector}:visible`).first();
 if(await target.count()&&await target.evaluate(el=>Boolean(el.closest('.admin-sidebar')))&&await page.locator('.menu-toggle').isVisible()&&!await page.locator('body').evaluate(el=>el.classList.contains('admin-menu-open')))await page.locator('.menu-toggle').click();
 const endpoint=action==='admin'?'/api/admin/dashboard':action==='admin-users'?'/api/users?':action==='admin-invitations'?'/api/registration-links':null;
 const reportRefresh=['dashboard','select-record'].includes(action)&&await page.locator('.user-tabs').count()>0;
 const inspectedId=action==='inspect-user'?selector.match(/data-user="([^"]+)"/)?.[1]:null;
 const refresh=reportRefresh?page.waitForResponse(r=>r.url().includes('/reports?view=panel')&&r.status()===200):inspectedId?page.waitForResponse(r=>r.url().endsWith(`/api/users/${inspectedId}`)&&r.request().method()==='GET'&&r.status()===200):endpoint?page.waitForResponse(r=>r.url().includes(endpoint)&&r.status()===200):['open','material','search-mode','search-layout','hunt-mode','theme','level','adaptive-level','dashboard','account','assessment-reports','select-record','report-links'].includes(action)?page.waitForResponse(r=>r.url().includes('/api/bootstrap')&&r.status()===200):null;
 await target.click();
 if(refresh){const response=await refresh;await response.finished();await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));}
 if(action==='inspect-user')await expect(page.locator('.user-tabs')).toBeVisible();
 if(['practice','main-game','replay'].includes(action)){await expect(page.locator('.game-preparation')).toBeVisible();await click(page,'begin-game');await advance(page,3000);await waitForPlay(page);}
}
async function login(page,key='user'){await page.goto('/');await expect(page.locator('#login-form')).toBeVisible();await page.locator('#login-form [name=identifier]').fill(seed.users[key].username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator(key==='admin'?'.admin-main':'.hero')).toBeVisible();}
async function advance(page,ms){await page.evaluate(ms=>window.advanceGame(ms),ms);}
async function finishReaction(page,game){let guard=0;while(await page.locator('.result-card').count()===0&&guard++<180){if(await page.locator('[data-action=continue-review]').count()){await click(page,'continue-review');continue;}if(await page.locator('.automatic-rule-notice').count()){await advance(page,3000);continue;}if(await page.locator('[data-action=acknowledge]').count())await click(page,'acknowledge');await advance(page,50);if(game==='hunt'){
 const index=await page.evaluate(()=>{const targets=[...document.querySelectorAll('.target-mini .symbol')].map(el=>el.outerHTML);return [...document.querySelectorAll('.hunt-choice')].findIndex(el=>targets.includes(el.querySelector('.symbol').outerHTML));});if(index>=0)await click(page,'stimulus-response',`[data-choice="${index}"]`);
 }else await page.keyboard.press('Space');await advance(page,(await trialMs(page))-50);}expect(guard).toBeLessThan(180);await expect(page.locator('.local-note')).toContainText('ذخیره شد');}
const required={ark:['آب آشامیدنی','خوراک','کمک‌های اولیه','جلیقهٔ نجات','چراغ‌قوه','قطب‌نما'],space:['اکسیژن','لباس فضایی','سوخت','کلاه فضایی','خوراک','نقشهٔ فضایی']};
async function finishAdventure(page,game,practice=true){for(let i=0;i<60;i++){if(await page.locator('.result-card').count())break;if(await page.locator('[data-action=continue-review]').count()){await click(page,'continue-review');continue;}const items=await page.locator('.scene-object:not(.collected):not(.rejected)').evaluateAll(elements=>elements.map(el=>({index:el.dataset.index,name:el.querySelector('span').textContent,blocked:el.classList.contains('blocked')})));const blocked=items.find(i=>i.blocked),target=items.find(i=>required[game].includes(i.name));await advance(page,100);if(blocked)await click(page,'item',`[data-index="${blocked.index}"]`);else if(target)await click(page,'item',`[data-index="${target.index}"]`);else {if(!practice)await expect(page.locator('[data-action=depart]')).toBeInViewport();await click(page,practice?'reject-item':'depart');}}await expect(page.locator('.local-note')).toContainText('ذخیره شد');}
async function finishSearch(page,rounds){for(let i=0;i<rounds;i++){if(await page.locator('[data-action=next-round]').count()){if(i===1){await advance(page,45000);await expect(page.locator('.round-intermission')).toBeVisible();await expect(page.locator('.search-preview')).toHaveCount(0);}await click(page,'next-round');}await expect(page.locator('.search-preview')).toBeVisible();const targets=await page.locator('.preview-target .symbol').evaluateAll(elements=>elements.map(el=>el.outerHTML));await advance(page,2000);const indices=await page.locator('.search-choice').evaluateAll((elements,targets)=>elements.filter(el=>targets.includes(el.querySelector('.symbol').outerHTML)).map(el=>el.dataset.index),targets);for(const index of indices){await advance(page,150);if(i===0){await page.locator(`[data-action="search-choice"][data-index="${index}"]`).focus();await page.keyboard.press('Space');}else await click(page,'search-choice',`[data-index="${index}"]`);}if(await page.locator('[data-action=continue-review]').count())await click(page,'continue-review');}await expect(page.locator('.local-note')).toContainText('ذخیره شد');}
async function noOverflow(page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

test('admin overview, self registration, unified users and direct administrator creation work independently',async({page,browser})=>{
 await login(page,'admin');await expect(page.locator('.hero')).toHaveCount(0);await expect(page.locator('.admin-stats')).toBeVisible();await expect(page.locator('.activity-chart')).toBeVisible();expect(await page.locator('body').textContent()).not.toContain('پرونده');
 for(const width of [360,768,1440]){await page.setViewportSize({width,height:1000});await noOverflow(page);if(width===360){expect(await page.locator('.admin-sidebar').evaluate(el=>el.inert)).toBe(true);await page.locator('.menu-toggle').click();expect(await page.locator('.admin-sidebar').evaluate(el=>el.inert)).toBe(false);await page.keyboard.press('Escape');await expect(page.locator('.menu-toggle')).toBeFocused();}await page.screenshot({path:`.local/verification/admin-panel-${width}.png`,fullPage:true});}
 await click(page,'new-user');await click(page,'create-mode','[data-mode="link"]');await page.locator('#registration-link-form [name=label]').fill('مراجع دعوت‌شده');await page.locator('#registration-link-form button[type=submit]').click();await expect(page.locator('#invitation-url')).toBeVisible();const url=await page.locator('#invitation-url').inputValue();expect(url).toContain('#register/');
 const context=await browser.newContext(),invited=await context.newPage();
 try{await invited.goto(url);await expect(invited.locator('#registration-form')).toBeVisible();expect(await invited.locator('body').textContent()).not.toContain('یادداشت بالینی');const form=invited.locator('#registration-form');for(const [name,value] of Object.entries({username:'invited-client',firstName:'مراجع',lastName:'تازه',school:'امید',password:'Invited-test-password-2026!'}))await form.locator(`[name=${name}]`).fill(value);await form.locator('[data-birth-part=year]').selectOption('1394');await form.locator('[data-birth-part=month]').selectOption('10');await form.locator('[data-birth-part=day]').selectOption('11');await form.locator('[name=grade]').selectOption({label:'پایهٔ ۳'});await form.locator('button[type=submit]').click();await expect(invited.locator('.hero')).toBeVisible();await expect(invited.locator('.profile-strip')).toContainText('مراجع تازه');await expect(invited.locator('[data-action=admin]')).toHaveCount(0);for(const width of [360,768,1440]){await invited.setViewportSize({width,height:1000});await noOverflow(invited);await invited.screenshot({path:`.local/verification/client-dashboard-${width}.png`,fullPage:true});}await invited.goto(url);await expect(invited.getByRole('heading',{name:'ثبت‌نام در دسترس نیست'})).toBeVisible();}finally{await context.close();}
 await click(page,'close-modal');await click(page,'admin-invitations');await expect(page.locator('.invitation-row').filter({hasText:'مراجع دعوت‌شده'})).toContainText('استفاده‌شده');await click(page,'admin-users');await expect(page.locator('.members-table')).toContainText('invited-client');
 await click(page,'new-user');const form=page.locator('#create-user-form');await form.locator('[name=role]').selectOption('admin');await form.locator('[name=name]').fill('ادمین تازه');await form.locator('[name=username]').fill('direct-admin');await form.locator('[name=password]').fill('Temporary-admin-password-2026!');await expect(form.locator('#new-profile-fields')).toBeHidden();await form.locator('button[type=submit]').click();await expect(page.locator('.members-table')).toContainText('direct-admin');
 const c2=await browser.newContext(),newAdmin=await c2.newPage();try{await newAdmin.goto('/');await newAdmin.locator('#login-form [name=identifier]').fill('DIRECT-ADMIN');await newAdmin.locator('#login-form [name=password]').fill('Temporary-admin-password-2026!');await newAdmin.locator('#login-form button[type=submit]').click();await expect(newAdmin.locator('#password-form')).toBeVisible();await expect(newAdmin.locator('.members-table')).toHaveCount(0);await newAdmin.locator('[name=currentPassword]').fill('Temporary-admin-password-2026!');await newAdmin.locator('#password-form [name=password]').fill('Personal-admin-password-2026!');await newAdmin.locator('#password-form button[type=submit]').click();await expect(newAdmin.locator('.admin-stats')).toBeVisible();}finally{await c2.close();}
 await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="details"]');await expect(page.locator('#edit-user-form')).toBeVisible();await click(page,'reset-link');await expect(page.locator('#invitation-url')).toHaveValue(/#invite\//);
});

test('seven baselines sync on another device, parent report needs no account, and admin reviews raw data',async({page,browser})=>{
 await clock(page);await login(page);await click(page,'assessment');await click(page,'assessment-next');
 for(const [i,game] of ['hunt','ark','space','traffic','search','nback','stroop'].entries()){
  await expect(page.locator('.guided-banner')).toBeVisible();await click(page,'practice');if(required[game])await finishAdventure(page,game);else if(game==='search')await finishSearch(page,5);else await finishReaction(page,game);if(i<6)await click(page,'assessment-next');
 }
 await click(page,'assessment');await expect(page.locator('.assessment-state.done')).toHaveCount(7);await page.reload();await expect(page.locator('.assessment-state.done')).toHaveCount(7);await click(page,'assessment-reports');await expect(page.locator('.session-history tbody tr')).toHaveCount(7);await page.locator('.session-history [data-action=select-record]').last().click();await expect(page.locator('.progress-chart')).toBeVisible();
 const family=await browser.newContext(),second=await family.newPage();await clock(second);await login(second);await click(second,'assessment');await expect(second.locator('.assessment-state.done')).toHaveCount(7);await click(second,'assessment-reports');await expect(second.locator('.parent-narrative')).toBeVisible();await expect(second.locator('[data-action=export-profile]')).toHaveCount(0);await expect(second.locator('[data-action=export-trials]')).toHaveCount(0);expect(await second.locator('body').textContent()).not.toContain('clinical-secret');
 await click(second,'report-links');await second.locator('#report-link-form button[type=submit]').click();const url=await second.locator('#invitation-url').inputValue();
 const guestContext=await browser.newContext(),parent=await guestContext.newPage();await parent.goto(url);await expect(parent.locator('.public-report')).toBeVisible();await expect(parent.locator('#login-form')).toHaveCount(0);await expect(parent.locator('.parent-narrative')).toBeVisible();await expect(parent.locator('.outcome-details')).toHaveCount(0);
 for(const width of [360,768,1440]){await parent.setViewportSize({width,height:1000});await noOverflow(parent);await parent.screenshot({path:`.local/verification/server-parent-${width}.png`,fullPage:true});}
 await parent.emulateMedia({media:'print'});const pdf=await parent.pdf({printBackground:true});expect(pdf.subarray(0,4).toString()).toBe('%PDF');expect(pdf.length).toBeGreaterThan(2000);await writeFile('.local/verification/server-parent-report.pdf',pdf);await parent.emulateMedia({media:'screen'});
 const reviewerContext=await browser.newContext(),reviewer=await reviewerContext.newPage();await login(reviewer,'admin');await click(reviewer,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(reviewer,'user-tab','[data-tab="sessions"]');await reviewer.locator('[data-report-filter=kind]').selectOption('baseline');await expect(reviewer.locator('.outcome-details')).toBeVisible();await click(reviewer,'user-tab','[data-tab="difficulty"]');await reviewer.locator('#policy-game').selectOption('traffic');await reviewer.locator('#admin-difficulty-form [name=mode]').selectOption('fixed');await reviewer.locator('#admin-difficulty-form [name=level]').selectOption('hard');await reviewer.locator('#admin-difficulty-form button[type=submit]').click();await expect(reviewer.locator('#account-status')).toContainText('ذخیره شد');expect(await reviewer.locator('body').textContent()).toContain('clinical-secret-0');
 for(const width of [360,768,1440]){await reviewer.setViewportSize({width,height:1000});await noOverflow(reviewer);await reviewer.screenshot({path:`.local/verification/admin-user-${width}.png`,fullPage:true});}
 const other=await browser.newContext(),otherPage=await other.newPage();await login(otherPage,'otherUser');await expect(otherPage.locator('.profile-strip')).toContainText('علی');expect((await other.request.get(`/api/children/${seed.children[0].id}/reports`)).status()).toBe(404);await other.close();
 await setLevel('search','hard',{targetCount:2,material:'letters',layout:'scattered'});await click(page,'home');await click(page,'open','[data-game="search"]');await click(page,'search-mode','[data-mode="dual"]');await click(page,'material','[data-material="letters"]');await click(page,'search-layout','[data-layout="scattered"]');await click(page,'practice');await finishSearch(page,5);
 await click(second,'home');await click(second,'open','[data-game="search"]');await click(second,'search-mode','[data-mode="dual"]');await click(second,'material','[data-material="letters"]');await click(second,'search-layout','[data-layout="scattered"]');await expect(second.locator('[data-action=level]').first()).toBeDisabled();await click(second,'main-game');await expect(second.locator('.level-pill')).toContainText('سخت');await finishSearch(second,10);await expect(second.locator('.result-main-score')).toContainText('۲۰');await click(second,'dashboard');await expect(second.locator('.report-focus')).toContainText('دو حرف');
 await click(page,'home');await click(page,'open','[data-game="ark"]');await click(page,'main-game');await finishAdventure(page,'ark',false);await click(reviewer,'admin');await click(reviewer,'inspect-user',`[data-user="${seed.users.user.id}"]`);const download=reviewer.waitForEvent('download');await click(reviewer,'export-profile');expect((await download).suggestedFilename()).toBe('havaas-profile.json');
 await click(second,'report-links');await click(second,'revoke-report-link');await parent.reload();await expect(parent.locator('h1')).toContainText('گزارش در دسترس نیست');await reviewerContext.close();await family.close();await guestContext.close();
});

test('a failed completion stays pending and can be saved after reauthentication without duplication',async({page})=>{
 await clock(page);await login(page,'user');
 const {playSession}=await import('../helpers/play-session.mjs'),{csrfToken}=await (await page.request.get('/api/auth/session')).json(),headers={'X-CSRF-Token':csrfToken};
 const run=await (await prepareFixtureSession(page.request,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId:'traffic',kind:'baseline'}})).json();expect((await page.request.post(`/api/children/${seed.children[0].id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);
 await click(page,'open','[data-game="traffic"]');await click(page,'main-game');
 await page.route('**/api/children/*/sessions/*/complete',route=>route.abort('failed'));
 for(let i=0;i<150;i++){await advance(page,100);await page.keyboard.press('Space');await advance(page,(await trialMs(page))-100);}
 await expect(page.locator('[data-action=retry-save]')).toBeVisible();await expect(page.locator('.result-actions button').first()).toBeDisabled();
 const pendingURL=page.url();await page.locator('.client-header .brand').click();await expect(page).toHaveURL(pendingURL);await expect(page.locator('[data-action=retry-save]')).toBeVisible();
 await page.goBack();await expect(page).toHaveURL(pendingURL);await expect(page.locator('[data-action=retry-save]')).toBeVisible();
 await page.unroute('**/api/children/*/sessions/*/complete');await page.context().clearCookies();await click(page,'reauth');await page.locator('#modal #login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#modal #login-form [name=password]').fill(seed.password);await page.locator('#modal #login-form button[type=submit]').click();await expect(page.locator('.local-note')).toContainText('ذخیره شد');await expect(page.locator('.result-actions button').first()).toBeEnabled();await click(page,'dashboard');await expect(page.locator('.report-metrics')).toBeVisible();
});

test('every main game completes and its preparation and arena fit mobile, tablet and desktop',async({page})=>{
 const {playSession}=await import('../helpers/play-session.mjs');await clock(page);await login(page);
 const {csrfToken}=await (await page.request.get('/api/auth/session')).json(),headers={'X-CSRF-Token':csrfToken};
 // Each main mode has its own completed initial assessment, even when run in isolation.
 for(const gameId of ['hunt','ark','space','traffic','search','nback','stroop']){
  const runResponse=await prepareFixtureSession(page.request,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId,kind:'baseline'}});expect(runResponse.ok()).toBe(true);
  const run=await runResponse.json();const saved=await page.request.post(`/api/children/${seed.children[0].id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}});expect(saved.ok()).toBe(true);
 }
 for(const game of ['hunt','ark','space','traffic','search','nback','stroop']){
  await click(page,'home');await click(page,'open',`[data-game="${game}"]`);
  await page.locator('[data-action="main-game"]').first().click();await expect(page.locator('.game-preparation')).toBeVisible();
  for(const width of [360,768,1440]){await page.setViewportSize({width,height:900});await noOverflow(page);await page.screenshot({path:`.local/verification/game-${game}-ready-${width}.png`,fullPage:true});}
  await page.setViewportSize({width:360,height:780});await expect(page.locator('.site-header')).toBeHidden();await click(page,'begin-game');await advance(page,3000);await waitForPlay(page);
  for(const width of [360,768,1440]){await page.setViewportSize({width,height:900});await noOverflow(page);await page.screenshot({path:`.local/verification/game-${game}-play-${width}.png`,fullPage:true});}
  await page.setViewportSize({width:360,height:780});if(!required[game]&&game!=='search')await expect(page.locator('.response-button')).toBeInViewport();
  if(required[game])await finishAdventure(page,game,false);else if(game==='search')await finishSearch(page,10);else await finishReaction(page,game);
  await expect(page.locator('.result-card')).toBeVisible();await expect(page.locator('.site-header')).toBeVisible();await noOverflow(page);
  const emptyStars=page.locator('.result-stars>span:not(.earned)');
  for(const star of await emptyStars.all())await expect(star).toHaveText('☆');
  const earnedStars=await page.locator('.result-stars>.earned').count();
  await expect(page.locator('.result-stars')).toHaveAttribute('aria-label',`${earnedStars.toLocaleString('fa-IR')} ستاره از ۳`);
  if(await page.locator('.result-learning').count()){await page.locator('.result-learning>summary').click();await expect(page.locator('.recap-step').first()).toBeVisible();await noOverflow(page);}
  if(required[game]){await expect(page.locator('.mission-outcome-art.departed')).toBeVisible();await page.emulateMedia({reducedMotion:'reduce'});expect(await page.locator('.outcome-vehicle').evaluate(el=>getComputedStyle(el).animationName)).toBe('none');await page.emulateMedia({reducedMotion:'no-preference'});}
  await page.screenshot({path:`.local/verification/game-${game}-result-360.png`,fullPage:true,animations:'disabled'});
 }
});


test('interactive search lessons work by keyboard, allow retry, and finish without recording a game',async({page})=>{
 await clock(page);await login(page);await click(page,'open','[data-game="search"]');await click(page,'search-mode','[data-mode="dual"]');await click(page,'material','[data-material="letters"]');
 const indices=await page.locator('#lesson-box').evaluate(box=>{const targets=[...box.querySelectorAll('.lesson-search-samples .symbol')].map(el=>el.outerHTML);return [...box.querySelectorAll('.lesson-choice')].map(el=>({index:el.dataset.index,correct:targets.includes(el.querySelector('.symbol').outerHTML)}));});
 await click(page,'lesson-choice',`[data-index="${indices.find(i=>!i.correct).index}"]`);await expect(page.locator('.lesson-feedback.wrong')).toBeVisible();
 for(const target of indices.filter(i=>i.correct)){await page.locator(`[data-action=lesson-choice][data-index="${target.index}"]`).focus();await page.keyboard.press('Space');}
 await expect(page.locator('.lesson-choice.found')).toHaveCount(2);await expect(page.locator('[data-action=lesson-next]')).toBeVisible();await click(page,'lesson-next');await expect(page.locator('.lesson-choice')).toHaveCount(0);await click(page,'lesson-hide');await expect(page.locator('.lesson-search-samples .symbol')).toHaveCount(0);await expect(page.locator('.lesson-choice')).toHaveCount(4);
 await page.setViewportSize({width:360,height:780});await noOverflow(page);await page.locator('#lesson-box').screenshot({path:'.local/verification/search-interactive-lesson-360.png'});
});

test.describe('touch gameplay',()=>{
 test.use({hasTouch:true,viewport:{width:360,height:780}});
 test('a real touch on the response button records one onset response and leaves the next trial unanswered',async({page})=>{
  const {playSession}=await import('../helpers/play-session.mjs');await clock(page);await login(page,'user');
  const {csrfToken}=await (await page.request.get('/api/auth/session')).json(),headers={'X-CSRF-Token':csrfToken};
  const run=await (await prepareFixtureSession(page.request,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId:'traffic',kind:'baseline'}})).json();expect((await page.request.post(`/api/children/${seed.children[0].id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);
  await click(page,'open','[data-game="traffic"]');await click(page,'main-game');let submitted;
  page.on('request',request=>{if(request.url().endsWith('/complete'))submitted=request.postDataJSON().result;});
  const button=page.locator('.response-button');await expect(button).toBeInViewport();await advance(page,100);const bounds=await button.boundingBox();await page.touchscreen.tap(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await expect(button).toBeDisabled();
  await advance(page,(await trialMs(page))-100);await advance(page,await trialMs(page));await finishReaction(page,'traffic');expect(submitted.outcomes[0].reactionMs).toBe(100);expect(submitted.outcomes[0].response).toBe(true);expect(submitted.outcomes[1].response).toBe(false);expect(submitted.outcomes).toHaveLength(150);
 });
});

test('hunt hit areas stay separate and the response remains reachable on short portrait and landscape screens',async({page})=>{
 const {playSession}=await import('../helpers/play-session.mjs');await clock(page);await login(page);
 const {csrfToken}=await (await page.request.get('/api/auth/session')).json(),headers={'X-CSRF-Token':csrfToken};
 const run=await (await prepareFixtureSession(page.request,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId:'hunt',kind:'baseline'}})).json();expect((await page.request.post(`/api/children/${seed.children[0].id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);
 for(const level of ['easy','medium','hard']){
  await setLevel('hunt',level);await click(page,'open','[data-game="hunt"]');await click(page,'main-game');
  for(const viewport of [{width:360,height:600},{width:800,height:360}]){
   await page.setViewportSize(viewport);await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));if(await page.locator('#modal[open]').count())await click(page,'resume');await advance(page,0);
   const boxes=await page.locator('.hunt-choice').evaluateAll(elements=>elements.map(el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};}));
   for(const [i,a] of boxes.entries()){expect(a.width).toBeGreaterThanOrEqual(44);expect(a.height).toBeGreaterThanOrEqual(44);expect(a.top).toBeGreaterThanOrEqual(0);expect(a.bottom).toBeLessThanOrEqual(viewport.height+1);for(const b of boxes.slice(i+1))expect(Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5).toBe(false);}
   const button=await page.locator('.response-button').boundingBox();expect(button.y).toBeGreaterThanOrEqual(0);expect(button.y+button.height).toBeLessThanOrEqual(viewport.height+1);await noOverflow(page);
   await page.screenshot({path:`.local/verification/hunt-${level}-${viewport.width}x${viewport.height}.png`,fullPage:true});
  }
  await click(page,'pause');await click(page,'home');
 }
});

test('admin can switch the reviewed client from the report selector without returning to the previous account',async({page})=>{
 const [first,second]=await Promise.all([seed.users.user.id,seed.users.otherUser.id].map(async id=>await(await adminApi.get(`/api/users/${id}`)).json()));
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);
 await click(page,'user-tab','[data-tab="details"]');await expect(page.locator('#profile-form [name=firstName]')).toHaveValue(first.profile.firstName);
 await click(page,'user-tab','[data-tab="sessions"]');await page.locator('#report-client-filter [name=search]').fill(seed.users.otherUser.username);await page.locator('#report-client-filter button:not([type])').click();await expect(page.locator(`#report-profile option[value="${seed.children[1].id}"]`)).toHaveCount(1);await page.locator('#report-profile').selectOption(seed.children[1].id);
 await expect(page.getByRole('heading',{level:1,name:`بررسی ${second.user.name}`,exact:true})).toBeVisible();
 await click(page,'user-tab','[data-tab="details"]');await expect(page.locator('#profile-form [name=firstName]')).toHaveValue(second.profile.firstName);await expect(page.locator('#profile-form [name=concerns]')).toHaveValue(second.profile.concerns);await expect(page.locator('#edit-user-form')).toHaveAttribute('data-user',seed.users.otherUser.id);
 await click(page,'user-tab','[data-tab="sessions"]');await page.locator('#report-client-filter [name=search]').fill(first.user.name);await page.locator('#report-client-filter button:not([type])').click();await expect(page.locator(`#report-profile option[value="${seed.children[0].id}"]`)).toHaveCount(1);await page.locator('#report-profile').selectOption(seed.children[0].id);
 await expect(page.getByRole('heading',{level:1,name:`بررسی ${first.user.name}`,exact:true})).toBeVisible();await click(page,'user-tab','[data-tab="details"]');await expect(page.locator('#profile-form [name=firstName]')).toHaveValue(first.profile.firstName);await expect(page.locator('#edit-user-form')).toHaveAttribute('data-user',seed.users.user.id);
});

test('a pending report refresh preserves a newly typed client search and keyboard focus',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);
 await click(page,'user-tab','[data-tab="sessions"]');await expect(page.locator('#report-client-filter')).toBeVisible();await expect(page.locator('#user-sessions')).not.toHaveAttribute('aria-busy','true');
 await click(page,'user-tab','[data-tab="details"]');
 let release,ready,delayed=false;
 const gate=new Promise(resolve=>release=resolve),requested=new Promise(resolve=>ready=resolve);
 await page.route('**/api/children/*/reports?**',async route=>{if(delayed)return route.continue();delayed=true;const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await click(page,'user-tab','[data-tab="sessions"]');await requested;
  const search=page.locator('#report-client-filter [name=search]');await search.fill(seed.users.otherUser.username);
  await search.evaluate(input=>input.setSelectionRange(2,4));
  release();await expect(page.locator('#user-sessions')).not.toHaveAttribute('aria-busy','true');
  await expect(search).toHaveValue(seed.users.otherUser.username);await expect(search).toBeFocused();
  expect(await search.evaluate(input=>[input.selectionStart,input.selectionEnd])).toEqual([2,4]);
  const filtered=page.waitForRequest(req=>req.url().includes('/api/users?role=user')&&new URL(req.url()).searchParams.get('search')===seed.users.otherUser.username);
  await page.locator('#report-client-filter button:not([type])').click();await filtered;
  await expect(page.locator(`#report-profile option[value="${seed.children[1].id}"]`)).toHaveCount(1);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('malformed and unknown parent links show a report error even when the browser is signed in as admin',async({page})=>{
 await login(page,'admin');const errors=[],privateRequests=[];page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(/\/api\/(bootstrap|users)(?:[/?]|$)/.test(request.url()))privateRequests.push(request.url());});
 for(const token of ['incomplete-link','0'.repeat(64)]){
  await page.goto(`/#report/${token}`);await expect(page.getByRole('heading',{name:'گزارش در دسترس نیست',exact:true})).toBeVisible();await expect(page.locator('#login-form')).toHaveCount(0);await expect(page.locator('.admin-main')).toHaveCount(0);await expect(page.locator('[data-action=admin]')).toHaveCount(0);await expect(page.locator('.public-report')).toHaveCount(0);await page.reload();await expect(page.getByRole('heading',{name:'گزارش در دسترس نیست',exact:true})).toBeVisible();await expect(page.locator('#login-form')).toHaveCount(0);
 }
 expect(privateRequests).toHaveLength(0);expect(errors).toHaveLength(0);
});

test('leaving while a session is starting cancels late success and failure without blocking another game',async({page})=>{
 await login(page);
 for(const abort of [false,true]){
  await click(page,'home');await click(page,'open','[data-game="traffic"]');
  let release;const gate=new Promise(resolve=>release=resolve);await page.route('**/api/children/*/sessions',async route=>{await gate;if(abort)await route.abort('failed');else await route.continue();});
  try{
   const requested=page.waitForRequest(request=>request.url().endsWith('/sessions')&&request.method()==='POST');const repeat=page.locator('[data-action=baseline]');await (await repeat.count()?repeat:page.locator('[data-action=practice]')).click();await requested;
   await page.goBack();await expect(page.locator('.hero')).toBeVisible();await page.locator('.game-card[data-action=open][data-game=hunt]').click();await expect(page.getByRole('heading',{name:'شکار هدفمند',exact:true})).toBeVisible();
   const completed=abort?page.waitForEvent('requestfailed',{predicate:request=>request.url().endsWith('/sessions')}):page.waitForResponse(response=>response.url().endsWith('/sessions')&&response.status()===201);release();await completed;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await expect(page.getByRole('heading',{name:'شکار هدفمند',exact:true})).toBeVisible();await expect(page.locator('.game-preparation')).toHaveCount(0);await expect(page.locator('#app-status')).toHaveCount(0);await expect(page).toHaveURL(/#hunt$/);
  }finally{release();await page.unrouteAll({behavior:'wait'});}
 }
});

test('failed history navigation restores the game start button while the old request is pending',async({page})=>{
 await login(page);await click(page,'open','[data-game="traffic"]');
 const practice=page.locator('[data-action=practice]');
 const quotaRequested=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/play-quota');
 const {promise:hold,resolve:release}=Promise.withResolvers();
 await page.route('**/api/play-quota',async route=>{await hold;await route.continue();});
 await page.route('**/api/bootstrap*',route=>route.abort('failed'),{times:1});
 try{
  await practice.click();await quotaRequested;
  await expect(practice).toBeDisabled();
  await page.evaluate(()=>{location.hash='#account';});
  await expect(page.locator('#app-status')).toContainText('اتصال به مرکز برقرار نشد');
  await expect(practice).toBeEnabled();
  const oldResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/play-quota');
  release();await oldResponse;
  await practice.click();
  await expect(page.locator('.game-preparation')).toBeVisible();
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

for(const delayed of ['user','bootstrap'])test(`an old admin ${delayed} response cannot render clinical data after switching to the client in the same tab`,async({page})=>{
 await login(page,'admin');await click(page,'admin-users');let release,ready,intercepted=false;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);
 await page.locator('#user-filter-form [name=search]').fill(seed.users.user.username);const listed=page.waitForResponse(r=>r.url().includes('/api/users?')&&r.status()===200);await page.locator('#user-filter-form button[type=submit]').click();await listed;await expect(page.locator(`[data-action=inspect-user][data-user="${seed.users.user.id}"]`)).toBeVisible();
 const matches=url=>delayed==='user'?url.endsWith(`/api/users/${seed.users.user.id}`):url.includes('/api/bootstrap');
 await page.route(delayed==='user'?`**/api/users/${seed.users.user.id}`:'**/api/bootstrap*',async route=>{if(intercepted)return route.continue();intercepted=true;const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await page.locator(`[data-action=inspect-user][data-user="${seed.users.user.id}"]`).click();await fetched;await click(page,'logout');await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.hero')).toBeVisible();
  const response=page.waitForResponse(response=>matches(response.url()));release();await response;await page.waitForLoadState('networkidle');
  await expect(page.locator('.hero')).toBeVisible();await expect(page.locator('#profile-form')).toHaveCount(0);await expect(page.locator('.admin-main')).toHaveCount(0);expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('logout removes the private screen even if loading the next login session fails',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="details"]');await expect(page.locator('#profile-form [name=concerns]')).toHaveValue('clinical-secret-0');
 await page.route('**/api/auth/session',route=>route.abort('failed'));await click(page,'logout');await expect(page.locator('#login-form')).toBeVisible();await expect(page.locator('#account-error')).not.toBeEmpty();await expect(page.locator('#profile-form')).toHaveCount(0);expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
 await page.unroute('**/api/auth/session');await page.locator('#login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.hero')).toBeVisible();expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
});

test('a pending report link protects account changes and cannot appear in the next family account',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'report-links');let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);
 const path=`/api/children/${seed.children[0].id}/report-links`;await page.route(`**${path}`,async route=>{if(route.request().method()!=='POST')return route.continue();const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await page.locator('#report-link-form button[type=submit]').click();await fetched;await click(page,'logout');await expect(page.locator('.navigation-confirm')).toContainText('در حال ثبت اطلاعات');await page.locator('[data-guard=stay]').click();
  const response=page.waitForResponse(response=>response.url().endsWith(path)&&response.request().method()==='POST');release();await response;await expect(page.locator('#invitation-url')).toBeVisible();await click(page,'logout');await page.locator('#login-form [name=identifier]').fill(seed.users.otherUser.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.hero')).toBeVisible();await click(page,'report-links');await page.waitForLoadState('networkidle');
  await expect(page.locator('#invitation-url')).toHaveCount(0);expect(await page.locator('body').textContent()).not.toContain('سارا');await expect(page.locator('.page-title')).toContainText('علی');
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('a delayed raw CSV export does not download after switching from admin to a user',async({page})=>{
 const {playSession}=await import('../helpers/play-session.mjs'),headers={'X-CSRF-Token':adminCsrf};const run=await (await prepareFixtureSession(adminApi,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId:'traffic',kind:'baseline'}})).json();expect((await adminApi.post(`/api/children/${seed.children[0].id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="sessions"]');await page.locator('[data-report-filter=kind]').selectOption('baseline');await expect(page.locator('[data-action=export-trials]')).toBeVisible();const allowed=page.waitForEvent('download');await click(page,'export-trials');const file=await allowed;expect(file.suggestedFilename()).toBe('havaas-responses.csv');const chunks=[];for await(const chunk of await file.createReadStream())chunks.push(chunk);const csv=Buffer.concat(chunks);expect(csv.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf]))).toBe(true);expect(csv.toString('utf8')).toContain('ردیف');
 let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve),downloads=[];page.on('download',download=>downloads.push(download));await page.route('**/api/children/*/sessions/*/export',async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await click(page,'export-trials');await fetched;await click(page,'logout');await page.locator('#login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.hero')).toBeVisible();
  const response=page.waitForResponse(response=>response.url().includes('/sessions/')&&response.url().endsWith('/export'));release();await response;await page.waitForLoadState('networkidle');expect(downloads).toHaveLength(0);await expect(page.locator('.hero')).toBeVisible();
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('legacy import validates files, recognizes a repeat, and lets its owner start training from the imported baseline',async({page,browser})=>{
 const {playSession}=await import('../helpers/play-session.mjs'),{normalizeSettings}=await import('../../server/domain.js');
 const result=playSession({clientExperienceVersion:4,id:'legacy-browser-run',kind:'baseline',settings:{...normalizeSettings({gameId:'traffic'}),seed:42}});delete result.variant;
 const profile={id:'legacy-browser-case',firstName:'انتقال',lastName:'مرورگری',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید',concerns:'private-import-note',createdAt:'2026-01-01T12:00:00.000+03:30'},document={version:1,profile,records:[{clientExperienceVersion:4,id:'legacy-browser-result',profileId:profile.id,kind:'baseline',result}]};
 const upload=async data=>page.locator('#import-file').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await login(page,'admin');await click(page,'account');
 await upload({...document,records:[{...document.records[0],result:{...result,finishedAt:'2026-02-30T12:00:00Z'}}]});await expect(page.locator('#import-preview [role=alert]')).toBeVisible();await expect(page.locator('[data-action=commit-import]')).toHaveCount(0);
 await upload(document);await expect(page.locator('.import-mapping [name=targetId]')).toHaveValue('');await click(page,'import-create-user');await page.locator('#create-user-form [name=username]').fill('legacy-browser-client');await page.locator('#create-user-form [name=password]').fill('Imported-client-password-2026!');await page.locator('#create-user-form button[type=submit]').click();await expect(page.locator('#modal')).not.toBeVisible();
 const commit=page.waitForResponse(response=>response.url().endsWith('/api/imports/commit'));await click(page,'commit-import');const imported=await (await commit).json();expect(imported.createdProfiles).toBe(0);expect(imported.importedRecords).toBe(1);const childId=imported.childIds[0];await expect(page.locator('#account-status')).toContainText('منتقل شد');
 await upload({...document,profile:Object.fromEntries(Object.entries(profile).reverse())});await expect(page.locator('.import-mapping [name=targetId]')).toHaveValue(childId);
 const repeat=page.waitForResponse(response=>response.url().endsWith('/api/imports/commit'));await click(page,'commit-import');const repeated=await (await repeat).json();expect(repeated.createdProfiles).toBe(0);expect(repeated.importedRecords).toBe(0);await expect(page.locator('#account-status')).toContainText('منتقل شد');
 expect((await (await adminApi.get(`/api/children/${childId}/sessions`)).json()).records).toHaveLength(1);
 const context=await browser.newContext(),owner=await context.newPage();
 try{
  await owner.goto('/');await owner.locator('#login-form [name=identifier]').fill('legacy-browser-client');await owner.locator('#login-form [name=password]').fill('Imported-client-password-2026!');await owner.locator('#login-form button[type=submit]').click();await owner.locator('#password-form [name=currentPassword]').fill('Imported-client-password-2026!');await owner.locator('#password-form [name=password]').fill('Updated-import-client-password-2026!');await owner.locator('#password-form button[type=submit]').click();await expect(owner.locator('.hero')).toBeVisible();await expect(owner.locator('.profile-strip')).toContainText('انتقال مرورگری');expect(await owner.locator('body').textContent()).not.toContain('private-import-note');
  await click(owner,'open','[data-game=traffic]');const started=owner.waitForResponse(response=>response.url().endsWith(`/api/children/${childId}/sessions`)&&response.request().method()==='POST');await owner.locator('[data-action=main-game]').click();expect((await started).status()).toBe(201);await expect(owner.locator('.game-preparation')).toBeVisible();await expect(owner.locator('.level-pill')).toContainText('متوسط');
 }finally{await context.close();}
});

test('an expired session removes clinical data even when preparing the next login fails',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="details"]');await expect(page.locator('#profile-form [name=concerns]')).toHaveValue('clinical-secret-0');
 await page.context().clearCookies();await page.route('**/api/auth/session',route=>route.abort('failed'));
 const expired=page.waitForResponse(response=>response.url().includes('/api/bootstrap')&&response.status()===401);await page.locator('[data-action=account]').first().click();await expired;
 await expect(page.locator('#login-form')).toBeVisible();await expect(page.locator('#profile-form')).toHaveCount(0);await expect(page.locator('.admin-main')).toHaveCount(0);expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
 await page.unroute('**/api/auth/session');await page.locator('#login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.hero')).toBeVisible();
});

test('an acknowledged result remains saved when refreshing the account afterwards loses connection',async({page})=>{
 const {playSession}=await import('../helpers/play-session.mjs');await clock(page);await login(page);
 const {csrfToken}=await (await page.request.get('/api/auth/session')).json(),headers={'X-CSRF-Token':csrfToken};
 const baseline=await (await prepareFixtureSession(page.request,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId:'traffic',kind:'baseline'}})).json();expect((await page.request.post(`/api/children/${seed.children[0].id}/sessions/${baseline.id}/complete`,{headers,data:{result:playSession(baseline)}})).ok()).toBe(true);
 await click(page,'open','[data-game=traffic]');await click(page,'main-game');await page.route('**/api/bootstrap*',route=>route.abort('failed'));
 const completed=page.waitForResponse(response=>response.url().endsWith('/complete')&&response.status()===200);
 for(let i=0;i<150;i++){await advance(page,100);await page.keyboard.press('Space');await advance(page,(await trialMs(page))-100);}
 const saved=await (await completed).json();expect(saved.record.id).toBeTruthy();expect((await (await page.request.get(`/api/children/${seed.children[0].id}/sessions/${saved.record.id}`)).json()).record.id).toBe(saved.record.id);
 await expect(page.locator('.local-note')).toContainText('ذخیره شد');await expect(page.locator('[data-action=retry-save]')).toHaveCount(0);await expect(page.locator('.result-actions button').first()).toBeEnabled();
 await page.unroute('**/api/bootstrap*');await click(page,'dashboard');await expect(page.locator('.report-metrics')).toBeVisible();
});

test('repeated form submission while a report link is being created sends only one request',async({page})=>{
 await login(page);await click(page,'report-links');const path=`/api/children/${seed.children[0].id}/report-links`,before=(await (await page.request.get(path)).json()).links.length;
 let release,ready,posts=0;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);
 await page.route(`**${path}`,async route=>{if(route.request().method()!=='POST')return route.continue();posts++;const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await page.locator('#report-link-form button[type=submit]').click();await fetched;await page.locator('#report-link-form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  release();await expect(page.locator('#invitation-url')).toBeVisible();await page.waitForLoadState('networkidle');expect(posts).toBe(1);expect((await (await page.request.get(path)).json()).links).toHaveLength(before+1);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('only the newest import preview remains actionable, and invalid JSON clears the previous selection',async({page})=>{
 await login(page,'admin');await click(page,'account');const profile={id:'preview-older',firstName:'قدیمی',lastName:'پیش‌نمایش',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید'},older={version:1,profile,records:[]},latest={...older,profile:{...profile,id:'preview-latest',firstName:'تازه'}};
 const upload=data=>page.locator('#import-file').setInputFiles({name:'preview.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);await page.route('**/api/imports/preview',async route=>{if(route.request().postDataJSON().document.profile.id!=='preview-older')return route.continue();const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await upload(older);await fetched;await upload(latest);await expect(page.locator('.import-mapping')).toContainText('تازه');const late=page.waitForResponse(response=>response.url().endsWith('/api/imports/preview')&&response.request().postDataJSON().document.profile.id==='preview-older');release();await late;await page.waitForLoadState('networkidle');await expect(page.locator('.import-mapping')).toContainText('تازه');
  await page.locator('#import-file').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{invalid')});await expect(page.locator('#import-preview [role=alert]')).toBeVisible();await expect(page.locator('[data-action=commit-import]')).toHaveCount(0);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('an import preview cannot render an error into a screen opened after leaving the import page',async({page})=>{
 await login(page,'admin');await click(page,'account');let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);await page.route('**/api/imports/preview',async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  const document={version:1,profile:{id:'preview-left-page',firstName:'ترک',lastName:'صفحه',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید'},records:[]};await page.locator('#import-file').setInputFiles({name:'preview.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(document))});await fetched;await click(page,'admin');const late=page.waitForResponse(response=>response.url().endsWith('/api/imports/preview'));release();await late;await page.waitForLoadState('networkidle');await expect(page.locator('.admin-main')).toBeVisible();await expect(page.locator('#app-status')).toHaveCount(0);await expect(page.locator('#account-error')).toHaveCount(0);await expect(page.locator('.import-mapping')).toHaveCount(0);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('admin filters users, edits one unified identity, and revokes a registration link immediately',async({page,browser})=>{
 await login(page,'admin');await click(page,'admin-users');await page.locator('#user-filter-form [name=search]').fill(seed.users.otherUser.username);await page.locator('#user-filter-form [name=role]').selectOption('user');await page.locator('#user-filter-form [name=status]').selectOption('active');const filtered=page.waitForResponse(r=>r.url().includes('/api/users?')&&r.status()===200);await page.locator('#user-filter-form button[type=submit]').click();await filtered;await expect(page.locator('.members-table tbody tr')).toHaveCount(1);
 await click(page,'inspect-user',`[data-user="${seed.users.otherUser.id}"]`);await click(page,'user-tab','[data-tab=details]');await page.locator('#edit-user-form [name=firstName]').fill('علیِ تازه');await page.locator('#edit-user-form [name=lastName]').fill('یکپارچه');await page.locator('#edit-user-form button[type=submit]').click();await expect(page.getByRole('heading',{name:'بررسی علیِ تازه یکپارچه',exact:true})).toBeVisible();await expect(page.locator('#account-status')).toContainText('ذخیره شد');
 const own=await browser.newContext(),client=await own.newPage();try{await login(client,'otherUser');await expect(client.locator('.hero')).toContainText('علیِ تازه');expect(await client.locator('body').textContent()).not.toContain('clinical-secret');}finally{await own.close();}
 await click(page,'admin-invitations');await click(page,'new-registration');await page.locator('#registration-link-form [name=label]').fill('دعوت قابل لغو');await page.locator('#registration-link-form button[type=submit]').click();await expect(page.locator('#invitation-url')).toBeVisible();const url=await page.locator('#invitation-url').inputValue();await click(page,'close-modal');await click(page,'admin-invitations');const row=page.locator('.invitation-row').filter({hasText:'دعوت قابل لغو'});await row.locator('[data-action=revoke-registration]').click();await expect(page.locator('.invitation-row').filter({hasText:'دعوت قابل لغو'})).toContainText('لغوشده');
 for(const width of [360,768,1440]){await page.setViewportSize({width,height:1000});await noOverflow(page);await page.screenshot({path:`.local/verification/admin-invitations-${width}.png`,fullPage:true});}
 const guest=await browser.newContext(),visitor=await guest.newPage();try{await visitor.goto(url);await expect(visitor.getByRole('heading',{name:'ثبت‌نام در دسترس نیست'})).toBeVisible();}finally{await guest.close();}
});

test('registration acknowledged before a connection loss clears the previous account and resumes without another signup',async({page})=>{
 const issued=await adminApi.post('/api/registration-links',{headers:{'X-CSRF-Token':adminCsrf},data:{label:'ثبت‌نام با قطع ارتباط'}});expect(issued.status()).toBe(201);const invitation=await issued.json();
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);expect(await page.locator('body').textContent()).toContain('clinical-secret-0');await page.goto(invitation.url);await expect(page.locator('#registration-form')).toBeVisible();
 const form=page.locator('#registration-form');for(const [name,value] of Object.entries({username:'signup-after-ack-failure',firstName:'ثبت‌نام',lastName:'قطع ارتباط',school:'امید',password:'Signup-network-failure-2026!'}))await form.locator(`[name=${name}]`).fill(value);await form.locator('[data-birth-part=year]').selectOption('1394');await form.locator('[data-birth-part=month]').selectOption('10');await form.locator('[data-birth-part=day]').selectOption('11');await form.locator('[name=grade]').selectOption({label:'پایهٔ ۳'});
 await page.route('**/api/bootstrap*',route=>route.abort('failed'));const registered=page.waitForResponse(r=>r.url().endsWith('/api/public/registration/complete')&&r.status()===201);await form.locator('button[type=submit]').click();const saved=await (await registered).json();expect(saved.user.username).toBe('signup-after-ack-failure');
 await expect(page.locator('#registration-form')).toHaveCount(0);await expect(page.locator('[data-action=retry-connect]')).toBeVisible();expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
 const blockedReload=page.waitForEvent('requestfailed',request=>new URL(request.url()).pathname==='/api/bootstrap');
 await page.goto('/#app');await blockedReload;await expect(page.locator('[data-action=retry-connect]')).toBeVisible();
 expect(await page.locator('body').textContent()).not.toContain('سارا');await page.unroute('**/api/bootstrap*');await click(page,'retry-connect');await expect(page.locator('.hero')).toBeVisible();await expect(page.locator('.profile-strip')).toContainText('ثبت‌نام قطع ارتباط');expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
 const own=await (await page.request.get('/api/bootstrap')).json();expect(own.profiles).toHaveLength(1);expect(own.user.id).toBe(saved.user.id);
});

test('a recovery link opens in the same tab and malformed invitation links never return to the admin dashboard',async({page})=>{
 const headers={'X-CSRF-Token':adminCsrf},created=await adminApi.post('/api/users',{headers,data:{username:'recovery-same-tab-client',role:'user',method:'direct',password:'Recovery-initial-password-2026!',profile:{firstName:'پیوند',lastName:'بازیابی',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید'}}});expect(created.status()).toBe(201);const account=await created.json();
 const issued=await adminApi.post('/api/invitations',{headers,data:{userId:account.user.id,purpose:'reset'}});expect(issued.status()).toBe(201);const invitation=await issued.json();
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await page.goto(invitation.url);await expect(page.locator('#accept-form')).toBeVisible();await expect(page.locator('.admin-sidebar')).toHaveCount(0);await expect(page.locator('#accept-form [name=identifier]')).toHaveValue(account.user.username);
 await page.route('**/api/bootstrap*',route=>route.abort('failed'));await page.locator('#accept-form [name=password]').fill('Recovered-personal-password-2026!');const accepted=page.waitForResponse(r=>r.url().endsWith('/api/invitations/accept')&&r.status()===200);await page.locator('#accept-form button[type=submit]').click();await accepted;await expect(page.locator('#accept-form')).toHaveCount(0);await expect(page.locator('[data-action=retry-connect]')).toBeVisible();expect(await page.locator('body').textContent()).not.toContain('clinical-secret');await page.unroute('**/api/bootstrap*');await click(page,'retry-connect');await expect(page.locator('.profile-strip')).toContainText('پیوند بازیابی');
 await page.goto('/#invite/incomplete');await expect(page.getByRole('heading',{name:'دعوت در دسترس نیست',exact:true})).toBeVisible();await expect(page.locator('.admin-main')).toHaveCount(0);await page.reload();await expect(page.getByRole('heading',{name:'دعوت در دسترس نیست',exact:true})).toBeVisible();
});

test('a confirmed login can retry account loading without submitting credentials again',async({page})=>{
 await page.goto('/');await page.locator('#login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.route('**/api/bootstrap*',route=>route.abort('failed'));const signedIn=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.status()===200);await page.locator('#login-form button[type=submit]').click();await signedIn;await expect(page.locator('#login-form')).toHaveCount(0);await expect(page.locator('[data-action=retry-connect]')).toBeVisible();await page.unroute('**/api/bootstrap*');await click(page,'retry-connect');await expect(page.locator('.hero')).toBeVisible();await expect(page.locator('.profile-strip')).toContainText('سارا');
});

test('a confirmed mandatory password change stays complete when subsequent account loading fails',async({page})=>{
 const created=await adminApi.post('/api/users',{headers:{'X-CSRF-Token':adminCsrf},data:{username:'forced-password-after-ack',role:'user',method:'direct',password:'Forced-initial-password-2026!',profile:{firstName:'رمز',lastName:'شخصی',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید'}}});expect(created.status()).toBe(201);
 await page.goto('/');await page.locator('#login-form [name=identifier]').fill('forced-password-after-ack');await page.locator('#login-form [name=password]').fill('Forced-initial-password-2026!');await page.locator('#login-form button[type=submit]').click();await expect(page.locator('#password-form')).toBeVisible();await page.locator('#password-form [name=currentPassword]').fill('Forced-initial-password-2026!');await page.locator('#password-form [name=password]').fill('Forced-personal-password-2026!');await page.route('**/api/bootstrap*',route=>route.abort('failed'));const changed=page.waitForResponse(r=>r.url().endsWith('/api/auth/change-password')&&r.status()===200);await page.locator('#password-form button[type=submit]').click();await changed;await expect(page.locator('#password-form')).toHaveCount(0);await expect(page.locator('[data-action=retry-connect]')).toBeVisible();await page.unroute('**/api/bootstrap*');await click(page,'retry-connect');await expect(page.locator('.profile-strip')).toContainText('رمز شخصی');
});

test('a JSON import with malformed field types shows validation errors and can be corrected',async({page})=>{
 await login(page,'admin');await click(page,'account');const profile={id:'malformed-structure-browser',firstName:{toString:null},lastName:'آزمون',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'امید'},upload=document=>page.locator('#import-file').setInputFiles({name:'structure.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(document))});
 const checked=page.waitForResponse(r=>r.url().endsWith('/api/imports/preview'));await upload({version:1,profile,records:[]});const response=await checked;expect(response.status()).toBe(200);expect((await response.json()).id).toBe(null);await expect(page.locator('#import-preview [role=alert]')).toBeVisible();await expect(page.locator('[data-action=commit-import]')).toHaveCount(0);
 await upload({version:1,profile:{...profile,firstName:'بررسی'},records:[]});await expect(page.locator('.import-mapping')).toContainText('بررسی آزمون');await expect(page.locator('[data-action=commit-import]')).toBeVisible();
});

test('a delayed settings refresh cannot replace the client being reviewed or redirect the next save',async({page})=>{
 const headers={'X-CSRF-Token':adminCsrf};expect((await adminApi.patch(`/api/children/${seed.children[1].id}/difficulty`,{headers,data:{gameId:'traffic',mode:'fixed',level:'medium'}})).ok()).toBe(true);
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab=difficulty]');await page.locator('#policy-game').selectOption('traffic');await page.locator('#admin-difficulty-form [name=mode]').selectOption('fixed');await page.locator('#admin-difficulty-form [name=level]').selectOption('hard');
 let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve),matches=url=>url.pathname==='/api/bootstrap'&&url.searchParams.get('childId')===seed.children[0].id;
 await page.route(matches,async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await page.locator('#admin-difficulty-form button[type=submit]').click();await fetched;await click(page,'inspect-user',`[data-user="${seed.users.otherUser.id}"]`);await click(page,'user-tab','[data-tab=difficulty]');await page.locator('#policy-game').selectOption('traffic');await expect(page.locator('#admin-difficulty-form [name=level]')).toHaveValue('medium');
  const late=page.waitForResponse(r=>matches(new URL(r.url())));release();await late;await page.waitForLoadState('networkidle');await expect(page.locator('#admin-difficulty-form [name=level]')).toHaveValue('medium');
  await page.locator('#admin-difficulty-form [name=level]').selectOption('easy');const saved=page.waitForResponse(r=>r.url().endsWith('/difficulty')&&r.request().method()==='PATCH');await page.locator('#admin-difficulty-form button[type=submit]').click();expect((await saved).url()).toContain(`/children/${seed.children[1].id}/`);await expect(page.locator('#account-status')).toContainText('ذخیره شد');
  const first=await (await adminApi.get(`/api/children/${seed.children[0].id}/difficulty`)).json();expect(first.settings.find(s=>s.gameId==='traffic'&&s.variant==='standard').level).toBe('hard');
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

for(const source of ['overview','invitations'])test(`creating a registration link updates ${source} after closing its dialog`,async({page})=>{
 await login(page,'admin');if(source==='invitations')await click(page,'admin-invitations');const before=await (await adminApi.get('/api/admin/dashboard')).json(),label=`دعوت تازه ${source}`;
 await click(page,source==='overview'?'new-user':'new-registration');if(source==='overview')await click(page,'create-mode','[data-mode=link]');await page.locator('#registration-link-form [name=label]').fill(label);await page.locator('#registration-link-form button[type=submit]').click();await expect(page.locator('#invitation-url')).toBeVisible();await click(page,'close-modal');
 if(source==='overview')await expect(page.locator('.metric-card').filter({hasText:'دعوت باز'}).locator('b')).toHaveText(Number(before.totals.openInvitations+1).toLocaleString('fa-IR'));
 else {
  await expect(page.locator('.invitation-row').filter({hasText:label})).toBeVisible();let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);await page.route('**/api/registration-links',async route=>{if(route.request().method()!=='POST')return route.continue();const response=await route.fetch();ready();await gate;await route.fulfill({response});});
  try{await click(page,'new-registration');await page.locator('#registration-link-form [name=label]').fill('دعوت با پاسخ دیررس');await page.locator('#registration-link-form button[type=submit]').click();await fetched;await click(page,'close-modal');await expect(page.locator('.navigation-confirm')).toContainText('در حال ثبت اطلاعات');await page.locator('[data-guard=stay]').click();release();await expect(page.locator('#invitation-url')).toBeVisible();await click(page,'close-modal');await expect(page.locator('.invitation-row').filter({hasText:'دعوت با پاسخ دیررس'})).toBeVisible();await expect(page.locator('#modal')).not.toBeVisible();}finally{release();await page.unrouteAll({behavior:'wait'});}
 }
});

test('a delayed invitation revocation cannot pull the admin away from the user list',async({page})=>{
 const created=await adminApi.post('/api/registration-links',{headers:{'X-CSRF-Token':adminCsrf},data:{label:'لغو دیررس'}}),link=await created.json();expect(created.status()).toBe(201);await login(page,'admin');await click(page,'admin-invitations');
 let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);await page.route(`**/api/registration-links/${link.id}`,async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{await page.locator(`[data-action=revoke-registration][data-id="${link.id}"]`).click();await fetched;await click(page,'admin-users');const late=page.waitForResponse(r=>r.url().endsWith(`/api/registration-links/${link.id}`));release();await late;await page.waitForLoadState('networkidle');await expect(page).toHaveURL(/#admin\/users$/);await expect(page.locator('.members-table')).toBeVisible();}finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('the last administrator receives a visible error in the active tab when deactivation is blocked',async({page})=>{
 const headers={'X-CSRF-Token':adminCsrf},users=(await (await adminApi.get('/api/users')).json()).users,others=users.filter(u=>u.role==='admin'&&u.active&&u.id!==seed.users.admin.id);
 try{
  for(const user of others)expect((await adminApi.patch(`/api/users/${user.id}`,{headers,data:{active:false,expectedRevision:(await(await adminApi.get(`/api/users/${user.id}`)).json()).user.revision}})).ok()).toBe(true);
  await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.admin.id}"]`);const blocked=page.waitForResponse(r=>r.url().endsWith(`/api/users/${seed.users.admin.id}`)&&r.request().method()==='PATCH'&&r.status()===409);await page.locator(`[data-action=toggle-user][data-user="${seed.users.admin.id}"]`).click();await blocked;await expect(page.locator('#account-status')).toBeVisible();await expect(page.locator('#account-status')).toContainText('تنها مدیر فعال');await expect(page.locator('.admin-sidebar')).toBeVisible();expect((await (await adminApi.get(`/api/users/${seed.users.admin.id}`)).json()).user.active).toBe(true);
 }finally{for(const user of others)expect((await adminApi.patch(`/api/users/${user.id}`,{headers,data:{active:true,expectedRevision:(await(await adminApi.get(`/api/users/${user.id}`)).json()).user.revision}})).ok()).toBe(true);}
});

test('unknown game hashes return to the client home, including inherited object property names',async({page})=>{
 await login(page);
 for(const hash of ['constructor','__proto__','toString','hasOwnProperty','unknown-game']){
  await page.goto('about:blank');
  await page.goto('/#'+hash);
  await expect(page.locator('.hero')).toBeVisible();
  await expect(page).toHaveURL(/#app$/);
  await expect(page.getByRole('heading',{name:'ارتباط با مرکز برقرار نشد'})).toHaveCount(0);
 }
});

test('the admin sidebar brand performs one dashboard navigation',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await page.waitForLoadState('networkidle');
 let requests=0;page.on('request',request=>{if(request.url().includes('/api/admin/dashboard?'))requests++;});
 await page.locator('.admin-sidebar .brand').click();
 await expect(page.locator('.admin-stats')).toBeVisible();await page.waitForLoadState('networkidle');
 expect(requests).toBe(1);
});

test('an HTML unauthorized response clears the private admin screen and allows signing in again',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="details"]');
 await expect(page.locator('#edit-user-form [name=concerns]')).toHaveValue('clinical-secret-0');
 await page.route('**/api/bootstrap*',route=>route.fulfill({status:401,contentType:'text/html',body:'<h1>Unauthorized</h1>'}));
 await page.locator('[data-action=account]').first().click();
 await expect(page.locator('#login-form')).toBeVisible();await expect(page.locator('.admin-sidebar')).toHaveCount(0);await expect(page.locator('#edit-user-form')).toHaveCount(0);
 expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
 await page.unroute('**/api/bootstrap*');
 await page.locator('#login-form [name=identifier]').fill(seed.users.user.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();
 await expect(page.locator('.hero')).toBeVisible();
});

test('an HTML gateway error during login shows a readable error and permits retrying',async({page})=>{
 await page.goto('/');await page.locator('#login-form [name=identifier]').fill(seed.users.admin.username);await page.locator('#login-form [name=password]').fill(seed.password);
 await page.route('**/api/auth/login',route=>route.fulfill({status:502,contentType:'text/html',body:'<h1>Bad Gateway</h1>'}));
 await page.locator('#login-form button[type=submit]').click();await expect(page.locator('#account-error')).toContainText('اطلاعات درست دریافت نشد');
 await expect(page.locator('#login-form button[type=submit]')).toBeEnabled();
 await page.locator('.auth-card').screenshot({path:'.local/verification/gateway-error-recovery.png'});
 await page.unroute('**/api/auth/login');await page.locator('#login-form button[type=submit]').click();await expect(page.locator('.admin-stats')).toBeVisible();
});

test('a delayed JSON export does not download after reviewing a different client',async({page})=>{
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="sessions"]');
 let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve),downloads=[];
 page.on('download',download=>downloads.push(download));
 await page.route(`**/api/children/${seed.children[0].id}/export`,async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await page.locator('[data-action=export-profile]').click();await fetched;
  await click(page,'inspect-user',`[data-user="${seed.users.otherUser.id}"]`);await expect(page.locator('.user-heading [data-action=reset-link]')).toHaveAttribute('data-user',seed.users.otherUser.id);
  const completed=page.waitForResponse(response=>response.url().endsWith(`/api/children/${seed.children[0].id}/export`));release();await completed;await page.waitForLoadState('networkidle');
  expect(downloads).toHaveLength(0);await expect(page.locator('.user-heading [data-action=reset-link]')).toHaveAttribute('data-user',seed.users.otherUser.id);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

async function openExportableReport(page){
 const {playSession}=await import('../helpers/play-session.mjs'),headers={'X-CSRF-Token':adminCsrf};
 const run=await (await prepareFixtureSession(adminApi,`/api/children/${seed.children[0].id}/sessions`,{headers,data:{clientExperienceVersion:4,gameId:'traffic',kind:'baseline'}})).json();
 expect((await adminApi.post(`/api/children/${seed.children[0].id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);
 await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="sessions"]');await page.locator('[data-report-filter=kind]').selectOption('baseline');
}

for(const format of ['json','html'])test(`an expired CSV export session clears the private screen with a ${format} response`,async({page})=>{
 await openExportableReport(page);
 await page.route('**/api/children/*/sessions/*/export',route=>route.fulfill({status:401,contentType:format==='json'?'application/json':'text/html',body:format==='json'?JSON.stringify({error:'ابتدا وارد حساب شوید.',code:'AUTH_REQUIRED'}):'<h1>Unauthorized</h1>'}));
 await page.locator('[data-action=export-trials]').click();await expect(page.locator('#login-form')).toBeVisible();await expect(page.locator('.admin-sidebar')).toHaveCount(0);await expect(page.locator('.report-sheet')).toHaveCount(0);
 expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
});

test('an HTML response cannot be downloaded as a successful CSV export',async({page})=>{
 await openExportableReport(page);const downloads=[];page.on('download',download=>downloads.push(download));
 await page.route('**/api/children/*/sessions/*/export',route=>route.fulfill({status:200,contentType:'text/html',body:'<h1>Login required</h1>'}));
 await page.locator('[data-action=export-trials]').click();await expect(page.locator('#account-status')).toContainText('فایل CSV درست دریافت نشد');await page.waitForLoadState('networkidle');
 expect(downloads).toHaveLength(0);await expect(page.locator('.admin-sidebar')).toBeVisible();
});

test('report exports wait for a delayed filter refresh before accepting another export',async({page})=>{
 await openExportableReport(page);await page.waitForLoadState('networkidle');
 let release,ready;const gate=new Promise(resolve=>release=resolve),fetched=new Promise(resolve=>ready=resolve);
 await page.route('**/api/children/*/reports?**',async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{
  await page.locator('[data-report-filter=level]').selectOption('easy');await fetched;await expect(page.locator('[data-action=export-trials]')).toBeDisabled();
  release();await expect(page.locator('[data-action=export-trials]')).toBeEnabled();
  await page.route('**/api/children/*/sessions/*/export',route=>route.fulfill({status:200,contentType:'text/html',body:'<h1>Unexpected HTML</h1>'}));
  await page.locator('[data-action=export-trials]').click();await expect(page.locator('#account-status')).toContainText('فایل CSV درست دریافت نشد');
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('a failed report filter refresh re-enables exports and shows the loading error',async({page})=>{
 await openExportableReport(page);await page.waitForLoadState('networkidle');
 await page.route('**/api/children/*/reports?**',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'بارگذاری گزارش انجام نشد؛ دوباره تلاش کنید.',code:'REPORT_UNAVAILABLE'})}));
 await page.locator('[data-report-filter=level]').selectOption('easy');await expect(page.locator('#account-status')).toContainText('بارگذاری گزارش انجام نشد');await expect(page.locator('[data-action=export-trials]')).toBeEnabled();
});

test('a delayed CSV network failure cannot display an error in another client report',async({page})=>{
 await openExportableReport(page);let release,ready;const gate=new Promise(resolve=>release=resolve),requested=new Promise(resolve=>ready=resolve);
 await page.route('**/api/children/*/sessions/*/export',async route=>{ready();await gate;await route.abort('failed');});
 try{
  await page.locator('[data-action=export-trials]').click();await requested;await click(page,'inspect-user',`[data-user="${seed.users.otherUser.id}"]`);
  await expect(page.locator('.user-heading [data-action=reset-link]')).toHaveAttribute('data-user',seed.users.otherUser.id);
  const failed=page.waitForEvent('requestfailed',{predicate:request=>request.url().includes('/sessions/')&&request.url().endsWith('/export')});release();await failed;await page.waitForLoadState('networkidle');
  await expect(page.locator('#account-status')).toBeHidden();await expect(page.locator('.user-heading [data-action=reset-link]')).toHaveAttribute('data-user',seed.users.otherUser.id);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

for(const action of ['users','csv'])test(`switching accounts in another tab clears stale admin data when the ${action} action is forbidden`,async({page})=>{
 if(action==='csv')await openExportableReport(page);
 else{await login(page,'admin');await click(page,'inspect-user',`[data-user="${seed.users.user.id}"]`);await click(page,'user-tab','[data-tab="details"]');}
 const second=await page.context().newPage();
 try{
  await second.goto('/');await expect(second.locator('.admin-stats')).toBeVisible();await second.locator('[data-action=logout]').first().click();await expect(second.locator('#login-form')).toBeVisible();
  await second.locator('#login-form [name=identifier]').fill(seed.users.user.username);await second.locator('#login-form [name=password]').fill(seed.password);await second.locator('#login-form button[type=submit]').click();await expect(second.locator('.hero')).toBeVisible();
  await page.bringToFront();
  if(action==='csv')await page.locator('[data-action=export-trials]').click();else await page.locator('.admin-sidebar [data-action=admin-users]').click();
  await expect(page.locator('#login-form')).toBeVisible();await expect(page.locator('.admin-sidebar')).toHaveCount(0);await expect(page.locator('#edit-user-form')).toHaveCount(0);expect(await page.locator('body').textContent()).not.toContain('clinical-secret');
  await expect(page.locator('#account-error')).toContainText('حساب این مرورگر تغییر کرده است');
  if(action==='csv')await page.locator('#login-form').screenshot({path:'.local/verification/account-switch-export-recovery.png'});
 }finally{await second.close();}
});

test('a forbidden admin action keeps the current account signed in when its identity has not changed',async({page})=>{
 await login(page,'admin');
 await page.route('**/api/users?**',route=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:'دسترسی به این عملیات مجاز نیست.',code:'FORBIDDEN'})}));
 await page.locator('.admin-sidebar [data-action=admin-users]').click();
 await expect(page.locator('#app-status')).toContainText('دسترسی به این عملیات مجاز نیست.');
 await expect(page.locator('.admin-sidebar')).toBeVisible();await expect(page.locator('#login-form')).toHaveCount(0);
});
