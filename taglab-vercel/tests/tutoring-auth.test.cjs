const {test}=require('node:test'),assert=require('node:assert/strict'),{createHandler}=require('../server/learning.cjs');
const {createHash}=require('node:crypto');
const app='https://taglab.example',control='https://control.example',env={TAGLAB_APP_ORIGIN:app,TAGLAB_CONTROL_URL:control},now=()=>1800000000000,token='T'.repeat(43),code='C'.repeat(43);
async function request(action,{method='GET',cookie='',origin=app,input,fetcher=async()=>Response.json({user:{email:'a@dp6.com.br'}}),config=env,clock=now,headers={}}={}){
 const req={url:'/api/learning/'+action,method,headers:{cookie,origin,'content-type':'application/json',...headers},...(input===undefined?{}:{body:input})};
 const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v},end(value=''){this.body=value}};
 await createHandler({env:config,fetcher,now:clock})(req,res);return res;
}
async function start(){const r=await request('login');const cookie=r.headers['set-cookie'].split(';')[0],pending=JSON.parse(Buffer.from(cookie.split('=')[1],'base64url').toString());return{r,cookie,pending}}
test('login usa configuração do servidor e cookie temporário protegido',async()=>{
 const {r,pending}=await start(),url=new URL(r.headers.location);assert.equal(r.statusCode,303);assert.equal(url.origin,control);assert.equal(url.pathname,'/auth/taglab');assert.equal(url.searchParams.get('redirect_uri'),app+'/api/learning/callback');assert.equal(url.searchParams.get('state'),pending.state);assert.equal(url.searchParams.get('code_challenge'),createHash('sha256').update(pending.verifier).digest('base64url'));assert.match(r.headers['set-cookie'],/HttpOnly; Secure; SameSite=Lax/);assert.match(r.headers['set-cookie'],/^__Host-/);assert.equal(url.searchParams.get('verifier'),null);assert.equal(r.headers['referrer-policy'],'no-referrer');
});
test('callback troca código no servidor e não entrega token ao JavaScript nem à URL',async()=>{
 const {cookie,pending}=await start();let seen;
 const r=await request('callback?code='+code+'&state='+pending.state,{cookie,fetcher:async(url,options)=>{seen={url,options};return Response.json({token,expiresAt:now()/1000+3600})}});
 assert.equal(r.statusCode,303);assert.equal(r.headers.location,app+'/#tutoria');assert.equal(r.body,'');assert.equal(seen.url,control+'/api/learning/session');assert.equal(JSON.parse(seen.options.body).verifier,pending.verifier);assert.equal(seen.options.redirect,'error');assert.match(r.headers['set-cookie'][1],/HttpOnly; Secure; SameSite=Lax/);assert(!r.headers.location.includes(token));assert(!r.body.includes(token));
});
test('callback sem cookie, com estado diferente ou expirado não acessa a central',async()=>{
 const {cookie,pending}=await start();let calls=0;const fetcher=async()=>{calls++;throw Error()};
 assert.equal((await request('callback?code='+code+'&state='+pending.state,{fetcher})).statusCode,401);
 assert.equal((await request('callback?code='+code+'&state='+'X'.repeat(43),{cookie,fetcher})).statusCode,401);
 assert.equal((await request('callback?code='+code+'&state='+pending.state,{cookie,fetcher,clock:()=>now()+300001})).statusCode,401);assert.equal(calls,0);
});
test('callback inválido não desconecta sessão existente nem apaga o cookie da conta',async()=>{
 const {cookie}=await start();const r=await request('callback?code='+code+'&state='+'X'.repeat(43),{cookie:cookie+'; __Host-taglab_session='+token});assert.equal(r.statusCode,401);assert.match(r.headers['set-cookie'],/^__Host-taglab_login=/);assert(!String(r.headers['set-cookie']).includes('__Host-taglab_session'));
});
test('proxy usa somente a sessão HttpOnly e ignora identidade enviada pelo cliente',async()=>{
 let options;const r=await request('me',{cookie:'__Host-taglab_session='+token,headers:{authorization:'Bearer forged','cf-access-jwt-assertion':'forged'},fetcher:async(url,o)=>{options=o;return Response.json({user:{email:'a@dp6.com.br'}})}});
 assert.equal(r.statusCode,200);assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.headers['cf-access-jwt-assertion'],undefined);assert.equal(options.headers.cookie,undefined);assert(!r.body.includes(token));assert.equal(r.headers['cache-control'],'no-store');
});
test('operações de escrita exigem origem exata e método POST',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return Response.json({})},cookie='__Host-taglab_session='+token;
 for(const action of ['progress','feedback','logout']){
  assert.equal((await request(action,{method:'POST',origin:'https://evil.example',cookie,input:{},fetcher})).statusCode,403);
  assert.equal((await request(action,{cookie,fetcher})).statusCode,405);
 }
 assert.equal(calls,0);
});
test('logout revoga sessão na central e remove cookie local',async()=>{
 let seen;const r=await request('logout',{method:'POST',cookie:'__Host-taglab_session='+token,input:{},fetcher:async(url,o)=>{seen={url,o};return Response.json({loggedOut:true})}});assert.equal(r.statusCode,200);assert.equal(seen.url,control+'/api/learning/logout');assert.equal(seen.o.headers.Authorization,'Bearer '+token);assert.match(r.headers['set-cookie'],/Max-Age=0/);
});
test('resumo grande, cookies duplicados e sessão ausente são recusados antes do proxy',async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error()};
 assert.equal((await request('progress',{method:'POST',cookie:'__Host-taglab_session='+token,input:{x:'x'.repeat(8100)},fetcher})).statusCode,413);
 assert.equal((await request('me',{cookie:'__Host-taglab_session='+token+'; __Host-taglab_session='+token,fetcher})).statusCode,400);
 assert.equal((await request('me',{fetcher})).statusCode,401);assert.equal(calls,0);
});
test('Access bloqueando a API gera diagnóstico sem expor credenciais',async()=>{
 const cookie='__Host-taglab_session='+token;
 const r=await request('me',{cookie,fetcher:async()=>new Response('<html>Access login</html>',{status:200,headers:{'Content-Type':'text/html'}})});assert.equal(r.statusCode,503);assert.match(r.body,/Access/);assert(!r.body.includes(token));
});
test('configuração ausente ou URL insegura mantém o laboratório sem login',async()=>{
 for(const config of [{},{...env,TAGLAB_CONTROL_URL:'http://control.example'},{...env,TAGLAB_CONTROL_URL:'https://control.example/other'}])assert.equal((await request('login',{config})).statusCode,503);
});
