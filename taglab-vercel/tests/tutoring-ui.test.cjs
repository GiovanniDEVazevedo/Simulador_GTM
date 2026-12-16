const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const core=require('../public/learning-core.js');
async function setup({loggedIn=true,tutor=false,failFeedback=false,offline=false,delayedContent=false,capabilities,sharedSummary=null,assignedExams=[]}={}){
 const nodes=new Map(),calls=[],navigation=[],state=core.hydrate(null),question=core.questions[0];state.stats[question.id]={attempts:2,correct:1,lastCorrect:true};state.tasks[core.tasks[0].id]=true;
 let stored=JSON.stringify(state);const dashboard={user:{name:'Aluno DP6',email:'self@dp6.com.br',isTutor:tutor},capabilities,tutor:{name:'Tutor responsável',email:'tutor@dp6.com.br'},mentees:tutor?[{email:'mentee@dp6.com.br',name:'Aluno atribuído',summary:sharedSummary}]:[],progress:null,feedback:[{tutor_email:'tutor@dp6.com.br',created_at:'2026-11-26T12:00:00Z',message:'<img src=x onerror=alert(1)> é texto, não HTML.'}]};
 class Node{constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.attrs={};this.textContent=''}set id(v){nodes.set('#'+v,this)}append(...children){this.children.push(...children)}replaceChildren(){this.children=[]}focus(){this.focused=true}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,f){this.listeners[k]=f}}
 const root=new Node('div'),account=new Node('button');nodes.set('#tutoring-account',root);nodes.set('#account-open',account);
 nodes.set('#tutoria',new Node('section'));nodes.get('#tutoria').hidden=false;
 const fetcher=async(url,options)=>{calls.push({url,options});if(offline)throw Error('offline');if(!loggedIn)return Response.json({error:'Entre com DP6.'},{status:401});if(url.endsWith('/feedback')&&failFeedback)return Response.json({error:'Vínculo alterado; você não acompanha esse aluno.'},{status:403});if(url.endsWith('/me'))return Response.json(dashboard);if(url.endsWith('/exams')||url.endsWith('/tutor-exams'))return Response.json({today:'2026-12-16',items:url.endsWith('/tutor-exams')?assignedExams:assignedExams.filter(item=>!item.learnerEmail||item.learnerEmail===dashboard.user.email)});if(url.endsWith('/progress')){dashboard.progress={summary:JSON.parse(options.body),sharedAt:'2026-11-26T12:00:00Z'};return Response.json({sharedAt:dashboard.progress.sharedAt})}if(url.endsWith('/logout')){loggedIn=false;return Response.json({loggedOut:true})}return Response.json({saved:true})};
 const dataLayer=[],events={};
 const mockWindow={TagLabLearning:delayedContent?undefined:core,TagLabQuestionBank:core.bank,TagLabStorage:{readJSON:()=>JSON.parse(stored)},TagLab:{navigate:tab=>navigation.push(tab)},dataLayer,addEventListener:(name,handler)=>{events[name]=handler}};
 const readyContent=()=>{mockWindow.TagLabLearning=core;events['taglab:content-ready']?.()};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/tutoring-lab.js'),'utf8'),{document:{visibilityState:'hidden',querySelector:s=>nodes.get(s),createElement:t=>new Node(t),createElementNS:(ns,t)=>new Node(t)},window:mockWindow,fetch:fetcher,AbortSignal,TextEncoder,console});
 const settle=async()=>{await new Promise(setImmediate);await new Promise(setImmediate)};await settle();const walk=n=>[n,...n.children.flatMap(walk)],text=()=>walk(root).map(n=>n.textContent).join(' '),find=(tag,text)=>walk(root).find(n=>n.tag===tag&&(!text||n.textContent===text));
 return{root,calls,navigation,account,settle,text,find,nodes,dataLayer,stored,readyContent,all:()=>walk(root),getState:()=>JSON.parse(stored),setState:value=>{stored=JSON.stringify(value)},events};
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

test('compartilhar lê os temas atuais mesmo usando o botão criado antes do simulado',async()=>{
 const s=await setup({capabilities:{examWindowSummary:true}}),share=s.find('button','Compartilhar meu resumo com o tutor');
 const state=s.getState(),questions=core.questions.filter(q=>q.topic==='consent').slice(0,3),ids=questions.map(q=>q.id);
 state.session={kind:'simulado'};core.recordResult(state,core.grade(Object.fromEntries(questions.map(q=>[q.id,q.correct])),ids),new Date().toISOString());s.setState(state);
 await share.listeners.click();
 const payload=JSON.parse(s.calls.find(c=>c.url.endsWith('/progress')).options.body);
 assert.deepEqual(payload.examDays[0].topics,[['consent',3,3]]);assert.equal(payload.attempts,5);
 assert.deepEqual(Object.keys(payload).sort(),['answered','attempts','bankVersion','correct','tasksCompleted','examDays'].sort());
});

test('voltar à tutoria atualiza só o progresso local e preserva o formulário e a sessão',async()=>{
 const s=await setup({tutor:true}),input=s.find('textarea'),form=s.find('form');input.value='Rascunho preservado';input.listeners.input();
 const before=s.calls.length,state=s.getState(),q=core.questions[0];state.session={kind:'simulado'};core.recordResult(state,core.grade({[q.id]:q.correct},[q.id]),new Date().toISOString());s.setState(state);
 s.events['taglab:navigate']({detail:'tutoria'});
 assert.equal(s.find('textarea'),input);assert.equal(s.find('form'),form);assert.equal(input.value,'Rascunho preservado');assert.equal(s.calls.length,before);
 assert(s.all().some(n=>n.tag==='dd'&&n.textContent==='3'));assert.match(s.text(),/self@dp6.com.br/);
});

test('zero acertos é medido; temas não avaliados não recebem zero ou medidor',async()=>{
 const s=await setup({tutor:true,sharedSummary:{examWindow:{start:'2026-12-02',end:'2026-12-16',topics:[{topic:'consent',correct:0,total:3}]}}});
 assert.match(s.text(),/0% · 0\/3 acertos/);assert.match(s.text(),/Não avaliado neste envio/);
 const meters=s.all().filter(n=>n.tag==='meter');assert.equal(meters.length,1);assert.equal(meters[0].value,0);assert.equal(meters[0].max,3);assert.equal(s.all().filter(n=>n.tag==='svg').length,1);
});

test('resumo legado e período vazio ficam sem percentual inventado',async()=>{
 for(const [sharedSummary,expected] of [[{answered:3,correct:1,attempts:3},/resumo legado ou incompleto/],[{examWindow:{start:'2026-12-02',end:'2026-12-16',topics:[]}},/Sem questões avaliadas/]]){
  const s=await setup({tutor:true,sharedSummary});assert.match(s.text(),expected);assert(!s.text().includes('0%'));assert.equal(s.all().filter(n=>n.tag==='meter'||n.tag==='svg').length,0);
 }
});

test('prova solicitada usa result no seu cartão sem alterar o resumo voluntário',async()=>{
 const sharedSummary={examWindow:{start:'2026-12-02',end:'2026-12-16',topics:[{topic:'consent',correct:2,total:5}]}};
 const item={id:'bb5117c0-49d3-4bcc-a399-ccbf73fae15c',learnerEmail:'mentee@dp6.com.br',topic:'consent',questionCount:3,dueOn:'2026-12-16',submittedAt:'2026-12-16T15:00:00Z',result:[{topic:'consent',correct:0,total:3}]};
 const before=JSON.stringify(sharedSummary),s=await setup({tutor:true,capabilities:{assignedExam:true},sharedSummary,assignedExams:[item,{...item,id:'other-exam',learnerEmail:'other@dp6.com.br'}]});
 assert.match(s.text(),/Resultado da prova solicitada/);assert.match(s.text(),/40% · 2\/5 acertos/);assert.match(s.text(),/0% · 0\/3 acertos/);assert.equal(s.all().filter(n=>n.tag==='svg').length,2);
 assert.equal(s.all().filter(n=>n.attrs['data-exam-id']).length,1);assert.equal(JSON.stringify(sharedSummary),before);assert(!s.calls.some(c=>c.url.endsWith('/progress')));
});

test('sem a capacidade da migração não consulta nem mostra provas e não vaza recomendações ao pupilo',async()=>{
 const item={id:'demo',topic:'consent',questionCount:3,dueOn:'2026-12-16',result:[{topic:'consent',correct:0,total:3}],submittedAt:'2026-12-16T15:00:00Z'};
 const blocked=await setup({tutor:true,capabilities:{assignedExam:false},assignedExams:[{...item,learnerEmail:'mentee@dp6.com.br'}]});
 assert(!blocked.calls.some(c=>c.url.endsWith('/exams')||c.url.endsWith('/tutor-exams')));assert(!blocked.text().includes('Resultado da prova solicitada'));
 const pupil=await setup({capabilities:{assignedExam:true},assignedExams:[item]});assert(!pupil.text().includes('Sugestões para o tutor revisar'));assert.equal(pupil.all().filter(n=>n.tag==='svg').length,0);
});
