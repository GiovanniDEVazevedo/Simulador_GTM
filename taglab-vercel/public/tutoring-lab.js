(function(){
 'use strict';
 const root=document.querySelector('#tutoring-account');
 if(!root)return;
 let data=null,busy=false,statusText='Conferindo sua sessão…',statusError=false;
 const drafts=new Map();
 let reportPanels=new Map(),previousReportPanels=new Map();
 let pupilExams=null,tutorExams=null;
 const ymd=key=>typeof key==='string'?key.split('-').reverse().join('/'):'';
 const future=key=>new Date(Date.parse(key+'T00:00:00Z')+15*86400000).toISOString().slice(0,10);
 const topicTitle=topic=>topic==='todos'?'Temas variados':window.TagLabQuestionBank?.topics?.find(t=>t.id===topic)?.label||topic;
 const SYNC_INTERVAL_MS=20000;
 let syncTimer=null,syncInFlight=false,foregroundLoads=0,requestVersion=0;
 const visible=()=>document.querySelector('#tutoria')?.hidden===false&&document.visibilityState==='visible'&&navigator.onLine!==false;
 function editing(){
  const field=document.activeElement;
  return field?.matches?.('textarea, select, input')&&root.contains(field);
 }
 async function readExams(next,previous=null){
  if(!next.capabilities?.assignedExam)return [null,null];
  const [own,team]=await Promise.allSettled([api('exams'),next.user.isTutor?api('tutor-exams'):Promise.resolve(null)]);
  const sameUser=previous?.user.email===next.user.email&&previous.user.isTutor===next.user.isTutor;
  const read=(result,fallback)=>result.status==='fulfilled'?result.value:
   sameUser&&![401,403].includes(result.reason?.status)?fallback:null;
  return [read(own,pupilExams),read(team,tutorExams)];
 }
 function applySnapshot(next,[own,team]){
  if(data?.user.email!==next?.user.email){drafts.clear();reportPanels.clear();previousReportPanels.clear();}
  data=next;pupilExams=own;tutorExams=team;
 }
 function clearAccount(){
  applySnapshot(null,[null,null]);
 }
 function scheduleSync(delay=SYNC_INTERVAL_MS){
  if(syncTimer!==null)window.clearTimeout(syncTimer);
  syncTimer=null;
  if(!visible())return;
  syncTimer=window.setTimeout(()=>{
   syncTimer=null;
   void syncTutoring();
   scheduleSync();
  },delay);
 }
 async function syncTutoring(){
  if(!visible()||!data||busy||foregroundLoads||syncInFlight||editing())return;
  syncInFlight=true;
  const version=requestVersion,previous=data;
  const current=()=>version===requestVersion&&!busy&&!foregroundLoads;
  try{
   const next=await api('me');
   if(!current()||!visible()||editing())return;
   const exams=await readExams(next,previous);
   if(!current()||!visible()||editing())return;
   if(JSON.stringify([next,...exams])===JSON.stringify([data,pupilExams,tutorExams]))return;
   const restoreRefreshFocus=document.activeElement?.id==='tutoring-refresh';
   applySnapshot(next,exams);
   render();
   if(restoreRefreshFocus)document.querySelector('#tutoring-refresh')?.focus();
  }catch(e){
   // Keep the last successful view on temporary failures. Never leave an expired session on screen.
   if(current()&&e.status===401){
    clearAccount();render();message('Sua sessão expirou. Entre com sua conta DP6 novamente.',true);
   }
  }finally{syncInFlight=false}
 }
 function examReport(item,{asTutor=false}={}){
  const block=el('section',undefined,'tutoring-feedback tutoring-assigned-exam');
  block.setAttribute('data-exam-id',item.id);
  block.append(el('strong',topicTitle(item.topic)+' · '+item.questionCount+' questões'),el('p','Dia combinado: '+ymd(item.dueOn)+(item.submittedAt?' · Resultado recebido':' · Aguardando resultado'),'muted'));
  if(!item.result)return block;
  const result=validatedTopics(item.result);
  if(!result){block.append(el('p','Resultado por tema indisponível. Nenhum percentual foi calculado.','muted'));return block;}
  if(asTutor){
   block.append(renderExam({examTopics:item.result},{title:'Resultado da prova solicitada',reportKey:'assigned:'+item.id,baseline:item.baseline??[]}));
   return block;
  }
  const list=el('ul'),best=[...result].sort((a,b)=>b.correct-a.correct)[0],
    needs=[...result].sort((a,b)=>(b.total-b.correct)-(a.total-a.correct))[0];
  const emphasis=[best?.correct?'Mais acertos: '+topicTitle(best.topic):'',needs&&needs.total-needs.correct?'Mais erros: '+topicTitle(needs.topic):''].filter(Boolean);
  if(emphasis.length)block.append(el('p',emphasis.join(' · ')));
  for(const r of result){
    const base=item.baseline?.find(t=>t.topic===r.topic);
    const comparison=base&&base.total>=3&&r.total>=3?' · antes: '+base.correct+'/'+base.total+' ('+Math.round(100*base.correct/base.total)+'%)':' · sem amostra suficiente para comparar';
    list.append(el('li',topicTitle(r.topic)+': '+r.correct+'/'+r.total+' acertos ('+Math.round(100*r.correct/r.total)+'%)'+comparison));
  }
  block.append(list,el('p','Comparação de prática, não prova de domínio. As questões e dificuldades podem ser diferentes.','muted'));
  return block;
 }
 function renderTutorExams(card,p){
  if(!data?.capabilities?.assignedExam||!tutorExams)return;
  const items=tutorExams.items.filter(item=>item.learnerEmail===p.email);
  for(const item of items)card.append(examReport(item,{asTutor:true}));
  if(items.some(item=>!item.submittedAt))return;
  const form=el('form'),topic=el('select'),count=el('select'),due=el('input');
  due.type='date';due.required=true;due.min=tutorExams.today;due.value=future(tutorExams.today);
  for(const [id,label] of [['todos','Temas variados'],...(window.TagLabQuestionBank?.topics||[]).map(t=>[t.id,t.label])]){const option=el('option',label);option.value=id;topic.append(option);}
  for(const n of [3,5,10]){const option=el('option',String(n));option.value=String(n);count.append(option);}count.value='5';
  for(const [name,field] of [['Tema da prova',topic],['Quantidade de questões',count],['Dia da prova',due]]){const label=el('label',name);label.append(field);form.append(label);}
  const submit=el('button','Solicitar prova ao pupilo');submit.type='submit';submit.disabled=busy;form.append(submit);
  form.addEventListener('submit',async e=>{e.preventDefault();await mutate('request-exam',{learnerEmail:p.email,topic:topic.value,questionCount:Number(count.value),dueOn:due.value},'Prova solicitada. O pupilo pode consultá-la em Minha Tutoria.');});
  card.append(form);
 }
 function renderPupilExams(){
  if(!data?.capabilities?.assignedExam||!pupilExams?.items.length)return;
  const section=el('section',undefined,'tutoring-card');
  section.append(el('h4','Provas solicitadas pelo tutor'));
  for(const item of pupilExams.items){
   const card=examReport(item);
   if(!item.submittedAt){
    card.append(el('p','Ao finalizar esta prova, o TagLab envia automaticamente o resultado por tema ao tutor vinculado. Respostas individuais não são enviadas.'));
    if(item.dueOn<=pupilExams.today)card.append(button('Abrir prova solicitada',()=>{
      const problem=window.TagLabAssignedExam?.open(item);
      if(problem===undefined)message('Aguarde o banco de questões terminar de carregar.',true);
      else if(problem)message(problem,true);
    }));
    else card.append(el('p','Disponível no dia combinado.','muted'));
   }
   section.append(card);
  }
  root.append(section);
 }

 const el=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};
 const date=value=>new Date(value).toLocaleString('pt-BR');
 function button(text,action,secondary=false){const n=el('button',text,secondary?'secondary':'');n.type='button';n.disabled=busy;n.addEventListener('click',action);return n}
 function link(text,url){const a=el('a',text,'tutoring-link');a.href=url;return a}
 function message(text,error=false){statusText=text;statusError=error;const n=document.querySelector('#tutoring-status');if(n){n.textContent=text;n.setAttribute('role',error?'alert':'status');n.className='tutoring-status'+(error?' is-error':'')}}
 async function api(path,input){const r=await fetch('/api/learning/'+path,{method:input?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(15000)});let body;try{body=await r.json()}catch{throw Error('Esta hospedagem ainda não está configurada para o login. O laboratório continua disponível.')}if(!r.ok)throw Object.assign(Error(body.error||'Não foi possível abrir a tutoria.'),{status:r.status});return body}
 function summary(){
  const c=window.TagLabLearning,s=window.TagLabStorage;if(!c||!s)return null;
  const state=c.hydrate(s.readJSON('taglab_learning_v2',null)),p=c.progress(state);
  const latest=state.history.find(entry=>entry.kind==='simulado');
  const examTopics=latest?.examTopics;
  const base={bankVersion:String(c.bank.version),answered:p.seen,attempts:p.attempts,correct:p.correct,tasksCompleted:c.tasks.filter(t=>state.tasks[t.id]).length};
  if(data?.capabilities?.examWindowSummary){
    const examDays=c.recentExamDays(state.history);
    if(examDays.length&&new TextEncoder().encode(JSON.stringify({...base,examDays})).length<=8000)return {...base,examDays};
    return base;
  }
  return data?.capabilities?.examTopicSummary&&examTopics?.length?{...base,examTopics}:base;
 }
 function progressText(p){return p?`${p.answered} questões praticadas · ${p.correct} acertos em ${p.attempts} respostas · ${p.tasksCompleted} atividades marcadas · banco ${p.bankVersion}`:'Nenhum resumo compartilhado.'}
 const nextPractice={
  gtm:'Revise o Data Layer e os acionadores no Preview. Depois, peça pra identificar por que uma tag não disparou num cenário diferente.',
  ga4:'Pratique um evento de e-commerce. Depois, peça pra distinguir o evento no Data Layer da confirmação no destino.',
  gtg:'Pratique o diagnóstico no cenário de gateway. Depois, peça pra explicar por que um HTTP 200 na CDN não comprova recebimento no GA4.',
  consent:'Pratique a revogação de consentimento. Daqui a alguns dias, peça pra diagnosticar outro caso com uma sequência de eventos diferente.',
  upd:'Revise o mapeamento UPD/EC com dados fictícios. Depois, peça pra identificar um campo mapeado incorretamente num novo exercício.',
  offline:'Pratique uma conversão de lead fictícia. Depois, peça pra identificar quais dados ligam uma nova venda ao clique.',
  'data-manager':'Revise o mapeamento de uma importação. Depois, peça pra conferir estrutura e destino em outro cenário.',
  architecture:'Pratique a investigação de uma falha na aba de diagnóstico. Depois, peça pra escolher a evidência necessária num cenário diferente.'
 };
 const shortDate=key=>typeof key==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(key)?key.split('-').reverse().join('/'):'—';
 function alignment(sharedAt){
  if(!sharedAt||!Number.isFinite(Date.parse(sharedAt)))return null;
  const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
  const day=formatter.format(new Date(sharedAt));
  const suggested=new Date(Date.parse(day+'T00:00:00Z')+15*86400000).toISOString().slice(0,10);
  const block=el('aside',undefined,'tutoring-alignment');
  block.append(el('strong','Revisão com o tutor'),el('p','Próximo alinhamento: a partir de '+shortDate(suggested)+', combine com o pupilo um horário para revisar a prática. Nenhuma reunião foi marcada.'));
  return block;
 }
 function validatedTopics(raw){
  if(!Array.isArray(raw)||!raw.length||raw.length>40)return null;
  const topics=raw.filter(r=>r&&typeof r.topic==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(r.topic)&&Number.isInteger(r.total)&&r.total>0&&r.total<=300000&&Number.isInteger(r.correct)&&r.correct>=0&&r.correct<=r.total)
   .map(r=>({...r,wrong:r.total-r.correct,label:topicTitle(r.topic)}));
  return topics.length===raw.length&&new Set(topics.map(t=>t.topic)).size===topics.length?topics:null;
 }
 function renderExam(payload,{title,reportKey,baseline}={}){
  if(!payload)return null;
  const windowReport=payload?.examWindow;
  const raw=windowReport?.topics??payload?.examTopics;
  const section=el('section',undefined,'tutoring-exam'),results=el('div',undefined,'tutoring-exam-results');
  section.append(results);
  results.append(el('h6',title||(windowReport?'Desempenho nos últimos 15 dias':'Último simulado compartilhado')));
  if(windowReport) results.append(el('p',shortDate(windowReport.start)+' a '+shortDate(windowReport.end)+' · cada questão tem o mesmo peso.','muted'));
  const topics=validatedTopics(raw);
  if(!topics){
   const absence=windowReport&&Array.isArray(raw)&&!raw.length?'Sem questões avaliadas no período deste detalhamento.':raw===undefined?'Detalhamento por tema não recebido: resumo legado ou incompleto.':'O detalhamento por tema recebido está ausente ou inválido.';
   results.append(el('p',absence+' Ausência de dados não significa zero acertos.','tutoring-exam-absence'));
   return section;
  }
  const total=topics.reduce((n,t)=>n+t.total,0),correct=topics.reduce((n,t)=>n+t.correct,0),rate=correct/total;
  const chart=el('div',undefined,'tutoring-exam-overall'),ring=el('div',undefined,'tutoring-exam-ring');
  ring.title='Gráfico de acertos e erros';
  ring.setAttribute('aria-hidden','true');
  const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  const graphic=svg('svg');graphic.setAttribute('viewBox','0 0 44 44');
  for(const isValue of [false,true]){
   const arc=svg('circle');for(const [k,v] of Object.entries({cx:22,cy:22,r:17,pathLength:100,fill:'none','stroke-width':5}))arc.setAttribute(k,String(v));
   arc.setAttribute('class',isValue?'tutoring-exam-arc':'tutoring-exam-track');
   if(isValue)arc.setAttribute('stroke-dasharray',String(rate*100)+' 100');
   graphic.append(arc);
  }
  ring.append(graphic,el('span',Math.round(rate*100)+'%'));
  chart.append(ring,el('p',Math.round(rate*100)+'% · '+correct+' de '+total+' acertos · '+(total-correct)+' erros'));
  const details=el('details',undefined,'tutoring-exam-details');
  details.open=Boolean(previousReportPanels.get(reportKey)?.open);
  if(reportKey)reportPanels.set(reportKey,details);
  details.append(el('summary','Acertos por tema'));
  results.append(chart,details);
  const rows=el('ul',undefined,'tutoring-exam-bars');
  for(const t of topics){
   const row=el('li'),meter=el('meter');meter.max=t.total;meter.value=t.correct;
   const sample=Math.round(100*t.correct/t.total)+'% · '+t.correct+'/'+t.total+' acertos';
   meter.setAttribute('aria-label',t.label+': '+sample);
   row.append(el('span',t.label+' · '+sample),meter);
   if(baseline){
    const base=baseline.find(r=>r.topic===t.topic);
    row.append(el('span',base&&base.total>=3&&t.total>=3?'Antes: '+base.correct+'/'+base.total+' ('+Math.round(100*base.correct/base.total)+'%)':'Sem amostra suficiente para comparar','muted'));
   }
   rows.append(row);
  }
  for(const t of window.TagLabQuestionBank?.topics||[]){
   if(topics.some(row=>row.topic===t.id))continue;
   const row=el('li',undefined,'tutoring-exam-unassessed');
   row.append(el('span',t.label),el('span','Não avaliado neste envio · sem questões','muted'));rows.append(row);
  }
  details.append(rows);
  if(baseline)details.append(el('p','Comparação de prática, não prova de domínio. As questões e dificuldades podem ser diferentes.','muted'));
  const suggestions=el('section',undefined,'tutoring-exam-suggestions');
  suggestions.append(el('h6','Sugestões de conteúdo'));
  section.append(suggestions);
  const priorities=topics.filter(t=>t.wrong>0&&Object.hasOwn(nextPractice,t.topic))
   .sort((a,b)=>Number(b.total>=2)-Number(a.total>=2)||b.wrong-a.wrong||b.wrong/b.total-a.wrong/a.total||a.topic.localeCompare(b.topic)).slice(0,3);
  if(priorities.length){
   const list=el('ul',undefined,'tutoring-exam-recommendations');
   for(const t of priorities){const item=el('li');item.append(el('strong',t.label+' · '+t.wrong+' de '+t.total+' com erro'+(t.total===1?' (amostra pequena)':'')),el('p',nextPractice[t.topic]));list.append(item);}
   suggestions.append(list);
  }else suggestions.append(el('p',correct===total?'Nenhum erro neste simulado. Se quiser confirmar o aprendizado, combine um cenário diferente.':'Ainda não há sugestão para os temas com erro neste simulado.','muted'));
  suggestions.append(el('p','Sugestões para o tutor revisar. Nada é enviado automaticamente ao pupilo.','muted'));
  return section;
 }
 async function mutate(path,input,success){
  if(busy)return false;
  busy=true;requestVersion++;render();
  try{await api(path,input);await load();message(success);return true}
  catch(e){if(e.status===401){clearAccount();render()}message(e.message,true);return false}
  finally{busy=false;render()}
 }
 async function load(){
  const version=++requestVersion;
  foregroundLoads++;
  try{
   const next=await api('me'),exams=await readExams(next);
   if(version!==requestVersion)return;
   applySnapshot(next,exams);render();
   message('Conta conectada. A tutoria é visível apenas às pessoas autorizadas.');
  }catch(e){
   if(version!==requestVersion)return;
   clearAccount();render();
   message(e.status===401?'Entre com sua conta DP6 para ver seu tutor e compartilhar seu progresso.':e.message,e.status!==401);
  }finally{foregroundLoads--}
 }
 function renderStudy(progress){
  const local=summary();
  progress.replaceChildren();
  progress.append(el('h4','Progresso neste navegador'));
  if(local){
    const stats=el('dl',undefined,'tutoring-stats');
    for(const [label,n] of [['Questões praticadas',local.answered],['Tentativas',local.attempts],['Acertos',local.correct],['Atividades concluídas',local.tasksCompleted]]){
      const cell=el('div',undefined,'tutoring-stat');
      cell.append(el('dt',label),el('dd',String(n)));stats.append(cell);
    }
    progress.append(stats);
    progress.append(button('Compartilhar meu resumo com o tutor',()=>{
      const current=summary();
      if(!current){message('Aguarde o conteúdo de estudo terminar de carregar.',true);return;}
      return mutate('progress',current,'Resumo compartilhado. O tutor já pode consultá-lo.');
    }));
  }else progress.append(el('p','O resumo aparece quando o conteúdo de estudo terminar de carregar.','tutoring-empty'));
  progress.append(el('p','Compartilhe apenas o progresso que você realizou neste navegador. Enviamos somente contagens do questionário, das atividades e, quando disponível, de acertos por tema nos simulados dos últimos 15 dias. Respostas individuais e payloads ficam no navegador.','muted'));
  progress.append(el('p','Autoavaliação de estudo. Os resultados são editáveis no navegador e não comprovam domínio ou recebimento de eventos nas ferramentas Google.','muted'));

 }
 function refreshLocalStudy(){
  const progress=document.querySelector('#tutoring-study');
  if(data&&progress&&document.querySelector('#tutoria')?.hidden===false)renderStudy(progress);
 }
 async function refresh(){
  if(busy)return;
  busy=true;const version=++requestVersion;render();message('Atualizando a tutoria…');
  try{
   const next=await api('me'),exams=await readExams(next,data);
   if(version===requestVersion){applySnapshot(next,exams);message('Tutoria atualizada.')}
  }catch(e){
   if(version===requestVersion){
    if(e.status===401)clearAccount();
    message(e.status===401?'Sua sessão expirou. Entre com sua conta DP6 novamente.':e.message,true);
   }
  }
  finally{busy=false;render();document.querySelector('#tutoring-refresh')?.focus()}
 }
 function render(){
  previousReportPanels=reportPanels;reportPanels=new Map();
  const focusedReport=[...previousReportPanels].find(([,panel])=>document.activeElement?.parentElement===panel)?.[0];
  root.replaceChildren();
  const top=el('div',undefined,'section-top'),heading=el('div');heading.append(el('span','CONTA E ACOMPANHAMENTO','eyebrow'),el('h3',data?'Minha tutoria':'Conecte sua conta DP6'));top.append(heading);root.append(top);
  const status=el('p',statusText,'tutoring-status'+(statusError?' is-error':''));status.id='tutoring-status';status.setAttribute('role',statusError?'alert':'status');root.append(status);
  if(!data){root.append(el('p','Continue praticando sem conta ou entre para acompanhar seu vínculo com um tutor. A sessão não altera os dados dos seus testes de mensuração.'),link('Entrar com DP6','/api/learning/login'));return}
  const profile=el('div',undefined,'tutoring-profile');
  const identity=el('div',undefined,'tutoring-identity');
  const profileDetails=el('div');
  const displayName=data.user.name||data.user.email;
  const initials=displayName.trim().split(/\s+/).slice(0,2).map(word=>word.charAt(0)).join('').toUpperCase();
  const avatar=el('span',initials,'tutoring-avatar');avatar.setAttribute('aria-hidden','true');
  profileDetails.append(el('strong',displayName),el('small',data.user.email));
  identity.append(avatar,profileDetails);
  profile.append(identity,el('span',data.user.isTutor?'Tutor DP6':'Aluno DP6','tutoring-badge'));
  profile.append(button('Sair da conta',async()=>{
   if(busy)return;
   busy=true;requestVersion++;render();
   try{await api('logout',{});message('Você saiu do TagLab. O login corporativo do Cloudflare pode continuar ativo.')}
   catch(e){message(e.message,true)}
   finally{clearAccount();busy=false;render()}
  },true));
  const refreshButton=button('Atualizar tutoria',refresh,true);refreshButton.id='tutoring-refresh';profile.append(refreshButton);
  root.append(profile);

  const overview=el('div',undefined,'tutoring-overview');
  const tutor=el('section',undefined,'tutoring-card tutoring-summary-card');
  tutor.append(el('h4','Meu tutor'));
  if(data.tutor)tutor.append(el('strong',data.tutor.name),el('p',data.tutor.email,'muted'));
  else tutor.append(el('p','Você ainda não tem um tutor atribuído. Peça ao administrador para definir seu responsável.','tutoring-empty'));
  overview.append(tutor);

  const shared=el('section',undefined,'tutoring-card tutoring-summary-card');
  shared.append(el('h4','Meu resumo compartilhado'),el('p',progressText(data.progress?.summary),data.progress?'':'tutoring-empty'));
  if(data.progress)shared.append(el('p','Último envio: '+date(data.progress.sharedAt),'muted'));
  overview.append(shared);
  if(data.user.isTutor){const team=el('section',undefined,'tutoring-card tutoring-team');team.append(el('h4','Meus alunos'),el('p','Você acompanha somente os alunos vinculados a você pela administração.'));
   if(!data.mentees.length)team.append(el('p','Nenhum aluno atribuído a você por enquanto.'));
   for(const p of data.mentees){const card=el('article',undefined,'tutoring-feedback');card.append(el('h5',p.name),el('p',p.email),el('p',progressText(p.summary)));if(p.shared_at)card.append(el('small','Autoavaliação enviada em '+date(p.shared_at)));
    const exam=renderExam(p.summary,{reportKey:'shared:'+p.email});if(exam)card.append(exam);else if(data.capabilities?.examTopicSummary)card.append(el('p','Sem resultados por tema compartilhados para este período.','muted'));
    const next=alignment(p.shared_at);if(next)card.append(next);
    const form=el('form'),label=el('label','Orientação e próxima prática'),input=el('textarea');input.maxLength=2000;input.minLength=5;input.required=true;input.rows=3;input.value=drafts.get(p.email)||'';input.addEventListener('input',()=>drafts.set(p.email,input.value));input.placeholder='Dê um feedback concreto e combine a próxima prática. Use exemplos sem informações de clientes.';label.append(input);const submit=el('button','Enviar orientação');submit.type='submit';submit.disabled=busy;form.append(label,submit);form.addEventListener('submit',async e=>{e.preventDefault();const message=input.value.trim();drafts.set(p.email,input.value);if(await mutate('feedback',{learnerEmail:p.email,message},'Orientação registrada e disponível para o aluno.')){drafts.delete(p.email);render()}});card.append(form);renderTutorExams(card,p);team.append(card)}root.append(team);
  }
  root.append(overview);
  renderPupilExams();

  const progress=el('section',undefined,'tutoring-card tutoring-study');
  progress.id='tutoring-study';
  renderStudy(progress);
  root.append(progress);

  const feedback=el('section',undefined,'tutoring-card tutoring-guidance');
  feedback.append(el('h4','Orientações recebidas'));
  if(!data.feedback.length)feedback.append(el('p','Seu tutor ainda não registrou uma orientação.','tutoring-empty'));
  for(const f of data.feedback){
    const card=el('article',undefined,'tutoring-feedback');
    card.append(el('small',date(f.created_at)+' · '+f.tutor_email),el('p',f.message));
    feedback.append(card);
  }
  root.append(feedback);
  if(focusedReport)reportPanels.get(focusedReport)?.querySelector?.('summary')?.focus();
  previousReportPanels.clear();
 }
 document.querySelector('#account-open')?.addEventListener('click',()=>{window.TagLab?.navigate('tutoria');if(!busy)load()});
 window.addEventListener?.('taglab:navigate',()=>{refreshLocalStudy();scheduleSync(0)});
 window.addEventListener?.('focus',()=>scheduleSync(0));
 window.addEventListener?.('online',()=>scheduleSync(0));
 window.addEventListener?.('offline',()=>scheduleSync());
 document.addEventListener?.('visibilitychange',()=>scheduleSync(0));
 window.addEventListener?.('taglab:content-ready',()=>{
  const progress=document.querySelector('#tutoring-study');
  if(data&&progress)renderStudy(progress);
 });
 render();load();scheduleSync();
})();
