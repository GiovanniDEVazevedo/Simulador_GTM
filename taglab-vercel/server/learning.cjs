'use strict';
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const SESSION='__Host-taglab_session',LOGIN='__Host-taglab_login';
class HTTPError extends Error {constructor(status,message){super(message);this.status=status}}
const random=()=>randomBytes(32).toString('base64url');
function cookie(name,value,seconds){return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`}
function readCookies(req){const result={};for(const part of String(req.headers.cookie||'').split(';')){const i=part.indexOf('=');if(i>0){const key=part.slice(0,i).trim();if(result[key]!==undefined)throw new HTTPError(400,'Cookies duplicados. Limpe a sessão e entre novamente.');result[key]=part.slice(i+1).trim()}}return result}
function origin(value){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();return u.origin}catch{throw new HTTPError(503,'Configure TAGLAB_CONTROL_URL e TAGLAB_APP_ORIGIN na Vercel.')}}
async function body(req){
 if(!String(req.headers['content-type']||'').startsWith('application/json'))throw new HTTPError(415,'Envie JSON.');
 let text='';if(req.body!==undefined)text=typeof req.body==='string'?req.body:JSON.stringify(req.body);else{for await(const part of req){text+=part.toString();if(Buffer.byteLength(text)>8000)throw new HTTPError(413,'Conteúdo excede 8 KB.')}}
 if(Buffer.byteLength(text)>8000)throw new HTTPError(413,'Conteúdo excede 8 KB.');
 try{const data=JSON.parse(text);if(!data||typeof data!=='object'||Array.isArray(data))throw Error();return data}catch{throw new HTTPError(400,'JSON inválido.')}
}
function createHandler({env=process.env,fetcher=globalThis.fetch,now=()=>Date.now()}={}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const json=(data,status=200)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(data))};
  const redirect=target=>{res.statusCode=303;res.setHeader('Location',target);res.end()};
  let proxyRequest=false;
  try{
   const app=origin(env.TAGLAB_APP_ORIGIN),control=origin(env.TAGLAB_CONTROL_URL),callback=app+'/api/learning/callback';
   const url=new URL(req.url,app),action=req.query?.action||url.searchParams.get('action')||url.pathname.split('/').at(-1);
   const cookies=readCookies(req);
   const call=async(path,options={})=>{
    let r;try{r=await fetcher(control+'/api/learning/'+path,{...options,redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json',...options.headers}})}catch{throw new HTTPError(503,'A central não respondeu. Confira o Access e a configuração da tutoria.')}
    let data;try{data=await r.json()}catch{throw new HTTPError(503,'A central não respondeu com JSON. Confira o Access da API de tutoria.')}
    if(!r.ok)throw new HTTPError(r.status>=400&&r.status<500?r.status:503,data.error||'Não foi possível acessar a tutoria.');
    return data;
   };
   if(action==='login'){
    if(req.method!=='GET')throw new HTTPError(405,'Método não permitido.');
    const verifier=random(),state=random();
    const pending=Buffer.from(JSON.stringify({verifier,state,at:now()})).toString('base64url');
    res.setHeader('Set-Cookie',cookie(LOGIN,pending,300));
    const target=new URL('/auth/taglab',control);
    target.searchParams.set('redirect_uri',callback);target.searchParams.set('state',state);target.searchParams.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'));
    return redirect(target.href);
   }
   if(action==='callback'){
    if(req.method!=='GET')throw new HTTPError(405,'Método não permitido.');
    res.setHeader('Set-Cookie',cookie(LOGIN,'',0));
    let p;try{p=JSON.parse(Buffer.from((cookies[LOGIN]||'').slice(0,1500),'base64url').toString())}catch{throw new HTTPError(401,'Solicitação de login ausente. Volte ao TagLab e entre novamente.')}
    const state=url.searchParams.get('state')||'',code=url.searchParams.get('code')||'';
    if(!/^[A-Za-z0-9_-]{43}$/.test(state)||!/^[A-Za-z0-9_-]{43}$/.test(p.state||'')||!timingSafeEqual(Buffer.from(state),Buffer.from(p.state))||!Number.isFinite(p.at)||now()-p.at>300000||p.at>now()||!/^[A-Za-z0-9_-]{43}$/.test(p.verifier||'')||!/^[A-Za-z0-9_-]{43}$/.test(code))throw new HTTPError(401,'Login inválido ou expirado. Volte ao TagLab e entre novamente.');
    const data=await call('session',{method:'POST',body:JSON.stringify({code,verifier:p.verifier,redirectUri:callback})});
    const remaining=Math.floor(data.expiresAt-now()/1000);
    if(!/^[A-Za-z0-9_-]{43}$/.test(data.token||'')||remaining<=0||remaining>28800)throw new HTTPError(503,'A central devolveu uma sessão inválida.');
    res.setHeader('Set-Cookie',[cookie(LOGIN,'',0),cookie(SESSION,data.token,remaining)]);
    return redirect(app+'/#tutoria');
   }
   const methods={me:'GET',progress:'POST',feedback:'POST',exams:'GET','tutor-exams':'GET','request-exam':'POST','submit-exam':'POST',logout:'POST'};
   if(!methods[action])throw new HTTPError(404,'Endpoint não encontrado.');
   if(req.method!==methods[action])throw new HTTPError(405,'Método não permitido.');
   if(req.method==='POST'&&req.headers.origin!==app)throw new HTTPError(403,'Origem inválida. Atualize a página do TagLab.');
   proxyRequest=true;
   const token=cookies[SESSION];
   if(action==='logout'){
    // Invalidate centrally before acknowledging logout; the browser cookie is cleared even on failure.
    res.setHeader('Set-Cookie',cookie(SESSION,'',0));
    if(!token)return json({loggedOut:true});
   }
   if(!/^[A-Za-z0-9_-]{43}$/.test(token||''))throw new HTTPError(401,'Entre com sua conta DP6.');
   const input=req.method==='POST'?await body(req):undefined;
   const data=await call(action,{method:req.method,headers:{Authorization:'Bearer '+token},...(input?{body:JSON.stringify(input)}:{})});
   return json(data);
  }catch(error){
   if(error.status===401&&proxyRequest)res.setHeader('Set-Cookie',cookie(SESSION,'',0));
   return json({error:error instanceof HTTPError?error.message:'Não foi possível acessar a tutoria.'},error instanceof HTTPError?error.status:500);
  }
 };
}
module.exports={createHandler};
