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
 function message(text,error=false){statusText=text;statusError=error;const n=document.querySelector('#tutoring-status');if(n){n.textContent=text;n.setAttribute('role',error?'alert':'status')}}
 async function api(path,input){const r=await fetch('/api/learning/'+path,{method:input?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(15000)});let body;try{body=await r.json()}catch{throw Error('Esta hospedagem ainda não está configurada para o login. O laboratório continua disponível.')}if(!r.ok)throw Object.assign(Error(body.error||'Não foi possível abrir a tutoria.'),{status:r.status});return body}
 function summary(){
  const c=window.TagLabLearning,s=window.TagLabStorage;if(!c||!s)return null;
  const state=c.hydrate(s.readJSON('taglab_learning_v2',null)),p=c.progress(state);
  return {bankVersion:String(c.bank.version),answered:p.seen,attempts:p.attempts,correct:p.correct,tasksCompleted:c.tasks.filter(t=>state.tasks[t.id]).length};
 }
 function progressText(p){return p?`${p.answered} questões praticadas · ${p.correct} acertos em ${p.attempts} respostas · ${p.tasksCompleted} atividades marcadas · banco ${p.bankVersion}`:'Nenhum resumo compartilhado.'}
 async function mutate(path,input,success){if(busy)return false;busy=true;render();try{await api(path,input);await load();message(success);return true}catch(e){message(e.message,true);if(e.status===401){data=null;render()}return false}finally{busy=false;render()}}
 async function load(){try{data=await api('me');render();message('Conta conectada. A tutoria é visível apenas às pessoas autorizadas.')}catch(e){data=null;render();message(e.status===401?'Entre com sua conta DP6 para ver seu tutor e compartilhar seu progresso.':e.message,e.status!==401)}}
 function render(){
  root.replaceChildren();
  const top=el('div',undefined,'section-top'),heading=el('div');heading.append(el('span','CONTA E ACOMPANHAMENTO','eyebrow'),el('h3',data?'Minha tutoria':'Conecte sua conta DP6'));top.append(heading);root.append(top);
  const status=el('p',statusText,'notice');status.id='tutoring-status';status.setAttribute('role',statusError?'alert':'status');root.append(status);
  if(!data){root.append(el('p','Continue praticando sem conta ou entre para acompanhar seu vínculo com um tutor. A sessão não altera os dados dos seus testes de mensuração.'),link('Entrar com DP6','/api/learning/login'));return}
  root.append(el('p',data.user.name+' · '+data.user.email),button('Sair da conta',async()=>{try{await api('logout',{});data=null;render();message('Você saiu do TagLab. O login corporativo do Cloudflare pode continuar ativo.')}catch(e){data=null;render();message(e.message,true)}},true));
  const own=el('div',undefined,'tutoring-card');own.append(el('h4','Meu tutor'),el('p',data.tutor?data.tutor.name+' · '+data.tutor.email:'Você ainda não tem um tutor atribuído. Peça ao administrador para definir seu responsável.'));
  own.append(el('h4','Meu resumo compartilhado'),el('p',progressText(data.progress?.summary)));
  if(data.progress)own.append(el('p','Último envio: '+date(data.progress.sharedAt),'muted'));
  const local=summary();own.append(el('p','Resumo deste navegador: '+progressText(local)),el('p','Compartilhe apenas o progresso que você realizou neste navegador. Enviamos somente contagens do questionário e das atividades; os payloads dos laboratórios ficam no navegador.','muted'));
  if(local)own.append(button('Compartilhar meu resumo com o tutor',()=>mutate('progress',local,'Resumo compartilhado. O tutor já pode consultá-lo.')));
  own.append(el('p','Autoavaliação de estudo. Os resultados são editáveis no navegador e não comprovam domínio ou recebimento de eventos nas ferramentas Google.','muted'));
  own.append(el('h4','Orientações recebidas'));
  if(!data.feedback.length)own.append(el('p','Seu tutor ainda não registrou uma orientação.'));
  for(const f of data.feedback){const card=el('article',undefined,'tutoring-feedback');card.append(el('small',date(f.created_at)+' · '+f.tutor_email),el('p',f.message));own.append(card)}
  root.append(own);
  if(data.user.isTutor){const team=el('div',undefined,'tutoring-card');team.append(el('h4','Meus alunos'),el('p','Você acompanha somente os alunos vinculados a você pela administração.'));
   if(!data.mentees.length)team.append(el('p','Nenhum aluno atribuído a você por enquanto.'));
   for(const p of data.mentees){const card=el('article',undefined,'tutoring-feedback');card.append(el('h4',p.name),el('p',p.email),el('p',progressText(p.summary)));if(p.shared_at)card.append(el('small','Autoavaliação enviada em '+date(p.shared_at)));
    const form=el('form'),label=el('label','Orientação e próxima prática'),input=el('textarea');input.maxLength=2000;input.minLength=5;input.required=true;input.rows=3;input.value=drafts.get(p.email)||'';input.addEventListener('input',()=>drafts.set(p.email,input.value));input.placeholder='Dê um feedback concreto e combine a próxima prática. Use exemplos sem informações de clientes.';label.append(input);const submit=el('button','Enviar orientação');submit.type='submit';submit.disabled=busy;form.append(label,submit);form.addEventListener('submit',async e=>{e.preventDefault();const message=input.value.trim();drafts.set(p.email,input.value);if(await mutate('feedback',{learnerEmail:p.email,message},'Orientação registrada e disponível para o aluno.')){drafts.delete(p.email);render()}});card.append(form);team.append(card)}root.append(team);
  }
 }
 document.querySelector('#account-open')?.addEventListener('click',()=>{window.TagLab?.navigate('tutoria');load()});
 render();load();
})();
