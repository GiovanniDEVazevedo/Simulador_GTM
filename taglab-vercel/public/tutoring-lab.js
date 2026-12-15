(function(){
 'use strict';
 const root=document.querySelector('#tutoring-account');
 if(!root)return;
 let data=null,busy=false,statusText='Conferindo sua sessão…',statusError=false;
 const drafts=new Map();
 const el=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};
 const date=value=>new Date(value).toLocaleString('pt-BR');
 function button(text,action,secondary=false){const n=el('button',text,secondary?'secondary':'');n.type='button';n.disabled=busy;n.addEventListener('click',action);return n}
 function link(text,url){const a=el('a',text,'tutoring-link');a.href=url;return a}
 function message(text,error=false){statusText=text;statusError=error;const n=document.querySelector('#tutoring-status');if(n){n.textContent=text;n.setAttribute('role',error?'alert':'status');n.className='tutoring-status'+(error?' is-error':'')}}
 async function api(path,input){const r=await fetch('/api/learning/'+path,{method:input?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(15000)});let body;try{body=await r.json()}catch{throw Error('Esta hospedagem ainda não está configurada para o login. O laboratório continua disponível.')}if(!r.ok)throw Object.assign(Error(body.error||'Não foi possível abrir a tutoria.'),{status:r.status});return body}
 function summary(){
  const c=window.TagLabLearning,s=window.TagLabStorage;if(!c||!s)return null;
  const state=c.hydrate(s.readJSON('taglab_learning_v2',null)),p=c.progress(state);
  return {bankVersion:String(c.bank.version),answered:p.seen,attempts:p.attempts,correct:p.correct,tasksCompleted:c.tasks.filter(t=>state.tasks[t.id]).length};
 }
 function progressText(p){return p?`${p.answered} questões praticadas · ${p.correct} acertos em ${p.attempts} respostas · ${p.tasksCompleted} atividades marcadas · banco ${p.bankVersion}`:'Nenhum resumo compartilhado.'}
 async function mutate(path,input,success){if(busy)return false;busy=true;render();try{await api(path,input);await load();message(success);return true}catch(e){message(e.message,true);if(e.status===401){data=null;render()}return false}finally{busy=false;render()}}
 async function load(){try{data=await api('me');render();message('Conta conectada. A tutoria é visível apenas às pessoas autorizadas.')}catch(e){data=null;render();message(e.status===401?'Entre com sua conta DP6 para ver seu tutor e compartilhar seu progresso.':e.message,e.status!==401)}}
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
    progress.append(button('Compartilhar meu resumo com o tutor',()=>mutate('progress',local,'Resumo compartilhado. O tutor já pode consultá-lo.')));
  }else progress.append(el('p','O resumo aparece quando o conteúdo de estudo terminar de carregar.','tutoring-empty'));
  progress.append(el('p','Compartilhe apenas o progresso que você realizou neste navegador. Enviamos somente contagens do questionário e das atividades; os payloads dos laboratórios ficam no navegador.','muted'));
  progress.append(el('p','Autoavaliação de estudo. Os resultados são editáveis no navegador e não comprovam domínio ou recebimento de eventos nas ferramentas Google.','muted'));

 }
 async function refresh(){
  if(busy)return;
  busy=true;render();message('Atualizando a tutoria…');
  try{data=await api('me');message('Tutoria atualizada.')}
  catch(e){if(e.status===401)data=null;message(e.status===401?'Sua sessão expirou. Entre com sua conta DP6 novamente.':e.message,true)}
  finally{busy=false;render();document.querySelector('#tutoring-refresh')?.focus()}
 }
 function render(){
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
  profile.append(button('Sair da conta',async()=>{try{await api('logout',{});data=null;render();message('Você saiu do TagLab. O login corporativo do Cloudflare pode continuar ativo.')}catch(e){data=null;render();message(e.message,true)}},true));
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
  root.append(overview);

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
  if(data.user.isTutor){const team=el('section',undefined,'tutoring-card tutoring-team');team.append(el('h4','Meus alunos'),el('p','Você acompanha somente os alunos vinculados a você pela administração.'));
   if(!data.mentees.length)team.append(el('p','Nenhum aluno atribuído a você por enquanto.'));
   for(const p of data.mentees){const card=el('article',undefined,'tutoring-feedback');card.append(el('h5',p.name),el('p',p.email),el('p',progressText(p.summary)));if(p.shared_at)card.append(el('small','Autoavaliação enviada em '+date(p.shared_at)));
    const form=el('form'),label=el('label','Orientação e próxima prática'),input=el('textarea');input.maxLength=2000;input.minLength=5;input.required=true;input.rows=3;input.value=drafts.get(p.email)||'';input.addEventListener('input',()=>drafts.set(p.email,input.value));input.placeholder='Dê um feedback concreto e combine a próxima prática. Use exemplos sem informações de clientes.';label.append(input);const submit=el('button','Enviar orientação');submit.type='submit';submit.disabled=busy;form.append(label,submit);form.addEventListener('submit',async e=>{e.preventDefault();const message=input.value.trim();drafts.set(p.email,input.value);if(await mutate('feedback',{learnerEmail:p.email,message},'Orientação registrada e disponível para o aluno.')){drafts.delete(p.email);render()}});card.append(form);team.append(card)}root.insertBefore(team,overview);
  }
 }
 document.querySelector('#account-open')?.addEventListener('click',()=>{window.TagLab?.navigate('tutoria');load()});
 window.addEventListener?.('taglab:content-ready',()=>{
  const progress=document.querySelector('#tutoring-study');
  if(data&&progress)renderStudy(progress);
 });
 render();load();
})();
