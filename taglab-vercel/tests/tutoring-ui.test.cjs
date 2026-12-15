const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const core=require('../public/learning-core.js');
async function setup({loggedIn=true,tutor=false,failFeedback=false,offline=false,delayedContent=false}={}){
 const nodes=new Map(),calls=[],navigation=[],state=core.hydrate(null),question=core.questions[0];state.stats[question.id]={attempts:2,correct:1,lastCorrect:true};state.tasks[core.tasks[0].id]=true;
 const stored=JSON.stringify(state),dashboard={user:{name:'Aluno DP6',email:'self@dp6.com.br',isTutor:tutor},tutor:{name:'Tutor responsável',email:'tutor@dp6.com.br'},mentees:tutor?[{email:'mentee@dp6.com.br',name:'Aluno atribuído',summary:null}]:[],progress:null,feedback:[{tutor_email:'tutor@dp6.com.br',created_at:'2026-11-26T12:00:00Z',message:'<img src=x onerror=alert(1)> é texto, não HTML.'}]};
 class Node{constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.attrs={};this.textContent=''}set id(v){nodes.set('#'+v,this)}append(...children){this.children.push(...children)}replaceChildren(){this.children=[]}focus(){this.focused=true}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,f){this.listeners[k]=f}}
 const root=new Node('div'),account=new Node('button');nodes.set('#tutoring-account',root);nodes.set('#account-open',account);
 const fetcher=async(url,options)=>{calls.push({url,options});if(offline)throw Error('offline');if(!loggedIn)return Response.json({error:'Entre com DP6.'},{status:401});if(url.endsWith('/feedback')&&failFeedback)return Response.json({error:'Vínculo alterado; você não acompanha esse aluno.'},{status:403});if(url.endsWith('/me'))return Response.json(dashboard);if(url.endsWith('/progress')){dashboard.progress={summary:JSON.parse(options.body),sharedAt:'2026-11-26T12:00:00Z'};return Response.json({sharedAt:dashboard.progress.sharedAt})}if(url.endsWith('/logout')){loggedIn=false;return Response.json({loggedOut:true})}return Response.json({saved:true})};
 const dataLayer=[],events={};
 const mockWindow={TagLabLearning:delayedContent?undefined:core,TagLabStorage:{readJSON:()=>JSON.parse(stored)},TagLab:{navigate:tab=>navigation.push(tab)},dataLayer,addEventListener:(name,handler)=>{events[name]=handler}};
 const readyContent=()=>{mockWindow.TagLabLearning=core;events['taglab:content-ready']?.()};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/tutoring-lab.js'),'utf8'),{document:{querySelector:s=>nodes.get(s),createElement:t=>new Node(t)},window:mockWindow,fetch:fetcher,AbortSignal,console});
 const settle=async()=>{await new Promise(setImmediate);await new Promise(setImmediate)};await settle();const walk=n=>[n,...n.children.flatMap(walk)],text=()=>walk(root).map(n=>n.textContent).join(' '),find=(tag,text)=>walk(root).find(n=>n.tag===tag&&(!text||n.textContent===text));
 return{root,calls,navigation,account,settle,text,find,nodes,dataLayer,stored,readyContent};
}
test('sem sessão mostra entrada DP6 e mantém a prática disponível',async()=>{
 const s=await setup({loggedIn:false});assert(s.find('a','Entrar com DP6'));assert.match(s.text(),/Continue praticando sem conta/);assert(!s.text().includes('self@'));assert.equal(s.calls.length,1);await s.account.listeners.click();await s.settle();assert.deepEqual(s.navigation,['tutoria']);
});
test('aluno compartilha apenas contagens escolhidas, sem identidade ou payloads',async()=>{
 const s=await setup();assert.match(s.text(),/Tutor responsável/);assert(!s.text().includes('Meus alunos'));await s.find('button','Compartilhar meu resumo com o tutor').listeners.click();await s.settle();const call=s.calls.find(c=>c.url.endsWith('/progress')),body=JSON.parse(call.options.body);assert.deepEqual(Object.keys(body).sort(),['answered','attempts','bankVersion','correct','tasksCompleted'].sort());assert.equal(body.answered,1);assert.equal(body.attempts,2);assert.equal(body.correct,1);assert.equal(body.tasksCompleted,1);assert.equal(call.options.headers.Authorization,undefined);assert.match(s.nodes.get('#tutoring-status').textContent,/Resumo compartilhado/);assert.deepEqual(s.dataLayer,[]);
});
test('tutor vê alunos atribuídos e feedback é enviado ao servidor',async()=>{
 const s=await setup({tutor:true});assert.match(s.text(),/Aluno atribuído/);const input=s.find('textarea');input.value='Pratique a revogação de consentimento.';await s.find('form').listeners.submit({preventDefault(){}});await s.settle();const call=s.calls.find(c=>c.url.endsWith('/feedback'));assert.equal(JSON.parse(call.options.body).learnerEmail,'mentee@dp6.com.br');assert.match(s.nodes.get('#tutoring-status').textContent,/Orientação registrada/);assert.equal(s.find('img'),undefined);assert.match(s.text(),/<img/);
});
test('erro de permissão do feedback permanece visível após liberar os botões',async()=>{
 const s=await setup({tutor:true,failFeedback:true});s.find('textarea').value='Uma orientação válida.';await s.find('form').listeners.submit({preventDefault(){}});await s.settle();assert.match(s.nodes.get('#tutoring-status').textContent,/Vínculo alterado/);assert.equal(s.nodes.get('#tutoring-status').attrs.role,'alert');assert.equal(s.find('textarea').value,'Uma orientação válida.');
});
test('logout remove dados da tela e preserva o estudo local',async()=>{
 const s=await setup();await s.find('button','Sair da conta').listeners.click();await s.settle();assert(s.find('a','Entrar com DP6'));assert(!s.text().includes('self@'));assert.match(s.nodes.get('#tutoring-status').textContent,/saiu do TagLab/);assert(s.stored.includes('attempts'));
});
test('indisponibilidade da central é tratada sem interromper o laboratório',async()=>{
 const s=await setup({offline:true});assert(s.find('a','Entrar com DP6'));assert.equal(s.nodes.get('#tutoring-status').attrs.role,'alert');
});

test('quando a conta chega primeiro, o resumo aparece sem consultar a sessão de novo',async()=>{
 const s=await setup({delayedContent:true});
 assert(s.find('h4','Meu tutor'));
 assert(!s.find('button','Compartilhar meu resumo com o tutor'));
 assert.equal(s.calls.length,1);
 s.readyContent();
 assert(s.find('button','Compartilhar meu resumo com o tutor'));
 assert.equal(s.find('dl').children.length,4);
 assert.equal(s.calls.length,1);
});

test('tutor prioriza seus alunos e a atualização consulta o servidor sem navegar',async()=>{
 const s=await setup({tutor:true});
 assert(s.text().indexOf('Meus alunos')<s.text().indexOf('Meu tutor'));
 await s.find('button','Atualizar tutoria').listeners.click();
 assert.equal(s.calls.filter(call=>call.url.endsWith('/me')).length,2);
 assert.equal(s.nodes.get('#tutoring-refresh').focused,true);
 assert.match(s.nodes.get('#tutoring-status').textContent,/Tutoria atualizada/);
 assert.deepEqual(s.navigation,[]);
});
