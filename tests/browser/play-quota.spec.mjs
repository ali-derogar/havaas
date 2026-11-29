import {expect,test} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {trialMs,waitForPlay} from '../helpers/browser-timing.mjs';

const action=(page,name)=>page.locator(`[data-action="${name}"]:visible`).first();
const advance=(page,ms)=>page.evaluate(ms=>window.advanceQuotaGame(ms),ms);
const quota=async page=>(await(await page.request.get('/api/play-quota')).json()).quota;

test('active play pauses offline and finishes after the admin closes the allowance to new games',async({page,context,browser})=>{
 const seed=JSON.parse(await readFile('.local/e2e-credentials.json','utf8'));
 const adminContext=await browser.newContext({baseURL:'http://127.0.0.1:4181'});
 try{
  const admin=await adminContext.newPage();
  const initial=await(await admin.request.get('/api/auth/session')).json();
  const login=await(await admin.request.post('/api/auth/login',{headers:{'X-CSRF-Token':initial.csrfToken},
   data:{identifier:seed.users.admin.username,password:seed.password}})).json();
  const invitation=await(await admin.request.post('/api/registration-links',{headers:{'X-CSRF-Token':login.csrfToken},
   data:{label:'Play time allowance test'}})).json();
  const guest=await(await page.request.get('/api/auth/session')).json();
  const created=await page.request.post('/api/public/registration/complete',{headers:{'X-CSRF-Token':guest.csrfToken},
   data:{token:invitation.url.split('/').at(-1),username:`quota-${randomUUID().slice(0,12)}`,password:seed.password,
    profile:{firstName:'زمان',lastName:'بازی',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'آزمون'}}});
  expect(created.status()).toBe(201);
  const {user}=await created.json();
  await admin.goto(`/?lang=en#admin/user/${user.id}`);
  const form=admin.locator('#play-quota-form'),limit=form.locator('[name=limitMinutes]');
  await expect(admin.getByRole('heading',{name:'Play time allowance'})).toBeVisible();
  await expect(limit).toHaveValue('20');

  await page.addInitScript(()=>{
   let now=0,id=0;const pending=new Map();
   performance.now=()=>now;
   requestAnimationFrame=fn=>{pending.set(++id,fn);return id;};
   cancelAnimationFrame=id=>pending.delete(id);
   window.advanceQuotaGame=ms=>{now+=ms;const frames=[...pending.values()];pending.clear();for(const fn of frames)fn(now);};
  });
  await page.goto('/?lang=fa');
  await page.locator('[data-action="open"][data-game="traffic"]').first().click();
  await action(page,'practice').click();
  await expect(page.locator('.game-preparation')).toBeVisible();
  expect((await quota(page)).windowEndsAt).toBeNull();
  await action(page,'begin-game').click();
  await advance(page,2000);
  expect((await quota(page)).usedMs).toBe(0);
  let grantReceived,releaseGrant;
  const serverGranted=new Promise(resolve=>{grantReceived=resolve;}),holdGrant=new Promise(resolve=>{releaseGrant=resolve;});
  await page.route('**/api/play-quota/runs/*',async route=>{
   const response=await route.fetch();
   grantReceived(response.status());
   await holdGrant;
   await route.fulfill({response});
  },{times:1});
  await advance(page,1000);
  try{
   expect(await serverGranted).toBe(200);
   expect((await quota(page)).windowEndsAt).toBeNull();
  }finally{releaseGrant();}
  await waitForPlay(page);
  const note=page.locator('#play-quota-note');
  await expect(note).toContainText('زمان باقی‌ماندهٔ سهمیه');
  await expect.poll(async()=>(await quota(page)).windowEndsAt).toBeTruthy();

  const pauseSent=page.waitForResponse(response=>response.url().includes('/play-quota/runs/')&&
   response.request().postDataJSON()?.active===false);
  await action(page,'pause').click();
  expect((await pauseSent).ok()).toBe(true);
  const paused=(await quota(page)).usedMs;
  await advance(page,2000);
  expect((await quota(page)).usedMs).toBe(paused);
  let blockActive=true;
  const gate=async route=>{if(blockActive&&route.request().postDataJSON()?.active===true)return route.abort('failed');return route.continue();};
  await page.route('**/api/play-quota/runs/*',gate);
  const frozenPosition=await page.locator('#position').textContent();
  await action(page,'resume').click();await expect(page.locator('#modal')).toBeVisible();await advance(page,2000);
  await expect(page.locator('#position')).toHaveText(frozenPosition);expect((await quota(page)).usedMs).toBe(paused);
  blockActive=false;
  await action(page,'resume').click();
  await expect(page.locator('#modal')).toBeHidden();
  await page.unroute('**/api/play-quota/runs/*',gate);
  await context.setOffline(true);
  await expect(page.locator('#play-quota-pause')).toContainText('اتصال به سرور',{timeout:16000});
  const position=await page.locator('#position').textContent();
  await advance(page,10000);
  await expect(page.locator('#position')).toHaveText(position);
  await context.setOffline(false);
  await action(page,'resume').click();
  await expect(page.locator('#modal')).toBeHidden();

  await page.route('**/api/children/*/game-timings*',route=>route.abort('failed'),{times:1});
  await page.evaluate(()=>{location.hash='#search';});
  await expect(page.locator('#play-quota-pause')).toContainText('اتصال به مرکز برقرار نشد');
  await action(page,'resume').click();
  await expect(page.locator('#modal')).toBeHidden();
  await waitForPlay(page);

  let releaseSave,saveReceived;
  const holdSave=new Promise(resolve=>{releaseSave=resolve;}),serverSaved=new Promise(resolve=>{saveReceived=resolve;});
  await admin.route('**/api/users/*/play-quota',async route=>{
   const response=await route.fetch();
   saveReceived(response.status());
   await holdSave;
   await route.fulfill({response});
  },{times:1});
  await limit.fill('0');
  await form.getByRole('button',{name:'Save limit'}).click();
  try{
   await expect.poll(()=>form.getAttribute('aria-busy')).toBe('true');
   expect(await serverSaved).toBe(200);
   await admin.locator('#tab-details').click();
  }finally{releaseSave();}
  await expect(form).not.toHaveAttribute('aria-busy','true');
  await admin.locator('#tab-overview').click();
  await expect(admin.locator('[data-play-quota-message]')).toHaveText('The play time limit was saved.');
  await action(page,'pause').click();
  await action(page,'restart').click();
  await expect(page.locator('#play-quota-pause')).toContainText('سهمیهٔ بازی تمام شده است.');
  await action(page,'resume').click();
  await expect(page.locator('#modal')).toBeHidden();
  for(let i=0;i<5;i++){
   await advance(page,await trialMs(page));
   await expect(page.locator('.practice-review')).toBeVisible();
   await action(page,'continue-review').click();
  }
  await expect(page.locator('.local-note')).toContainText('نتیجه ذخیره شد');
  await expect(page.locator('.result-card .eyebrow')).toContainText('چراغ راهنمایی');
  await action(page,'repeat-practice').click();
  await expect(page.locator('#app-status')).toContainText('سهمیهٔ بازی تمام شده است.');
  expect((await quota(page)).usedMs).toBeGreaterThan(0);
  await limit.fill('20');
  await form.getByRole('button',{name:'Save limit'}).click();
  await expect(admin.locator('[data-play-quota-summary]')).toContainText('20');
  await action(admin,'reset-play-quota').click();
  await expect(admin.locator('[data-play-quota-message]')).toHaveText('Play time usage was reset.');
  expect(await quota(page)).toMatchObject({usedMs:0,remainingMs:1200000,windowEndsAt:null});
  await action(page,'repeat-practice').click();
  await expect(page.locator('.game-preparation')).toBeVisible();
 }finally{
  await context.setOffline(false);
  await adminContext.close();
 }
});
