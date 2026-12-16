const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const publicPath=path.join(__dirname,'../public');let server,browser,origin,canaryRequests=0;
before(async()=>{
 server=http.createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://localhost').pathname;if(pathname.startsWith('/canary')){canaryRequests++;res.writeHead(200,{'Content-Type':'application/javascript'});res.end('export default 1');return}const file=path.resolve(publicPath,'.'+decodeURIComponent(pathname==='/'?'/index.html':pathname));if(!file.startsWith(publicPath+path.sep))throw Error('path');const body=await fs.readFile(file),ext=path.extname(file),type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.txt':'text/plain','.md':'text/plain','.svg':'image/svg+xml'}[ext]||'application/octet-stream';res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(body)}catch{res.writeHead(404);res.end('not found')}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.TAGLAB_CHROMIUM_EXECUTABLE||undefined,args:process.env.TAGLAB_CHROMIUM_EXECUTABLE?['--no-zygote']:[]});
 console.log('Browser validation:',browser.version());
});
after(async()=>{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve))});
async function open({mode='layer',blocked='',viewport={width:1440,height:1000},corrupt=false,remote='',tutoring=null,apiHandler=null,foreground=false,clock=false}={}){
 const context=await browser.newContext({viewport}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',route=>{const url=route.request().url();
  if(remote&&url===origin+'/content-config.js')return route.fulfill({status:200,contentType:'application/javascript',body:'window.TagLabContentConfig={apiBaseUrl:"https://control.example"};'});
  if(remote&&url==='https://control.example/api/v1/catalog'){
   if(remote==='failure')return route.fulfill({status:503,body:'unavailable'});
   const bank=structuredClone(require('../public/question-bank.js'));bank.schemaVersion=1;bank.version=99;bank.questions.push({...bank.questions[0],id:'central-new-question',question:'Esta questão foi publicada pelo time na nova central?'});bank.activities=require('../public/learning-core.js').tasks.map(t=>({...t,questionIds:[]}));bank.trails=[{id:'central-new-trail',title:'Trilha do time na central',description:'Uma trilha nova publicada para praticar.',objective:'Estudar a pergunta publicada pelo time.',steps:['Resolver a questão da trilha.'],questionIds:['central-new-question'],activityIds:[bank.activities[0].id],prerequisites:[],estimatedMinutes:20}];bank.suggestions=[];
   return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin},body:JSON.stringify(bank)});
  }
  if(tutoring&&url===origin+'/api/learning/me')return route.fulfill({json:tutoring});
  if(url.startsWith(origin))return route.continue();external.push(url);return route.fulfill({status:200,contentType:'application/javascript',body:''})});
 if(apiHandler)await context.route('**/api/learning/**',apiHandler);
 if(foreground)await context.addInitScript(()=>Object.defineProperty(document,'visibilityState',{get:()=> 'visible'}));
 if(clock)await page.clock.install({time:new Date('2026-12-16T15:00:00Z')});
 await context.addInitScript(({mode,blocked,corrupt})=>{
  localStorage.setItem('taglab_config',corrupt?'{':JSON.stringify({mode,gtm:'GTM-KW59VB3X',ga:'G-K3P3QWNJ38',gateway:'',debug:true}));
  if(blocked==='get')Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError')}});
  if(blocked==='set')Storage.prototype.setItem=function(){throw new DOMException('quota','QuotaExceededError')};
 },{mode,blocked,corrupt});
 try{
  await page.goto(origin,{waitUntil:'load'});
  if(errors.length)throw Error('Erros JavaScript na abertura: '+errors.join(' | '));
  await page.waitForFunction(()=>window.TagLab&&window.TagLabMissions&&window.TagLabRunner,null,{timeout:10000});
 }catch(cause){
  await context.close();
  throw Error('O TagLab não iniciou no navegador. '+(errors.length?errors.join(' | '):cause.message),{cause});
 }
 return {page,context,errors,external};
}
const navigate=(page,tab)=>page.evaluate(tab=>window.TagLab.navigate(tab),tab);
const text=(page,selector)=>page.locator(selector).innerText();
// The API double derives its response only from the actual posted body.
// No test adds topic counts that the pupil did not send.
function publishedSummary(payload){
 const {examDays,...base}=structuredClone(payload);
 if(!examDays)return base;
 const counts=new Map();
 for(const day of examDays)for(const [topic,correct,total] of day.topics){const row=counts.get(topic)||{topic,correct:0,total:0};row.correct+=correct;row.total+=total;counts.set(topic,row)}
 const end=examDays.at(-1).day,start=new Date(Date.parse(end+'T00:00:00Z')-14*86400000).toISOString().slice(0,10);
 return {...base,examWindow:{start,end,topics:[...counts.values()]}};
}
async function answerCurrent(page,correct){
 const choice=await page.evaluate(correct=>{const id=document.querySelector('#learning-questions fieldset').id.slice('question-'.length),q=TagLabLearning.questions.find(q=>q.id===id);return correct?q.correct:(q.correct+1)%q.options.length},correct);
 await page.locator('#learning-session-container .quiz-option input[type=radio]').nth(choice).check();
}
async function completeSimulation(page){
 await page.waitForFunction(()=>window.TagLabLearning&&typeof document.querySelector('#learning-start').onclick==='function');
 await navigate(page,'exercicios');
 await page.locator('#learning-view-bank').click();
 await page.selectOption('#learning-topic','consent');
 await page.locator('#learning-view-session').click();
 await page.selectOption('#learning-size','10');
 await page.locator('#learning-start').click();
 for(let i=0;i<10;i++){await answerCurrent(page,i<2);if(i<9)await page.locator('#learning-question-next').click()}
 await page.locator('#learning-grade').click();
 await page.getByText(/Correção concluída: 2 de 10/).waitFor();
}
test('full application boots with blocked storage and every tab remains usable',async()=>{
 for(const blocked of ['get','set']){const s=await open({blocked});try{
  for(const tab of ['loja','interacoes','upd','offline','exercicios','desafios','missoes','pratica','cenarios','tutoria','consentimento','config','guia']){await navigate(s.page,tab);assert(await s.page.locator('#'+tab).isVisible(),tab)}
  await s.page.locator('#toggle-theme').click();await s.page.locator('#toggle-monitor').click();await s.page.locator('#toggle-navigation').click();assert.match(await text(s.page,'#storage-status'),/sessão/);assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}}
});
test('corrupt saved configuration falls back safely and loaders remain exclusive for the three modes',async()=>{
 for(const mode of ['layer','gtm','ga4']){const s=await open({mode});try{const google=s.external.filter(x=>x.includes('googletagmanager.com'));assert.equal(google.length,mode==='layer'?0:1);if(mode==='gtm')assert(google[0].includes('gtm.js?id=GTM-KW59VB3X'));if(mode==='ga4')assert(google[0].includes('gtag/js?id=G-K3P3QWNJ38'));assert.deepEqual(s.errors,[])}finally{await s.context.close()}}
 const s=await open({corrupt:true});assert.deepEqual(s.errors,[]);assert.match(await text(s.page,'#storage-status'),/inválida/);await s.context.close();
});
test('GTM consent requires the template callback and applies revoke before the following event',async()=>{
 const s=await open({mode:'gtm'});try{
  await navigate(s.page,'consentimento');await s.page.locator('#consent-accept').click();assert.equal(await s.page.evaluate(()=>TagLab.getConsentStatus().ready),false);
  await s.page.evaluate(()=>{window.__applied=[];window.taglabRegisterConsent(value=>window.__applied.push(value))});await s.page.locator('#consent-deny').click();
  const state=await s.page.evaluate(()=>({ready:TagLab.getConsentStatus().ready,last:window.__applied.at(-1),updates:dataLayer.filter(x=>x[0]==='consent'&&x[1]==='update').length,event:TagLab.getEvents().filter(x=>x.payload.event==='consent_update').at(-1).payload}));
  assert(state.ready);assert.equal(state.last.ad_user_data,'denied');assert.equal(state.event.ad_user_data,'denied');assert.equal(state.updates,0);assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});
test('purchase can be captured, checked and used in an explained mission without claiming external receipt',async()=>{
 const s=await open();try{
  await s.page.locator('#add-SKU-001').click();await s.page.locator('#checkout').click();await s.page.locator('#shipping-btn').click();await s.page.locator('#payment-btn').click();await s.page.locator('#purchase').click();
  await navigate(s.page,'pratica');await s.page.locator('#contract-capture').click();assert.match(await text(s.page,'#contract-results'),/Contrato local atendido/);
  const payload=JSON.parse(await s.page.locator('#contract-json').inputValue());delete payload.ecommerce.transaction_id;await s.page.locator('#contract-json').fill(JSON.stringify(payload));await s.page.locator('#contract-check').click();assert.match(await text(s.page,'#contract-results'),/ecommerce.transaction_id/);
  await navigate(s.page,'missoes');await s.page.locator('#mission-capture').click();await s.page.locator('#mission-explanation').fill('Conferi o evento purchase no dataLayer e falta comprovar a entrega no GA4 usando o DebugView.');await s.page.locator('#mission-complete').click();assert.match(await text(s.page,'#mission-status'),/Autoavaliação concluída/);
  const result=await s.page.evaluate(()=>TagLabStorage.readJSON('taglab_missions_v1'));assert.equal(result.missions.ecommerce.evidence[0].level,'local_push');assert.equal(result.missions.ecommerce.evidence[0].verifiedByTutor,false);
  await s.page.locator('#mission-study').click();assert(await s.page.locator('#exercicios').isVisible());assert.match(await text(s.page,'#learning-position'),/1/);assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});
test('competency filters and a fault correction work and leaving the page restores inactive state',async()=>{
 const s=await open();try{
  await navigate(s.page,'exercicios');await s.page.selectOption('#learning-competency','api');assert.match(await text(s.page,'#learning-bank-result'),/de 96 questões/);
  await navigate(s.page,'pratica');await s.page.selectOption('#fault-select','stale');await s.page.locator('#fault-start').click();await s.page.locator('#fault-json').fill(JSON.stringify({currentRevision:2,eventRevision:2,ad_user_data:'denied',hasUserData:false}));await s.page.locator('#fault-explanation').fill('A variável consultava uma revisão antiga e conservava identidade após a revogação. Corrigi os dois campos.');await s.page.locator('#fault-check').click();assert.match(await text(s.page,'#fault-feedback'),/aceita/);
  await navigate(s.page,'loja');await navigate(s.page,'pratica');assert.equal(await s.page.locator('#fault-editor').isVisible(),false);assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});
test('CSV mapping hashes only synthetic identity and invalidates its output after consent revocation',async()=>{
 const s=await open();try{
  await navigate(s.page,'consentimento');await s.page.locator('#consent-accept').click();await navigate(s.page,'pratica');await s.page.locator('#practice-view-csv').click();await s.page.locator('#csv-transform').click();await s.page.waitForFunction(()=>document.querySelector('#csv-output').textContent.includes('"valid": true'));
  const output=JSON.parse(await text(s.page,'#csv-output'));assert.equal(output.events.length,2);assert(!JSON.stringify(output).includes('aluno@example.com'));assert.equal(await s.page.locator('#csv-export').isDisabled(),false);
  await navigate(s.page,'consentimento');await s.page.locator('#consent-deny').click();await navigate(s.page,'pratica');assert.equal(await s.page.locator('#csv-export').isDisabled(),true);await s.page.locator('#csv-transform').click();await s.page.waitForFunction(()=>document.querySelector('#csv-status').textContent.includes('ad_user_data'));assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});
test('isolated function runner grades output, interrupts loops and denies DOM storage network and nested workers',async()=>{
 const s=await open();try{
  await navigate(s.page,'pratica');await s.page.locator('#practice-view-code').click();await s.page.locator('#code-input').fill('return input.map(email => email.trim().toLowerCase());');await s.page.locator('#code-run').click();await s.page.waitForFunction(()=>document.querySelector('#code-feedback').textContent.includes('3 / 3'));
  for(const [id,source,total]of [['total','let sum = 0; for (const item of input) sum += item.price * item.quantity; return Math.round(sum * 100) / 100;',4],['response','if(input.status!==200)return "erro"; if(input.validateOnly)return "validado"; if(input.body.fieldWarnings?.length)return "revisar"; return ({PROCESSING:"pendente",SUCCESS:"processado"})[input.body.requestStatus]||"erro";',6]]){await s.page.selectOption('#code-task',id);await s.page.locator('#code-input').fill(source);await s.page.locator('#code-run').click();await s.page.waitForFunction(total=>document.querySelector('#code-feedback').textContent.includes(total+' / '+total),total);}
  const globals=await s.page.evaluate(()=>TagLabRunner.run('return [typeof window, typeof parent, typeof localStorage, typeof fetch, typeof Worker, typeof importScripts];',[[]]));assert.deepEqual(globals,[['undefined','undefined','undefined','undefined','undefined','undefined']]);
  const before=canaryRequests;await s.page.evaluate(url=>TagLabRunner.run('import('+JSON.stringify(url)+'); return 1;',[[]]),origin+'/canary.js');assert.equal(canaryRequests,before);
  const loop=await s.page.evaluate(async()=>{try{await TagLabRunner.run('while (true) {}',[[]]);return 'failed'}catch(e){return e.message}});assert.match(loop,/Tempo limite/);
  const size=await s.page.evaluate(async()=>{try{await TagLabRunner.run('return "x".repeat(40000);',[[]]);return 'failed'}catch(e){return e.message}});assert.match(size,/32 mil/);
  assert.equal(await s.page.locator('iframe[sandbox]').count(),0);assert.equal(await s.page.evaluate(()=>TagLab.getConfig().mode),'layer');
 }finally{await s.context.close()}
});
test('API virtual clock, gateway diagnosis and tutor export retain simulation and self-report labels',async()=>{
 const s=await open();try{
  await navigate(s.page,'cenarios');await s.page.selectOption('#api-scenario','transient');await s.page.locator('#api-start').click();await s.page.locator('#api-step').click();assert.match(await text(s.page,'#api-feedback'),/transitória/);await s.page.locator('#api-wait').click();await s.page.locator('#api-step').click();assert.match(await text(s.page,'#api-feedback'),/Ingestão simulada aceita/);
  await s.page.selectOption('#gateway-answer','routing');await s.page.locator('#gateway-diagnose').click();assert.match(await text(s.page,'#gateway-feedback'),/coerente/);
  await navigate(s.page,'tutoria');
  assert.equal(await s.page.locator('#tutoring-account').isVisible(),true);
  const pilot=s.page.locator('#tutor-onboarding-pilot');assert.equal(await pilot.count(),1);assert.equal(await pilot.isVisible(),false);
  assert.equal(await s.page.getByRole('heading',{name:'Preparar a revisão com o tutor'}).count(),0);
  // Re-enable only in this test so the paused pilot's export remains covered.
  await pilot.evaluate(element=>{element.hidden=false});
  await s.page.locator('#tutor-context').fill('Ambiente local, modo somente dataLayer, consentimento negado.');await s.page.locator('#tutor-preview').click();const preview=JSON.parse(await text(s.page,'#tutor-report'));assert.equal(preview.protectedApproval,false);assert.equal(preview.rubric.length,4);
  const downloadPromise=s.page.waitForEvent('download');await s.page.locator('#tutor-export').click();const download=await downloadPromise;const downloaded=JSON.parse(await fs.readFile(await download.path(),'utf8'));assert.equal(downloaded.protectedApproval,false);assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});
test('mobile dark layout and menu controls are usable without horizontal overflow',async()=>{
 const s=await open({viewport:{width:390,height:844}});try{
  await s.page.locator('#toggle-navigation').click();assert.equal(await s.page.locator('#toggle-navigation').getAttribute('aria-expanded'),'true');await s.page.locator('[data-category="estudo"] summary').click();await s.page.locator('nav button[data-tab="missoes"]').click();assert(await s.page.locator('#missoes').isVisible());assert.equal(await s.page.locator('#toggle-navigation').getAttribute('aria-expanded'),'false');await s.page.locator('#toggle-monitor').click();await s.page.locator('#toggle-theme').click();
  for(const tab of ['missoes','pratica','cenarios','tutoria']){await navigate(s.page,tab);const overflow=await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.equal(overflow,false,tab)}
  assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});

test('central catalog supplies questions, activities and trails while preserving local study progress',async()=>{const s=await open({remote:'good'});try{await navigate(s.page,'exercicios');assert.match(await text(s.page,'#central-content-status'),/versão 99/);assert.equal(await s.page.evaluate(()=>TagLabLearning.questions.length),97);assert(await s.page.getByText('Trilha do time na central',{exact:false}).isVisible());await s.page.getByText('Trilha do time na central',{exact:false}).click();await s.page.getByRole('button',{name:'Estudar questões desta trilha',exact:true}).click();assert.match(await text(s.page,'#learning-questions'),/nova central/);assert.deepEqual(s.errors,[]);}finally{await s.context.close()}});
test('central failure keeps the bundled bank and all laboratories usable',async()=>{const s=await open({remote:'failure'});try{await navigate(s.page,'exercicios');assert.match(await text(s.page,'#central-content-status'),/preservado/);assert.equal(await s.page.evaluate(()=>TagLabLearning.questions.length),96);await navigate(s.page,'pratica');assert(await s.page.locator('#pratica').isVisible());assert.deepEqual(s.errors,[]);}finally{await s.context.close()}});

test('header uses icon toggles, links the active tag to settings and keeps tutoring last',async()=>{
 for(const viewport of [{width:1440,height:900},{width:320,height:640}]){
  const s=await open({mode:'gtm',viewport});
  try{
   const header=s.page.locator('.workspace-header');
   const nav=s.page.locator('#toggle-navigation');
   assert.equal(await nav.innerText(),'');
   assert.match(await nav.getAttribute('aria-label'),/páginas/);
   if(await nav.getAttribute('aria-expanded')==='false')await nav.click();
   const tutoring=s.page.locator('.sidebar nav button').last();
   assert.equal(await tutoring.innerText(),'Minha Tutoria');
   assert.equal(await s.page.locator('.sidebar .brand').innerText(),'DP6 TagLab');
   assert.equal(await s.page.locator('.sidebar .brand img, .sidebar .brand svg').count(),0);
   await tutoring.click();
   assert(await s.page.locator('#tutoria').isVisible());
   assert.equal(await header.locator('#account-open').count(),0);
   const theme=header.locator('#toggle-theme');
   const before=await theme.getAttribute('aria-pressed');
   await theme.click();
   assert.notEqual(await theme.getAttribute('aria-pressed'),before);
   assert(await theme.locator(before==='true'?'.icon-moon':'.icon-sun').isVisible());
   const monitor=header.locator('#toggle-monitor'),monitorOpen=await monitor.getAttribute('aria-expanded');
   await monitor.click();assert.notEqual(await monitor.getAttribute('aria-expanded'),monitorOpen);
   const tag=header.locator('#connection');assert.equal(await tag.innerText(),'GTM-KW59VB3X');
   await tag.click();assert(await s.page.locator('#config').isVisible());
   assert(await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.deepEqual(s.errors,[]);
  }finally{await s.context.close()}
 }
});

test('DP6 palette reaches study controls, plan and tutoring in both themes',async()=>{
 const s=await open({mode:'gtm'});
 try{
  await s.page.route('**/api/learning/me',route=>route.fulfill({status:401,json:{error:'Entre com sua conta DP6.'}}));
  const css=(sel,property)=>s.page.locator(sel).evaluate((el,p)=>getComputedStyle(el)[p],property);
  const theme=s.page.locator('#toggle-theme');
  const root=s.page.locator('html');
  if(await root.getAttribute('data-theme')==='dark')await theme.click();
  for(const dark of [false,true]){
   if(dark)await theme.click();
   assert.equal(await root.getAttribute('data-theme'),dark?'dark':'light');
   assert.equal(await css('#connection','backgroundColor'),'rgb(255, 174, 0)');
   await navigate(s.page,'upd');
   const field=dark?'rgb(33, 31, 26)':'rgb(255, 253, 248)';
   assert.equal(await css('#upd-preset','backgroundColor'),field);
   assert.equal(await css('#upd-email','backgroundColor'),field);
   await navigate(s.page,'exercicios');
   await s.page.locator('#learning-view-session').click();
   assert.equal(await css('#learning-size','backgroundColor'),field);
   assert.equal(await css('#learning-view-session','backgroundColor'),'rgb(255, 174, 0)');
   await navigate(s.page,'guia');
   const accent=dark?'rgb(255, 210, 117)':'rgb(120, 70, 0)';
   assert.equal(await css('#guia tbody tr:first-child td:nth-child(2)','color'),accent);
   await navigate(s.page,'tutoria');
   await s.page.getByRole('link',{name:'Entrar com DP6'}).waitFor();
   assert.equal(await css('.tutoring-link','backgroundColor'),'rgb(255, 174, 0)');
  }
  assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});

test('navigation button moves, restores focus and respects reduced motion',async()=>{
 for(const viewport of [{width:1440,height:900},{width:390,height:620}]){
  const s=await open({viewport});
  try{
   const mobile=viewport.width<=1000, sidebar=s.page.locator('#site-navigation'), toggle=s.page.locator('#toggle-navigation');
   const parent=()=>toggle.evaluate(el=>el.parentElement.id);
   assert.equal(await toggle.count(),1);
   assert.equal(await parent(),mobile?'navigation-open-slot':'navigation-close-slot');
   if(mobile)await toggle.click();
   assert.equal(await parent(),'navigation-close-slot');
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
   assert(await toggle.locator('.navigation-cross').isVisible());
   if(mobile)assert(await s.page.locator('.shell').evaluate(el=>el.inert));
   await toggle.focus();
   await s.page.keyboard.press('Escape');
   assert.equal(await parent(),'navigation-open-slot');
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert(await toggle.evaluate(el=>el===document.activeElement));
   assert(await sidebar.evaluate(el=>el.inert));
   assert.equal(await s.page.locator('.shell').evaluate(el=>el.inert),false);
   await s.page.emulateMedia({reducedMotion:'reduce'});
   await s.page.locator('body.navigation-ready').waitFor({state:'attached'});
   assert.equal(await sidebar.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
   await toggle.click();
   assert.equal(await parent(),'navigation-close-slot');
   await sidebar.getByText('Estudo e exercícios',{exact:true}).focus();
   await s.page.keyboard.press('Enter');
   await sidebar.getByRole('button',{name:/Missões de aprendizagem/}).click();
   assert.equal(await sidebar.locator('button[data-tab="missoes"]').getAttribute('aria-current'),'page');
   assert.equal(await parent(),mobile?'navigation-open-slot':'navigation-close-slot');
   assert(await s.page.locator('#missoes').isVisible());
   assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   assert.deepEqual(s.errors,[]);
  }finally{await s.context.close()}
 }
});

test('sidebar categories keep shortcuts, selection and study routes usable',async()=>{
 for(const viewport of [{width:1440,height:900},{width:320,height:620}]){
  const s=await open({viewport});
  try{
   const sidebar=s.page.locator('#site-navigation'), env=sidebar.locator('[data-category="ambientes"]'),
    study=sidebar.locator('[data-category="estudo"]'), config=sidebar.locator('[data-category="configuracao"]');
   if(viewport.width<1000)await s.page.locator('#toggle-navigation').click();
   assert.equal(await sidebar.locator('nav button[data-tab]').count(),13);
   assert(await env.locator('[data-tab="loja"]').isVisible());
   assert.equal(await study.locator('[data-tab="exercicios"]').isVisible(),false);
   assert.equal(await config.locator('[data-tab="guia"]').isVisible(),false);
   const control=study.locator('summary');
   await control.focus();await s.page.keyboard.press('Space');
   assert(await study.locator('[data-tab="exercicios"]').isVisible());
   await study.getByRole('button',{name:/Banco de questões e simulados/}).click();
   assert(await s.page.locator('#exercicios').isVisible());
   assert(await s.page.locator('#learning-view-session').isVisible());
   assert.equal(await study.locator('[data-tab="exercicios"]').getAttribute('aria-current'),'page');
   await navigate(s.page,'guia');
   assert(await config.evaluate(el=>el.open));
   assert.equal(await config.locator('[data-tab="guia"]').getAttribute('aria-current'),'page');
   assert.equal(await sidebar.locator('nav button').last().getAttribute('id'),'account-open');
   const footer=sidebar.locator('.side-bottom'), tutoring=footer.getByRole('button',{name:'Minha Tutoria'});
   assert.equal(await sidebar.locator('.nav-category #account-open').count(),0);
   assert.doesNotMatch(await footer.innerText(),/window\.dataLayer|Dados fictícios|Nenhuma cobrança real/);
   assert(await footer.getByRole('button',{name:'Reiniciar sessão de teste'}).isVisible()||viewport.width<1000);
   if(viewport.width<1000)await s.page.locator('#toggle-navigation').click();
   await tutoring.click();
   assert(await s.page.locator('#tutoria').isVisible());
   assert.equal(await tutoring.getAttribute('aria-current'),'page');
   assert.equal(await s.page.locator('#data-layer-panel').count(),1);

   assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   assert.deepEqual(s.errors,[]);
  }finally{await s.context.close()}
 }
});

test('signed-in tutoring shows profile, progress and feedback without overflow at 320px',async()=>{
 const s=await open({viewport:{width:320,height:640},tutoring:{
  user:{name:'Pessoa de teste',email:'pessoa.com.email.longo@dp6.com.br',isTutor:false},
  tutor:{name:'Tutor de teste',email:'tutor@dp6.com.br'},mentees:[],progress:null,
  feedback:[{created_at:'2026-12-10T12:00:00Z',tutor_email:'tutor@dp6.com.br',message:'Revisar o acionador de teste.'}]
 }});
 try{
  await navigate(s.page,'tutoria');
  await s.page.getByText('Pessoa de teste',{exact:true}).waitFor();
  assert(await s.page.getByText('Tutor de teste',{exact:true}).isVisible());
  await s.page.locator('.tutoring-stats dt').first().waitFor();
  assert.equal(await s.page.locator('.tutoring-stats dt').count(),4);
  assert(await s.page.getByText('Revisar o acionador de teste.',{exact:true}).isVisible());
  assert(await s.page.getByRole('button',{name:'Compartilhar meu resumo com o tutor'}).isVisible());
  assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});

test('shared exam gives the tutor a chart and concrete recommendations without exposing them to a pupil',async()=>{
 const examTopics=[{topic:'consent',correct:1,total:3},{topic:'ga4',correct:2,total:2}];
 const progress={bankVersion:'3',answered:5,attempts:5,correct:3,tasksCompleted:0,examTopics};
 for(const isTutor of [true,false]){
  const s=await open({viewport:{width:320,height:680},tutoring:{
    user:{name:'Pessoa fictícia',email:'demo@dp6.com.br',isTutor},tutor:null,feedback:[],
    capabilities:{examTopicSummary:true},mentees:isTutor?[{name:'Aluno fictício',email:'aluno@dp6.com.br',summary:progress}]:[],
    progress:isTutor?null:{summary:progress,sharedAt:'2026-12-15T12:00:00Z'}
  }});
  try{
   await navigate(s.page,'tutoria');
   await s.page.getByText('Pessoa fictícia',{exact:true}).waitFor();
   if(isTutor){
    await s.page.getByText('60% · 3 de 5 acertos · 2 erros',{exact:true}).waitFor();
    assert.equal(await s.page.locator('.tutoring-exam-ring svg').count(),1);
    assert.equal(await s.page.locator('.tutoring-exam-bars meter').count(),2);
    const details=s.page.locator('.tutoring-exam-details'), disclosure=details.locator('summary');
    assert.equal(await disclosure.innerText(),'Acertos por tema');
    assert.equal(await details.locator('meter').first().isVisible(),false);
    assert(await s.page.locator('.tutoring-exam-suggestions').isVisible());
    assert(await s.page.locator('.tutoring-exam-ring').evaluate(node=>node.getBoundingClientRect().width>=96));
    await disclosure.focus();await s.page.keyboard.press('Enter');
    assert(await details.locator('meter').first().isVisible());
    await s.page.getByRole('button',{name:'Atualizar tutoria'}).click();
    await s.page.getByText('Tutoria atualizada.').waitFor();
    assert(await details.locator('meter').first().isVisible());
    await disclosure.focus();await s.page.keyboard.press('Space');
    assert.equal(await details.locator('meter').first().isVisible(),false);
    assert(await s.page.locator('.tutoring-exam-suggestions').isVisible());
    assert.match(await text(s.page,'.tutoring-exam-recommendations'),/revogação de consentimento/);
    assert.doesNotMatch(await text(s.page,'.tutoring-exam-recommendations'),/GA4/);
    assert(await s.page.getByRole('button',{name:'Enviar orientação'}).isVisible());
   }else assert.equal(await s.page.locator('.tutoring-exam').count(),0);
   assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   assert.deepEqual(s.errors,[]);
  }finally{await s.context.close()}
 }
});
test('student shares only aggregate exam totals when the Control announces support',async()=>{
 for(const supports of [true,false]){
  const s=await open({tutoring:{user:{name:'Pupilo fictício',email:'pupilo@dp6.com.br',isTutor:false},
   capabilities:supports?{examTopicSummary:true}:undefined,tutor:null,feedback:[],progress:null,mentees:[]}});
  let body;
  try{
   await s.context.route(origin+'/api/learning/progress',async route=>{body=route.request().postDataJSON();await route.fulfill({json:{sharedAt:'2026-12-15T12:00:00Z'}});});
   await s.page.evaluate(()=>{
    const c=window.TagLabLearning,state=c.hydrate(null),q=c.questions[0];
    state.session={kind:'simulado'};
    c.recordResult(state,c.grade({[q.id]:q.correct},[q.id]),'2026-12-15T12:00:00Z');
    localStorage.setItem('taglab_learning_v2',JSON.stringify(state));
    window.dispatchEvent(new Event('taglab:content-ready'));
   });
   await navigate(s.page,'tutoria');
   await s.page.getByRole('button',{name:'Compartilhar meu resumo com o tutor'}).click();
   await s.page.getByText('Resumo compartilhado. O tutor já pode consultá-lo.').waitFor();
   assert.deepEqual(Object.keys(body).sort(),['answered','attempts','bankVersion','correct',...(supports?['examTopics']:[]),'tasksCompleted'].sort());
   if(supports)assert.deepEqual(body.examTopics.map(row=>Object.keys(row).sort()),[['correct','topic','total']]);
   assert.deepEqual(s.errors,[]);
  }finally{await s.context.close()}
 }
});

test('the tutor sees the weighted 15-day report and a review date without a calendar action',async()=>{
 const s=await open({viewport:{width:320,height:680},tutoring:{
  user:{name:'Tutor fictício',email:'tutor@dp6.com.br',isTutor:true},tutor:null,feedback:[],progress:null,
  capabilities:{examWindowSummary:true},mentees:[{name:'Aluno fictício',email:'aluno@dp6.com.br',shared_at:'2026-12-15T15:00:00Z',
  summary:{bankVersion:'3',answered:13,attempts:13,correct:10,tasksCompleted:0,examWindow:{start:'2026-12-01',end:'2026-12-15',topics:[{topic:'consent',correct:10,total:13}]}}}]
 }});
 try{
  await navigate(s.page,'tutoria');
  await s.page.getByText('Desempenho nos últimos 15 dias').waitFor();
  assert.match(await text(s.page,'.tutoring-exam-ring'),/77%/);
  assert.match(await text(s.page,'.tutoring-alignment'),/30\/12\/2026/);
  assert.equal(await s.page.locator('.tutoring-alignment a,.tutoring-alignment button').count(),0);
  assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});

test('tutoring sync shares results and guidance across open sessions without losing drafts',async()=>{
 const pupilEmail='pupilo@dp6.com.br', tutorEmail='tutor@dp6.com.br';
 const pupilUser={name:'Pupilo do teste',email:pupilEmail,isTutor:false};
 const tutorUser={name:'Tutor do teste',email:tutorEmail,isTutor:true};
 let summary=null,postedSummary=null,feedback=[],checks=0,unavailable=false,expired=false;
 const pupil=await open(), tutor=await open();
 try{
  await pupil.context.route('**/api/learning/**',route=>{
   const op=route.request().url().split('/').at(-1);
   if(op==='progress'){
    postedSummary=route.request().postDataJSON();summary=publishedSummary(postedSummary);
    return route.fulfill({json:{ok:true}});
   }
   if(op==='me'){
    checks++;
    if(expired)return route.fulfill({status:401,json:{error:'Sessão expirada'}});
    if(unavailable)return route.fulfill({status:503,json:{error:'Indisponível'}});
    return route.fulfill({json:{user:pupilUser,tutor:tutorUser,capabilities:{examWindowSummary:true},feedback,mentees:[],progress:summary?{summary}:null}});
   }
   return route.continue();
  });
  await tutor.context.route('**/api/learning/**',route=>{
   const op=route.request().url().split('/').at(-1);
   if(op==='feedback'){
    feedback=[{created_at:'2026-12-15T15:00:00Z',tutor_email:tutorEmail,message:route.request().postDataJSON().message}];
    return route.fulfill({json:{ok:true}});
   }
   if(op==='me')return route.fulfill({json:{user:tutorUser,tutor:null,capabilities:{examWindowSummary:true},feedback:[],progress:null,mentees:[{...pupilUser,summary}]}});
   return route.continue();
  });
  // Use a foreground-state mock so both independent sessions can be exercised headlessly.
  for(const s of [pupil,tutor]){
   await s.context.addInitScript(()=>Object.defineProperty(document,'visibilityState',{get:()=> 'visible'}));
   await s.page.clock.install();
   s.page.setDefaultTimeout(7000);
   await s.page.goto(origin+'/?sync-test=1');
   await navigate(s.page,'tutoria');
   await s.page.getByRole('button',{name:'Atualizar tutoria'}).waitFor();
  }
  const draft=tutor.page.getByRole('textbox',{name:'Orientação e próxima prática'});
  await draft.fill('Revisar o relatório de eventos.');
  await completeSimulation(pupil.page);
  await pupil.page.locator('#site-navigation [data-tab="tutoria"]').click();
  await pupil.page.getByRole('button',{name:'Compartilhar meu resumo com o tutor'}).click();
  await pupil.page.getByText('Resumo compartilhado. O tutor já pode consultá-lo.').waitFor();
  assert.deepEqual(Object.keys(postedSummary).sort(),['answered','attempts','bankVersion','correct','examDays','tasksCompleted'].sort());
  assert.deepEqual(postedSummary.examDays.flatMap(day=>day.topics),[['consent',2,10]]);
  assert.equal(postedSummary.answered,10);assert.equal(postedSummary.correct,2);
  await tutor.page.clock.fastForward(20000);
  assert.equal(await tutor.page.getByText('2 de 10 acertos · 8 erros').count(),0);
  assert.equal(await draft.inputValue(),'Revisar o relatório de eventos.');
  await draft.blur();
  await tutor.page.clock.fastForward(20000);
  await tutor.page.getByText('2 de 10 acertos · 8 erros').waitFor();
  assert.equal(await draft.inputValue(),'Revisar o relatório de eventos.');
  await tutor.page.locator('.tutoring-exam-details summary').click();
  assert.match(await text(tutor.page,'.tutoring-exam-bars'),/20% · 2\/10 acertos/);
  assert.equal(await pupil.page.locator('.tutoring-exam-recommendations').count(),0);
  await tutor.page.getByRole('button',{name:'Enviar orientação'}).click();
  await tutor.page.getByText('Orientação registrada e disponível para o aluno.').waitFor();
  const guidance=pupil.page.getByText('Revisar o relatório de eventos.',{exact:true});
  unavailable=true;
  const failed=pupil.page.waitForResponse(r=>r.url().endsWith('/api/learning/me')&&r.status()===503);
  await pupil.page.clock.fastForward(20000);
  await failed;
  assert(await pupil.page.getByRole('heading',{name:'Minha tutoria'}).isVisible());
  assert.equal(await guidance.count(),0);
  await navigate(pupil.page,'guia');
  const beforeAway=checks;
  unavailable=false;
  await pupil.page.clock.fastForward(60000);
  assert.equal(checks,beforeAway);
  await navigate(pupil.page,'tutoria');
  await pupil.page.clock.fastForward(20000);
  await guidance.waitFor();
  expired=true;
  await pupil.page.clock.fastForward(20000);
  await pupil.page.getByText('Sua sessão expirou. Entre com sua conta DP6 novamente.').waitFor();
  assert.equal(await guidance.count(),0);
  assert.deepEqual([...pupil.errors,...tutor.errors],[]);
 }finally{await pupil.context.close();await tutor.context.close()}
});

test('assigned tutoring exam announces automatic delivery, submits only scores, and handles retry',async()=>{
 const demoId='bb5117c0-49d3-4bcc-a399-ccbf73fae15c';
 const s=await open({viewport:{width:400,height:780},tutoring:{
  user:{name:'Pupilo fictício',email:'pupilo@dp6.com.br',isTutor:false},tutor:null,feedback:[],progress:null,mentees:[],capabilities:{assignedExam:true},
 }});
 try{
  s.page.setDefaultTimeout(7500);
  let submits=[];
  await s.context.route(origin+'/api/learning/exams',route=>route.fulfill({json:{today:'2026-12-30',items:[{id:demoId,topic:'consent',questionCount:3,dueOn:'2026-12-30'}]}}));
  await s.context.route(origin+'/api/learning/submit-exam',route=>{
   submits.push(route.request().postDataJSON());
   return submits.length===1?route.fulfill({status:503,json:{error:'Falha temporária'}}):route.fulfill({json:{submittedAt:'2026-12-30T16:00:00Z'}});
  });
  await navigate(s.page,'tutoria');
  await s.page.getByRole('button',{name:'Atualizar tutoria'}).click();
  await s.page.getByText(/envia automaticamente o resultado por tema/).waitFor();
  await s.page.getByRole('button',{name:'Abrir prova solicitada'}).click();
  for(let i=0;i<3;i++){
   await s.page.locator('#learning-session-container .quiz-option input[type=radio]').first().check();
   if(i<2)await s.page.locator('#learning-question-next').click();
  }
  await s.page.locator('#learning-grade').click();
  await s.page.getByText(/ainda não entregue/).waitFor();
  await s.page.getByRole('button',{name:'Tentar enviar resultado'}).click();
  await s.page.getByText('Resultado entregue ao tutor.').waitFor();
  assert.equal(submits.length,2);assert.deepEqual(submits[0],submits[1]);
  assert.deepEqual(Object.keys(submits[0]).sort(),['id','topics']);
  assert.equal(submits[0].id,demoId);
  assert.deepEqual(Object.keys(submits[0].topics[0]).sort(),['correct','topic','total']);
  assert.equal(submits[0].topics[0].total,3);
  assert.deepEqual(s.errors,[]);
 }finally{await s.context.close()}
});

test('zero, unassessed topics and legacy absence are distinct in the tutor charts',async()=>{
 const cases=[
  {summary:{examWindow:{start:'2026-12-02',end:'2026-12-16',topics:[{topic:'consent',correct:0,total:3}]}},expected:/0% · 0\/3 acertos/,meters:1,rings:1},
  {summary:{answered:3,attempts:3,correct:1,tasksCompleted:0},expected:/resumo legado ou incompleto/,meters:0,rings:0},
  {summary:{examWindow:{start:'2026-12-02',end:'2026-12-16',topics:[]}},expected:/Sem questões avaliadas/,meters:0,rings:0},
 ];
 for(const sample of cases){
  const s=await open({viewport:{width:320,height:680},tutoring:{user:{name:'Tutor fictício',email:'tutor@dp6.com.br',isTutor:true},tutor:null,feedback:[],progress:null,mentees:[{name:'Pupilo fictício',email:'pupilo@dp6.com.br',summary:sample.summary}]}});
  try{
   await navigate(s.page,'tutoria');await s.page.getByRole('heading',{name:'Meus alunos'}).waitFor();
   if(sample.meters)await s.page.locator('.tutoring-exam-details summary').click();
   assert.match(await text(s.page,'.tutoring-exam'),sample.expected);
   assert.equal(await s.page.locator('.tutoring-exam-bars meter').count(),sample.meters);
   assert.equal(await s.page.locator('.tutoring-exam-ring svg').count(),sample.rings);
   if(sample.meters){const absent=s.page.locator('.tutoring-exam-unassessed');assert(await absent.count()>0);assert.equal(await absent.locator('meter').count(),0);assert.doesNotMatch((await absent.allTextContents()).join(' '),/0%/)}
   else assert.doesNotMatch(await text(s.page,'.tutoring-exam'),/0%/);
   assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(s.errors,[]);
  }finally{await s.context.close()}
 }
});

test('assigned result has its own tutor chart and single automatic delivery without changing the voluntary report',async()=>{
 const id='bb5117c0-49d3-4bcc-a399-ccbf73fae15c',pupilEmail='assigned-pupil@dp6.com.br';
 const pupilUser={name:'Pupilo fictício da prova',email:pupilEmail,isTutor:false},tutorUser={name:'Tutor fictício da prova',email:'assigned-tutor@dp6.com.br',isTutor:true};
 const voluntary=publishedSummary({bankVersion:'3',answered:5,attempts:5,correct:2,tasksCompleted:0,examDays:[{day:'2026-12-16',topics:[['ga4',2,5]]}]});
 const original=structuredClone(voluntary),posts=[];let saved=null,storedResults=0,progressPosts=0;
 const request={id,topic:'consent',questionCount:3,dueOn:'2026-12-16',baseline:null};
 const handler=role=>route=>{
  const op=route.request().url().split('/').at(-1),result=saved?{result:saved.topics,submittedAt:'2026-12-16T15:00:00Z'}:{result:null,submittedAt:null};
  if(op==='me')return route.fulfill({json:{user:role==='pupil'?pupilUser:role==='tutor'?tutorUser:{name:'Outro tutor fictício',email:'outside@dp6.com.br',isTutor:true},tutor:role==='pupil'?tutorUser:null,feedback:[],capabilities:{assignedExam:true,examWindowSummary:true},progress:role==='pupil'?{summary:voluntary}:null,mentees:role==='tutor'?[{...pupilUser,summary:voluntary}]:[]}});
  if(op==='exams')return route.fulfill({json:{today:'2026-12-16',items:role==='pupil'?[{...request,...result}]:[]}});
  if(op==='tutor-exams')return route.fulfill({json:{today:'2026-12-16',items:role==='tutor'?[{...request,...result,learnerEmail:pupilEmail}]:[]}});
  if(op==='progress'){progressPosts++;return route.fulfill({status:400,json:{error:'A prova não deve enviar o resumo voluntário.'}})}
  if(op==='submit-exam'){
   const body=route.request().postDataJSON();posts.push(body);
   if(role!=='pupil'||body.id!==id)return route.fulfill({status:404,json:{error:'Prova indisponível'}});
   if(!saved){saved=structuredClone(body);storedResults++}
   return route.fulfill({json:{submittedAt:'2026-12-16T15:00:00Z'}});
  }
  return route.fulfill({status:404,json:{error:'Endpoint não encontrado.'}});
 };
 const pupil=await open({apiHandler:handler('pupil'),foreground:true,clock:true}),tutor=await open({apiHandler:handler('tutor'),foreground:true,clock:true}),outsider=await open({apiHandler:handler('outsider'),foreground:true,clock:true});
 try{
  for(const s of [pupil,tutor,outsider])await navigate(s.page,'tutoria');
  await pupil.page.getByText(/envia automaticamente o resultado por tema/).waitFor();
  assert.equal(posts.length,0);
  const pupilCard=pupil.page.locator('.tutoring-assigned-exam[data-exam-id="'+id+'"]');
  assert(await pupilCard.getByRole('button',{name:'Abrir prova solicitada'}).isVisible());
  await pupilCard.getByRole('button',{name:'Abrir prova solicitada'}).click();
  for(let i=0;i<3;i++){await answerCurrent(pupil.page,false);if(i<2)await pupil.page.locator('#learning-question-next').click()}
  await pupil.page.locator('#learning-grade').click();await pupil.page.getByText('Resultado entregue ao tutor.').waitFor();
  assert.equal(posts.length,1);assert.deepEqual(posts[0],{id,topics:[{topic:'consent',correct:0,total:3}]});
  assert.equal(await pupil.page.evaluate(()=>TagLabLearning.recentExamDays(TagLabStorage.readJSON('taglab_learning_v2').history).length),0);
  await tutor.page.clock.fastForward(20000);
  const tutorCard=tutor.page.locator('.tutoring-assigned-exam[data-exam-id="'+id+'"]');
  await tutorCard.getByText('Resultado da prova solicitada').waitFor();
  assert.match(await tutorCard.innerText(),/0 de 3 acertos · 3 erros/);
  assert.equal(await tutorCard.locator('meter').isVisible(),false);
  await tutorCard.locator('.tutoring-exam-details summary').click();
  assert.match(await tutorCard.innerText(),/0% · 0\/3 acertos/);
  assert.equal(await tutorCard.locator('.tutoring-exam-ring svg').count(),1);assert.equal(await tutorCard.locator('.tutoring-exam-bars meter').count(),1);
  const voluntaryChart=tutor.page.locator('.tutoring-team > article > .tutoring-exam');
  await voluntaryChart.locator('.tutoring-exam-details summary').click();
  assert.match(await voluntaryChart.innerText(),/40% · 2\/5 acertos/);assert.deepEqual(voluntary,original);assert.equal(progressPosts,0);
  const receipt=await pupil.page.evaluate(async body=>{const r=await fetch('/api/learning/submit-exam',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}},posts[0]);
  assert.equal(receipt.status,200);assert.deepEqual(posts[1],posts[0]);assert.equal(storedResults,1);
  await tutor.page.clock.fastForward(20000);assert.equal(await tutor.page.locator('.tutoring-assigned-exam[data-exam-id="'+id+'"]').count(),1);
  assert.equal(await outsider.page.locator('.tutoring-assigned-exam,.tutoring-exam-ring').count(),0);
  assert.equal(await pupil.page.locator('.tutoring-exam-recommendations').count(),0);
  assert.deepEqual([...pupil.errors,...tutor.errors,...outsider.errors],[]);
 }finally{await pupil.context.close();await tutor.context.close();await outsider.context.close()}
});

test('without migration capability neither role requests or displays assigned exams',async()=>{
 for(const isTutor of [true,false]){
  let examReads=0;
  const s=await open({apiHandler:route=>{
   const op=route.request().url().split('/').at(-1);
   if(op!=='me'){examReads++;return route.fulfill({status:503,json:{error:'Migração indisponível'}})}
   return route.fulfill({json:{user:{name:'Pessoa fictícia',email:'migration@dp6.com.br',isTutor},tutor:null,mentees:isTutor?[{name:'Pupilo fictício',email:'pupilo@dp6.com.br',summary:null}]:[],feedback:[],progress:null,capabilities:{assignedExam:false}}});
  }});
  try{await navigate(s.page,'tutoria');await s.page.getByText('Pessoa fictícia',{exact:true}).waitFor();assert.equal(await s.page.locator('.tutoring-assigned-exam').count(),0);assert.equal(await s.page.getByRole('button',{name:'Solicitar prova ao pupilo'}).count(),0);assert.equal(examReads,0);assert.deepEqual(s.errors,[])}finally{await s.context.close()}
 }
});
