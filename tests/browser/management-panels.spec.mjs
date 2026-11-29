import {test,expect,request} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {playSession,prepareFixtureSession} from '../helpers/play-session.mjs';
let seed,admin,csrf,account,guest,child;
test.beforeAll(async()=>{seed=JSON.parse(await readFile('.local/e2e-credentials.json','utf8'));});
test.beforeEach(async()=>{
 admin=await request.newContext({baseURL:'http://127.0.0.1:4181'});let auth=await(await admin.get('/api/auth/session')).json();auth=await(await admin.post('/api/auth/login',{headers:{'X-CSRF-Token':auth.csrfToken},data:{identifier:seed.users.admin.username,password:seed.password}})).json();csrf=auth.csrfToken;
 const link=await(await admin.post('/api/registration-links',{headers:{'X-CSRF-Token':csrf},data:{label:'آزمون پنل مدیریت'}})).json();guest=await request.newContext({baseURL:'http://127.0.0.1:4181'});const anon=await(await guest.get('/api/auth/session')).json();
 const created=await guest.post('/api/public/registration/complete',{headers:{'X-CSRF-Token':anon.csrfToken},data:{token:link.url.split('/').at(-1),username:'panels-'+randomUUID().slice(0,12),password:seed.password,profile:{firstName:'آزمون',lastName:'پنل',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'مدرسهٔ آزمایشی'}}});expect(created.status()).toBe(201);account=(await created.json()).user;child=(await(await guest.get('/api/bootstrap')).json()).profiles[0];
});
test.afterEach(async()=>{await admin.dispose();await guest.dispose();});
async function login(page,key='admin'){
 await page.goto('/');await page.locator('#login-form [name=identifier]').fill(key==='admin'?seed.users.admin.username:account.username);await page.locator('#login-form [name=password]').fill(seed.password);await page.locator('#login-form button[type=submit]').click();await expect(page.locator(key==='admin'?'.admin-stats':'.hero')).toBeVisible();
}
async function inspect(page){await login(page);await page.goto('/#admin/user/'+account.id);await expect(page.locator('.user-tabs')).toBeVisible();}
const tab=(page,key)=>page.locator(`[data-action=user-tab][data-tab="${key}"]`);
async function current(){return (await(await admin.get('/api/users/'+account.id)).json());}

test('panels: a stale form keeps its draft, shows conflict, and reloads only after discard confirmation',async({page})=>{
 await inspect(page);await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('پیش‌نویس مدرسه');
 const original=await current();expect((await admin.patch('/api/users/'+account.id,{headers:{'X-CSRF-Token':csrf},data:{expectedRevision:original.user.revision,expectedProfileRevision:original.profile.revision,profile:{...original.profile,concerns:'یادداشت جدید محرمانه'}}})).ok()).toBe(true);
 const conflict=page.waitForResponse(r=>r.url().endsWith('/api/users/'+account.id)&&r.request().method()==='PATCH'&&r.status()===409);await page.locator('#edit-user-form button[type=submit]').click();await conflict;
 await expect(page.locator('#profile-error')).toContainText('جای دیگری');await expect(page.locator('#edit-user-form [name=school]')).toHaveValue('پیش‌نویس مدرسه');expect((await current()).profile.concerns).toBe('یادداشت جدید محرمانه');
 await page.locator('[data-action=reload-conflict]').click();await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=discard]').click();await expect(page.locator('#edit-user-form [name=concerns]')).toHaveValue('یادداشت جدید محرمانه');
 await page.locator('#edit-user-form [name=school]').fill('مدرسهٔ نهایی');const saved=page.waitForResponse(r=>r.url().endsWith('/api/users/'+account.id)&&r.request().method()==='PATCH'&&r.status()===200);await page.locator('#edit-user-form button[type=submit]').click();await saved;await expect(page.locator('#account-status')).toContainText('ذخیره شد');expect((await current()).profile.concerns).toBe('یادداشت جدید محرمانه');expect((await guest.get('/api/bootstrap')).status()).toBe(200);
});

test('panels: quota conflict reload preserves the draft and refreshes the server revision',async({page})=>{
 await inspect(page);await tab(page,'overview').click();
 const form=page.locator('#play-quota-form'),limit=form.locator('[name=limitMinutes]');
 await limit.fill('45');
 const original=await current();
 expect((await admin.patch(`/api/users/${account.id}/play-quota`,{headers:{'X-CSRF-Token':csrf},data:{limitMinutes:30,expectedRevision:original.playQuota.revision}})).ok()).toBe(true);
 const conflict=page.waitForResponse(r=>r.url().endsWith(`/api/users/${account.id}/play-quota`)&&r.request().method()==='PATCH'&&r.status()===409);
 await form.locator('button[type=submit]').click();await conflict;
 await expect(page.locator('[data-play-quota-message]')).toContainText('جای دیگری');
 await expect(limit).toHaveValue('45');await expect(page.locator('[data-action=reload-play-quota]')).toBeVisible();
 const refreshed=page.waitForResponse(r=>r.url().endsWith(`/api/users/${account.id}`)&&r.request().method()==='GET'&&r.status()===200);
 await page.locator('[data-action=reload-play-quota]').click();await refreshed;
 await expect(limit).toHaveValue('45');await expect(page.locator('[data-play-quota-summary] dd').first()).toHaveText('۳۰ دقیقه');
 await expect(form).toHaveAttribute('data-revision',String(original.playQuota.revision+1));
 await expect(page.locator('[data-action=reload-play-quota]')).toBeHidden();await expect(page.locator('[data-play-quota-message]')).toBeHidden();
 const saved=page.waitForResponse(r=>r.url().endsWith(`/api/users/${account.id}/play-quota`)&&r.request().method()==='PATCH'&&r.status()===200);
 await form.locator('button[type=submit]').click();await saved;
 expect((await current()).playQuota.limitMinutes).toBe(45);
});

test('panels: dirty forms survive tabs, RTL keys are manual, and save-and-continue finishes before navigation',async({page})=>{
 await inspect(page);await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('ذخیره با ادامه');await tab(page,'details').focus();await page.keyboard.press('ArrowLeft');await expect(tab(page,'sessions')).toBeFocused();await expect(tab(page,'details')).toHaveAttribute('aria-selected','true');await page.keyboard.press('Enter');await expect(page.locator('#user-sessions')).toBeVisible();await tab(page,'details').click();await expect(page.locator('#edit-user-form [name=school]')).toHaveValue('ذخیره با ادامه');
 await page.locator('.admin-sidebar [data-action=admin-users]').click();await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=stay]').click();await expect(page.locator('#edit-user-form [name=school]')).toHaveValue('ذخیره با ادامه');
 await page.locator('.admin-sidebar [data-action=admin-users]').click();await page.locator('[data-guard=save]').click();await expect(page.locator('.members-table')).toBeVisible();expect((await current()).profile.school).toBe('ذخیره با ادامه');
});

test('panels: a dirty creation modal is protected when Escape is pressed',async({page})=>{
 await login(page);await page.locator('[data-action=new-user]').first().click();await page.locator('#create-user-form [name=username]').fill('unsaved-'+Date.now());await page.keyboard.press('Escape');await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=stay]').click();await expect(page.locator('#modal')).toBeVisible();await expect(page.locator('#create-user-form [name=username]')).not.toHaveValue('');
 await page.keyboard.press('Escape');await page.locator('[data-guard=discard]').click();await expect(page.locator('#modal')).not.toBeVisible();
});

test('panels: cancelling Back preserves the entry and a later discard keeps Forward usable',async({page})=>{
 await login(page);await page.locator('.admin-sidebar [data-action=admin-users]').click();await page.locator(`[data-action=inspect-user][data-user="${account.id}"]`).click();await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('پیش‌نویس بازگشت');
 const currentURL=page.url();await page.goBack();await expect(page.locator('.navigation-confirm')).toBeVisible();await expect(page).toHaveURL(currentURL);await page.locator('[data-guard=stay]').click();await expect(page.locator('#edit-user-form [name=school]')).toHaveValue('پیش‌نویس بازگشت');
 await page.goBack();await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=discard]').click();await expect(page).toHaveURL(/#admin\/users$/);await expect(page.locator('.members-table')).toBeVisible();await page.goForward();await expect(page).toHaveURL(currentURL);await expect(page.locator('.user-tabs')).toBeVisible();
});

test('panels: an acknowledged admin invitation stays visible when refreshing users fails',async({page})=>{
 await login(page);await page.locator('.admin-sidebar [data-action=admin-users]').click();await expect(page.locator('.members-table')).toBeVisible();await page.locator('[data-action=new-user]').click();await page.locator('#new-user-role').selectOption('admin');await page.locator('#new-user-method').selectOption('invite');await page.locator('#create-user-form [name=username]').fill('invitation-'+randomUUID().slice(0,10));await page.locator('#create-user-form [name=name]').fill('مدیر دعوت‌شده');
 let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/api/users'))posts++;});await page.route('**/api/users?*',route=>route.abort('failed'));await page.locator('#create-user-form button[type=submit]').click();await expect(page.locator('#invitation-url')).toHaveValue(/#invite\//);await page.locator('#modal [data-action=close-modal]').click();await expect(page.locator('[data-action=refresh-panel]')).toBeVisible();await page.unroute('**/api/users?*');await page.locator('[data-action=refresh-panel]').click();await expect(page.locator('.members-table')).toBeVisible();expect(posts).toBe(1);
});

test('panels: a saved parent link survives a failed list refresh without creating another link',async({page})=>{
 await login(page,'user');await page.goto('/#report-links');await expect(page.locator('#report-link-form')).toBeVisible();let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/report-links'))posts++;});
 await page.route('**/api/children/*/report-links',route=>route.request().method()==='GET'?route.abort('failed'):route.continue());await page.locator('#report-link-form button[type=submit]').click();await expect(page.locator('#invitation-url')).toHaveValue(/#report\//);await expect(page.locator('[data-action=refresh-panel]')).toBeVisible();await page.unroute('**/api/children/*/report-links');await page.locator('[data-action=refresh-panel]').click();expect(posts).toBe(1);expect((await(await guest.get(`/api/children/${child.id}/report-links`)).json()).links.filter(l=>!l.revokedAt)).toHaveLength(1);
 await page.setViewportSize({width:360,height:780});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'.local/verification/panels-link-after-refresh-failure.png',fullPage:true});
});

test('panels: a saved edit is acknowledged before refresh failure and retry only reads the server',async({page})=>{
 await inspect(page);await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('ذخیره پیش از رفرش');
 let patches=0;page.on('request',r=>{if(r.method()==='PATCH'&&r.url().endsWith('/api/users/'+account.id))patches++;});await page.route('**/api/bootstrap?*',r=>r.abort('failed'));await page.locator('#edit-user-form button[type=submit]').click();await expect(page.locator('[data-action=refresh-panel]')).toBeVisible();await expect(page.locator('#edit-user-form')).toHaveAttribute('data-acknowledged','true');expect((await current()).profile.school).toBe('ذخیره پیش از رفرش');
 await page.locator('#edit-user-form button[type=submit]').click();expect(patches).toBe(1);await page.unroute('**/api/bootstrap?*');await page.locator('[data-action=refresh-panel]').click();await expect(page.locator('#edit-user-form [name=school]')).toHaveValue('ذخیره پیش از رفرش');await page.locator('.admin-sidebar [data-action=admin-users]').click();await expect(page.locator('.members-table')).toBeVisible();await expect(page.locator('.navigation-confirm')).toHaveCount(0);expect(patches).toBe(1);
});

test('panels: session history and raw outcomes load on demand, with independent selection and public pagination',async({page,browser})=>{
 const auth=await(await guest.get('/api/auth/session')).json(),headers={'X-CSRF-Token':auth.csrfToken};
 const quota=(await(await admin.get('/api/users/'+account.id)).json()).playQuota;
 expect((await admin.patch('/api/users/'+account.id+'/play-quota',{headers:{'X-CSRF-Token':csrf},data:{limitMinutes:1440,expectedRevision:quota.revision}})).ok()).toBe(true);
 for(let i=0;i<26;i++){const run=await(await prepareFixtureSession(guest,`/api/children/${child.id}/sessions`,{headers,data:{gameId:'traffic',kind:i?'training':'baseline',clientExperienceVersion:2}})).json();expect((await guest.post(`/api/children/${child.id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);}
 let reports=0,details=0;page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.endsWith('/reports'))reports++;if(/\/sessions\/[^/]+$/.test(path)&&r.method()==='GET')details++;});
 await inspect(page);expect(reports).toBe(0);await expect(page.locator('.session-history')).toHaveCount(0);await tab(page,'sessions').click();await expect(page.locator('.session-history tbody tr')).toHaveCount(20);expect(details).toBe(0);
 await page.locator('[data-action=report-page][data-page="2"]').click();await expect(page.locator('.session-history tbody tr')).toHaveCount(5);await page.locator('.session-history [data-action=select-record]').last().click();await page.locator('.outcome-details>summary').click();await expect(page.locator('.outcome-details tbody tr')).toHaveCount(150);expect(details).toBe(1);
 await page.evaluate(()=>{window.print=()=>{const overlay=document.querySelector('#report-print-overlay');window.printCapture={rows:overlay.querySelectorAll('.session-history tbody tr').length,clientFilterVisible:getComputedStyle(overlay.querySelector('#report-client-filter')).display!=='none',paginationVisible:[...overlay.querySelectorAll('.pagination')].some(el=>getComputedStyle(el).display!=='none')};};});await page.emulateMedia({media:'print'});await page.locator('[data-action=print-report]').evaluate(button=>button.click());await expect.poll(()=>page.evaluate(()=>window.printCapture?.rows)).toBe(25);expect(await page.evaluate(()=>window.printCapture.clientFilterVisible)).toBe(false);expect(await page.evaluate(()=>window.printCapture.paginationVisible)).toBe(false);await expect(page.locator('#report-print-overlay')).toHaveCount(0);await page.emulateMedia({media:'screen'});await expect(page.locator('.session-history tbody tr')).toHaveCount(5);
 const link=await(await guest.post(`/api/children/${child.id}/report-links`,{headers,data:{label:'گزارش صفحه‌بندی‌شده'}})).json();const family=await browser.newContext(),parent=await family.newPage();try{await parent.goto(link.url);await expect(parent.locator('.session-history tbody tr')).toHaveCount(20);await parent.locator('[data-action=report-page][data-page="2"]').click();await expect(parent.locator('.session-history tbody tr')).toHaveCount(6);await expect(parent.locator('.outcome-details')).toHaveCount(0);await parent.evaluate(()=>{window.print=()=>{const overlay=document.querySelector('#report-print-overlay');window.printCapture={rows:overlay.querySelectorAll('.session-history tbody tr').length,raw:overlay.querySelectorAll('.outcome-details').length,paginationVisible:[...overlay.querySelectorAll('.pagination')].some(el=>getComputedStyle(el).display!=='none')};};});await parent.emulateMedia({media:'print'});await parent.locator('[data-action=print-report]').evaluate(button=>button.click());await expect.poll(()=>parent.evaluate(()=>window.printCapture?.rows)).toBe(26);expect(await parent.evaluate(()=>window.printCapture.raw)).toBe(0);expect(await parent.evaluate(()=>window.printCapture.paginationVisible)).toBe(false);await expect(parent.locator('#report-print-overlay')).toHaveCount(0);}finally{await family.close();}
});

test('panels: audit date filters use Jalali dates with leap-day validation and optional clearing',async({page})=>{
 await login(page);
 await page.locator('.admin-sidebar [data-action=admin-audit]').click();
 const form=page.locator('#audit-filter-form');
 const dateField=name=>form.locator('[data-audit-date]').filter({has:page.locator(`[name=${name}]`)});
 const selectDate=async(name,year,month,day)=>{
  const field=dateField(name);
  await field.locator('[data-audit-date-part=year]').selectOption(String(year));
  await field.locator('[data-audit-date-part=month]').selectOption(String(month));
  await field.locator('[data-audit-date-part=day]').selectOption(String(day));
 };
 await expect(form.locator('input[type=date]')).toHaveCount(0);
 await selectDate('from',1403,12,30);
 await selectDate('to',1404,1,1);
 const filtered=page.waitForResponse(response=>{
  const url=new URL(response.url());
  return url.pathname==='/api/admin/audit-events'&&url.searchParams.get('from')==='2025-03-20'&&url.searchParams.get('to')==='2025-03-21';
 });
 await form.locator('button[type=submit]').click();
 expect((await filtered).status()).toBe(200);
 await expect(dateField('from').locator('[data-audit-date-part=year]')).toHaveValue('1403');
 await expect(dateField('from').locator('[data-audit-date-part=day]')).toHaveValue('30');
 await expect(dateField('to').locator('[data-audit-date-part=month]')).toHaveValue('1');
 await dateField('from').locator('[data-audit-date-part=year]').selectOption('1404');
 await expect(dateField('from').locator('[data-audit-date-part=day] option[value="30"]')).toHaveCount(0);
 await expect(dateField('from').locator('[data-audit-date-error]')).toBeVisible();
 expect(await form.evaluate(element=>element.checkValidity())).toBe(false);
 await expect(form.locator('[name=from]')).toHaveValue('');
 await dateField('from').locator('[data-audit-date-part=day]').selectOption('29');
 await expect(form.locator('[name=from]')).toHaveValue('2026-03-20');
 for(const name of ['from','to'])await dateField(name).locator('[data-action=clear-audit-date]').click();
 expect(await form.evaluate(element=>element.checkValidity())).toBe(true);
 const cleared=page.waitForResponse(response=>{
  const url=new URL(response.url());
  return url.pathname==='/api/admin/audit-events'&&!url.searchParams.get('from')&&!url.searchParams.get('to');
 });
 await form.locator('button[type=submit]').click();
 expect((await cleared).status()).toBe(200);
 await expect(form.locator('[name=from]')).toHaveValue('');
 await expect(form.locator('[name=to]')).toHaveValue('');
 await page.goto('/#admin/user/'+account.id);
 await tab(page,'audit').click();
 await expect(page.locator('#user-audit [data-audit-date]')).toHaveCount(2);
 await page.setViewportSize({width:360,height:780});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('panels: audit history is available per user and globally with no clinical value copied',async({page})=>{
 const data=await current();expect((await admin.patch('/api/users/'+account.id,{headers:{'X-CSRF-Token':csrf},data:{expectedRevision:data.user.revision,expectedProfileRevision:data.profile.revision,profile:{...data.profile,concerns:'secret-audit-value'}}})).ok()).toBe(true);
 await inspect(page);await tab(page,'audit').click();await expect(page.locator('#user-audit')).toContainText('یادداشت بالینی');await expect(page.locator('#user-audit')).not.toContainText('secret-audit-value');await page.locator('.admin-sidebar [data-action=admin-audit]').click();await expect(page.locator('h1')).toHaveText('تاریخچهٔ مدیریت');await page.locator('[name=actorSearch]').fill(account.username);await page.locator('#audit-filter-form button[type=submit]').click();await expect(page.locator(`[name=actorId] option[value="${account.id}"]`)).toHaveCount(1);await page.locator('[name=actorId]').selectOption(account.id);await page.locator('#audit-filter-form button[type=submit]').click();await expect(page.locator('#audit-filter-form')).toBeVisible();await page.setViewportSize({width:360,height:780});await expect(page.locator('.admin-sidebar')).not.toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'.local/verification/panels-audit-mobile.png',fullPage:true});
});

for(const section of ['details','difficulty'])for(const succeeds of [false,true])test(`panels: switching tabs during ${section} save preserves ${succeeds?'the accepted revision and settings':'an unsuccessful draft'}`,async({page})=>{
 await inspect(page);await tab(page,section).click();const form=page.locator(section==='details'?'#edit-user-form':'#admin-difficulty-form');
 if(section==='details')await form.locator('[name=school]').fill('ذخیره با جابه‌جایی تب');else{await page.locator('#policy-game').selectOption('traffic');await form.locator('[name=mode]').selectOption('fixed');await form.locator('[name=level]').selectOption('hard');}
 const path=section==='details'?`/api/users/${account.id}`:`/api/children/${child.id}/difficulty`;let release,ready;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>ready=resolve);
 await page.route(`**${path}`,async route=>{if(route.request().method()!=='PATCH')return route.continue();const response=succeeds?await route.fetch():null;ready();await gate;if(response)await route.fulfill({response});else await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'ذخیره انجام نشد.',code:'SAVE_UNAVAILABLE'})});});
 try{
  await form.locator('button[type=submit]').click();await pending;await tab(page,'overview').click();const completed=page.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='PATCH');release();await completed;await expect(form).not.toHaveAttribute('data-waiting','true');await tab(page,section).click();
  if(!succeeds){await expect(form).not.toHaveAttribute('data-acknowledged','true');await page.locator('.admin-sidebar [data-action=admin-users]').click();await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=stay]').click();}
  else if(section==='details'){await expect(form).toHaveAttribute('data-profile-revision',String((await current()).profile.revision));await form.locator('[name=school]').fill('ویرایش بعد از ذخیره');const saved=page.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='PATCH');await form.locator('button[type=submit]').click();expect((await saved).status()).toBe(200);}
  else{await page.locator('#policy-game').selectOption('hunt');await page.locator('#policy-game').selectOption('traffic');await expect(form.locator('[name=level]')).toHaveValue('hard');await expect(form.locator('[name=mode]')).toHaveValue('fixed');}
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('panels: switching the reviewed child clears an unavailable variant instead of failing the report',async({page})=>{
 const auth=await(await guest.get('/api/auth/session')).json(),headers={'X-CSRF-Token':auth.csrfToken},run=await(await prepareFixtureSession(guest,`/api/children/${child.id}/sessions`,{headers,data:{gameId:'hunt',kind:'baseline',targetCount:2,clientExperienceVersion:2}})).json();expect((await guest.post(`/api/children/${child.id}/sessions/${run.id}/complete`,{headers,data:{result:playSession(run)}})).ok()).toBe(true);
 const other=await admin.post('/api/users',{headers:{'X-CSRF-Token':csrf},data:{username:'empty-'+randomUUID().slice(0,10),name:'مراجع خالی',role:'user',method:'direct',password:seed.password,profile:{firstName:'بدون',lastName:'جلسه',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'مدرسه'}}});expect(other.status()).toBe(201);const second=await other.json();
 await inspect(page);await tab(page,'sessions').click();await page.locator('[data-report-filter=kind]').selectOption('baseline');await expect(page.locator('.session-history tbody tr')).toHaveCount(1);await page.locator('[data-report-filter=variant]').selectOption('divided');await expect(page.locator('[data-report-filter=variant]')).toHaveValue('divided');await page.locator('#report-profile').selectOption(second.profile.id);await expect(page.locator('.user-heading')).toContainText('بدون جلسه');await tab(page,'sessions').click();await expect(page.locator('#user-sessions .session-history')).toBeVisible();await expect(page.locator('[data-report-filter=variant]')).toHaveValue('');await expect(page.locator('#user-sessions')).toContainText('جلسه‌ای ثبت نشده');
});

test('panels: a newly created import destination stays usable when refreshing bootstrap is unavailable',async({page})=>{
 await login(page);await page.locator('.admin-sidebar [data-action=account]').click();const document={version:1,profile:{id:'offline-import-'+randomUUID(),firstName:'مقصد',lastName:'تازه',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'مدرسه'},records:[]};await page.locator('#import-file').setInputFiles({name:'destination.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(document))});await page.locator('[data-action=import-create-user]').click();await page.locator('#create-user-form [name=username]').fill('import-'+randomUUID().slice(0,10));await page.locator('#create-user-form [name=password]').fill(seed.password);
 await page.route('**/api/bootstrap?*',route=>route.abort('failed'));const created=page.waitForResponse(r=>r.url().endsWith('/api/users')&&r.request().method()==='POST');await page.locator('#create-user-form button[type=submit]').click();const response=await created;expect(response.status()).toBe(201);const data=await response.json();await expect(page.locator('#modal')).not.toBeVisible();await expect(page.locator('.import-mapping [name=targetId]')).toHaveValue(data.profile.id);await expect(page.locator('[data-action=commit-import]')).toBeVisible();
});

test('panels: saving profile details preserves an unsaved game and variant in the difficulty draft',async({page})=>{
 await inspect(page);await tab(page,'difficulty').click();await page.locator('#policy-game').selectOption('search');await page.locator('#policy-variant').selectOption('letters-dual');await page.locator('#admin-difficulty-form [name=mode]').selectOption('fixed');await page.locator('#admin-difficulty-form [name=level]').selectOption('hard');await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('حفظ پیش‌نویس تنظیمات');const original=await page.locator('#edit-user-form').elementHandle();await page.locator('#edit-user-form button[type=submit]').click();await expect.poll(()=>original.evaluate(form=>form.isConnected)).toBe(false);await expect(page.locator('#account-status')).toContainText('ذخیره شد');await tab(page,'difficulty').click();await expect(page.locator('#policy-game')).toHaveValue('search');await expect(page.locator('#policy-variant')).toHaveValue('letters-dual');await expect(page.locator('#admin-difficulty-form [name=level]')).toHaveValue('hard');await expect(page.locator('#admin-difficulty-form [name=mode]')).toHaveValue('fixed');
});

test('panels: a late import destination page cannot overwrite a newer search',async({page})=>{
 for(let i=0;i<21;i++)expect((await admin.post('/api/users',{headers:{'X-CSRF-Token':csrf},data:{username:`paged-${i}-${randomUUID().slice(0,8)}`,name:'مقصد صفحه‌بندی',role:'user',method:'invite',profile:{firstName:'مقصد',lastName:'صفحه‌بندی',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'مدرسه'}}})).status()).toBe(201);
 await login(page);await page.locator('.admin-sidebar [data-action=account]').click();const document={version:1,profile:{id:randomUUID(),firstName:'داده',lastName:'انتقالی',birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'مدرسه'},records:[]};await page.locator('#import-file').setInputFiles({name:'paged.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(document))});await expect(page.locator('#import-target-filter')).toBeVisible();
 let release,ready;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>ready=resolve);await page.route(url=>url.pathname==='/api/users'&&url.searchParams.get('page')==='2'&&!url.searchParams.get('search'),async route=>{const response=await route.fetch();ready();await gate;await route.fulfill({response});});
 try{await page.locator('[data-action=import-target-page][data-page="2"]').click();await pending;await page.locator('#import-target-filter [name=search]').fill(account.username);await page.locator('#import-target-filter button[type=submit],#import-target-filter button:not([type])').first().click();await expect(page.locator(`.import-mapping option[value="${child.id}"]`)).toHaveCount(1);const late=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/users'&&new URL(r.url()).searchParams.get('page')==='2');release();await late;await page.waitForLoadState('networkidle');await expect(page.locator('#import-target-filter [name=search]')).toHaveValue(account.username);}
 finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('panels: retrying a saved report link never runs a retry left behind by another screen',async({page})=>{
 await login(page);await page.locator('.admin-sidebar [data-action=admin-users]').click();await expect(page.locator('.members-table')).toBeVisible();await page.locator('[data-action=new-user]').click();await page.locator('#new-user-role').selectOption('admin');await page.locator('#new-user-method').selectOption('invite');await page.locator('#create-user-form [name=username]').fill('old-retry-'+randomUUID().slice(0,8));await page.locator('#create-user-form [name=name]').fill('دعوت پیشین');await page.route('**/api/users?*',route=>route.abort('failed'));await page.locator('#create-user-form button[type=submit]').click();await expect(page.locator('#invitation-url')).toBeVisible();await page.locator('#modal [data-action=close-modal]').click();await expect(page.locator('[data-action=refresh-panel]')).toBeVisible();await page.unroute('**/api/users?*');
 await page.locator(`[data-action=inspect-user][data-user="${account.id}"]`).click();await expect(page.locator('.user-tabs')).toBeVisible();await page.locator('[data-action=report-links]').click();await expect(page.locator('#report-link-form')).toBeVisible();const path=`**/api/children/${child.id}/report-links`;await page.route(path,route=>route.request().method()==='GET'?route.abort('failed'):route.continue());await page.locator('#report-link-form button[type=submit]').click();await expect(page.locator('[data-action=refresh-panel]')).toBeVisible();const url=await page.locator('#app #invitation-url').inputValue();await page.unroute(path);const refreshed=page.waitForResponse(r=>r.url().endsWith(`/api/children/${child.id}/report-links`)&&r.request().method()==='GET');await page.locator('[data-action=refresh-panel]').click();await Promise.race([refreshed,page.waitForURL(/#admin\/users$/)]);await expect(page).toHaveURL(/#report-links$/);await expect(page.locator('#app #invitation-url')).toHaveValue(url);
});

test('panels: unassigned profile pagination protects an edited password until explicit discard',async({page})=>{
 for(let i=0;i<21;i++)expect((await admin.post('/api/children',{headers:{'X-CSRF-Token':csrf},data:{firstName:'بدون',lastName:'مالک '+i,birthDate:'2016-01-01',grade:'پایهٔ ۳',school:'مدرسه'}})).status()).toBe(201);
 await login(page);await page.locator('.admin-sidebar [data-action=account]').click();await expect(page.locator('#password-form')).toBeVisible();await page.locator('#password-form [name=password]').fill('Unsaved-password-2026!');await page.locator('[data-action=unresolved-page][data-page="2"]').click();await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=stay]').click();await expect(page.locator('#password-form [name=password]')).toHaveValue('Unsaved-password-2026!');await page.locator('[data-action=unresolved-page][data-page="2"]').click();await page.locator('[data-guard=discard]').click();await expect(page.locator('[data-action=unresolved-page][data-page="1"]')).toBeEnabled();await expect(page.locator('#password-form [name=password]')).toHaveValue('');
});

test('panels: logout clears discarded private fields from a closed creation dialog',async({page})=>{
 await login(page);await page.locator('[data-action=new-user]').first().click();await page.locator('#create-user-form [name=username]').fill('private-dialog-user');await page.locator('#create-user-form [name=password]').fill('Private-dialog-password-2026!');await page.locator('#create-user-form [name=concerns]').fill('private-dialog-clinical-note');await page.locator('#modal [data-action=close-modal]').first().click();await page.locator('[data-guard=discard]').click();await expect(page.locator('#modal')).not.toBeVisible();await page.locator('.admin-header [data-action=logout]').click();await expect(page.locator('#login-form')).toBeVisible();await expect(page.locator('#modal input,#modal textarea')).toHaveCount(0);expect(await page.content()).not.toContain('private-dialog-clinical-note');
});

test('panels: modal draft protection works without Service Worker support and treats an untouched form as clean',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:undefined}));await login(page);await page.locator('[data-action=new-user]').first().click();await page.locator('#modal [data-action=close-modal]').first().click();await expect(page.locator('#modal')).not.toBeVisible();await expect(page.locator('.navigation-confirm')).toHaveCount(0);
 await page.locator('[data-action=new-user]').first().click();await page.locator('#create-user-form [name=username]').fill('draft-without-pwa');await page.keyboard.press('Escape');await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=stay]').click();await expect(page.locator('#create-user-form [name=username]')).toHaveValue('draft-without-pwa');await page.keyboard.press('Escape');await page.locator('[data-guard=discard]').click();await expect(page.locator('#modal')).not.toBeVisible();
});

for(const succeeds of [true,false])test(`panels: cancelling save-and-continue stops later forms after ${succeeds?'a successful':'a failed'} first request`,async({page})=>{
 await inspect(page);await tab(page,'difficulty').click();await page.locator('#policy-game').selectOption('traffic');await page.locator('#admin-difficulty-form [name=mode]').selectOption('fixed');await page.locator('#admin-difficulty-form [name=level]').selectOption('hard');await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('اولین فرم ذخیره می‌شود');let difficultyWrites=0;page.on('request',r=>{if(r.method()==='PATCH'&&r.url().endsWith('/difficulty'))difficultyWrites++;});
 let release,ready;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>ready=resolve);await page.route(`**/api/users/${account.id}`,async route=>{if(route.request().method()!=='PATCH')return route.continue();const response=succeeds?await route.fetch():null;ready();await gate;if(response)await route.fulfill({response});else await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'ذخیرهٔ فرم اول ناموفق بود.',code:'SAVE_UNAVAILABLE'})});});
 try{await page.locator('.admin-sidebar [data-action=admin-users]').click();await page.locator('[data-guard=save]').click();await pending;await page.keyboard.press('Escape');await expect(page.locator('.navigation-confirm')).toHaveCount(0);const original=await page.locator('#edit-user-form').elementHandle();release();if(succeeds)await expect.poll(()=>original.evaluate(form=>form.isConnected)).toBe(false);else await expect(page.locator('#profile-error')).toContainText('ذخیرهٔ فرم اول ناموفق بود');await page.waitForLoadState('networkidle');expect(difficultyWrites).toBe(0);expect((await current()).profile.school).toBe(succeeds?'اولین فرم ذخیره می‌شود':'مدرسهٔ آزمایشی');await expect(page).toHaveURL(new RegExp(`#admin/user/${account.id}$`));await tab(page,'difficulty').click();await expect(page.locator('#admin-difficulty-form [name=level]')).toHaveValue('hard');await page.locator('.admin-sidebar [data-action=admin-users]').click();await expect(page.locator('.navigation-confirm')).toBeVisible();await page.locator('[data-guard=discard]').click();await expect(page.locator('.members-table')).toBeVisible();}
 finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('panels: save-and-continue retries only the unsuccessful form when several tabs have edits',async({page})=>{
 await inspect(page);await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('چند فرم با هم');await tab(page,'difficulty').click();await page.locator('#policy-game').selectOption('traffic');await page.locator('#admin-difficulty-form [name=mode]').selectOption('fixed');await page.locator('#admin-difficulty-form [name=level]').selectOption('hard');let profiles=0,settings=0;page.on('request',r=>{if(r.method()==='PATCH'&&r.url().endsWith('/api/users/'+account.id))profiles++;});await page.route(`**/api/children/${child.id}/difficulty`,route=>{if(route.request().method()!=='PATCH')return route.continue();settings++;return settings===1?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'تنظیمات ذخیره نشد.',code:'SAVE_UNAVAILABLE'})}):route.continue();});
 await page.locator('.admin-sidebar [data-action=admin-users]').click();await page.locator('[data-guard=save]').click();await expect(page.locator('.navigation-confirm [role=alert]')).toContainText('تنظیمات ذخیره نشد');await page.locator('[data-guard=save]').click();await expect(page.locator('.members-table')).toBeVisible();expect(profiles).toBe(1);expect(settings).toBe(2);expect((await current()).profile.school).toBe('چند فرم با هم');const data=await(await admin.get(`/api/children/${child.id}/difficulty`)).json();expect(data.settings.find(s=>s.gameId==='traffic').level).toBe('hard');
});

test('panels: repeated Back keeps a single decision and discard still preserves Forward',async({page})=>{
 await login(page);await page.locator('.admin-sidebar [data-action=admin-users]').click();await page.locator(`[data-action=inspect-user][data-user="${account.id}"]`).click();await tab(page,'details').click();await page.locator('#edit-user-form [name=school]').fill('بازگشت تکراری');const url=page.url();await page.goBack();await expect(page.locator('.navigation-confirm')).toBeVisible();await expect(page).toHaveURL(url);await page.goBack();await expect(page).toHaveURL(url);await expect(page.locator('.navigation-confirm')).toHaveCount(1);await page.locator('[data-guard=discard]').click();await expect(page.locator('.members-table')).toBeVisible();await page.goForward();await expect(page).toHaveURL(url);await tab(page,'details').click();await expect(page.locator('#edit-user-form [name=school]')).toHaveValue('مدرسهٔ آزمایشی');
});
