'use strict';
const tabKey='mfc-registry:session:v1',flowKey='mfc-registry:google',loginKey='mfc-registry:login';
const idleLimit=900000;
let activeAt=0,lastSaved=0,pendingLogin=null,googleAvailable=false;
function storage(key,value,local=false){
  try{
    const store=local?localStorage:sessionStorage;
    if(value===undefined)return JSON.parse(store.getItem(key));
    if(value===null)store.removeItem(key);
    else store.setItem(key,JSON.stringify(value));
  }catch{return null;}
}
function forgetTab(){storage(tabKey,null);storage(flowKey,null);clearTimeout(idle);}
function credentials(result){
  if(!result?.access_token||!result.refresh_token)throw Error('Не удалось подтвердить сеанс. Войдите заново.');
  return {access_token:result.access_token,refresh_token:result.refresh_token,
    expires_at:result.expires_at||Math.floor(Date.now()/1000)+(result.expires_in||3600)};
}
function persistTab(){
  if(!data||!session)return;
  storage(tabKey,{auth:credentials(session),activeAt,view});
  lastSaved=Date.now();
}
function arm(){
  clearTimeout(idle);
  idle=setTimeout(logout,Math.max(0,activeAt+idleLimit-Date.now()));
}
function activity(){
  if(!session)return;
  if(Date.now()-activeAt>=idleLimit)return logout();
  activeAt=Date.now();arm();
  if(activeAt-lastSaved>5000)persistTab();
}
for(const type of ['pointerdown','keydown','scroll'])addEventListener(type,activity);
addEventListener('pagehide',persistTab);
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
document.addEventListener('visibilitychange',()=>{
  if(session&&Date.now()-activeAt>=idleLimit)return logout();
  if(document.hidden)persistTab();
});
async function renew(){
  if(!session||Date.now()-activeAt>=idleLimit){logout();throw Error('Сеанс завершён.');}
  if(session.expires_at<Date.now()/1000+90){
    const prior=session;
    const next=await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:prior.refresh_token},'POST',false);
    if(session!==prior)throw Error('Сеанс изменился.');
    session=credentials(next);
    if(data)persistTab();
    else if(storage(tabKey))storage(tabKey,{auth:session,activeAt,view});
  }
}
function trusted(){
  const item=storage('mfc-spravki:trusted-device:v1',undefined,true);
  return item?.until>Date.now()&&/^[0-9a-f]{64}$/.test(item.device)?item:null;
}
function choose(code){
  const saved=trusted();
  $('loginError').textContent='';
  $('login').hidden=code;$('devicePanel').hidden=!code;
  $('byPass').setAttribute('aria-pressed',String(!code));
  $('byCode').setAttribute('aria-pressed',String(code));
  $('device').hidden=!saved;
  $('deviceHint').textContent=saved?'Введите код для входа как '+saved.login+'.':
    'Для входа по коду подключите аутентификатор в профиле «МФЦ Справки» и выберите «Доверять этому браузеру». Пока можно войти по паролю.';
}
$('byPass').onclick=()=>choose(false);
$('byCode').onclick=()=>choose(true);
$('reveal').onclick=()=>{
  const hidden=$('password').type==='password';
  $('password').type=hidden?'text':'password';
  $('reveal').textContent=hidden?'Скрыть':'Показать';
};
$('password').onkeydown=$('password').onkeyup=e=>{$('caps').hidden=!e.getModifierState('CapsLock');};
async function finish(){
  await refresh();
  if(pendingLogin)storage(loginKey,pendingLogin.remember?pendingLogin.login:null,true);
  pendingLogin=null;
}
async function authenticate(result,check=true){
  session=credentials(result);activeAt=Date.now();arm();
  if(check){
    const user=await request('/auth/v1/user',undefined,'GET');
    const factors=(user.factors||[]).filter(f=>f.status==='verified'&&f.factor_type==='totp');
    if(factors.length){
      factor=factors[0];
      $('factorSelect').replaceChildren(...factors.map((f,i)=>new Option(f.friendly_name||'Аутентификатор '+(i+1),f.id)));
      $('factorLabel').hidden=factors.length===1;
      $('choices').hidden=$('login').hidden=$('devicePanel').hidden=$('google').hidden=true;
      $('signTitle').textContent='Подтвердите вход';
      $('otp').hidden=false;
      $('otp').elements.code.focus();
      return;
    }
  }
  await finish();
}
function begin(){
  forgetTab();session=factor=pendingLogin=null;
}
submit('login',async ({login,password,remember})=>{
  begin();
  pendingLogin={login:login.trim(),remember:!!remember};
  $('password').value='';$('password').type='password';$('reveal').textContent='Показать';
  await authenticate(await request('/auth/v1/token?grant_type=password',{email:login.trim().toLowerCase()+'@staff.example.com',password}));
});
submit('otp',async ({code})=>{
  $('otp').elements.code.value='';
  await renew();
  const path='/auth/v1/factors/'+encodeURIComponent($('factorSelect').value||factor.id);
  const challenge=await request(path+'/challenge',{});
  await authenticate(await request(path+'/verify',{challenge_id:challenge.id,code}),false);
});
submit('device',async ({code})=>{
  const saved=trusted();
  if(!saved){choose(false);throw Error('Войдите с паролем. Срок доверия истёк.');}
  begin();$('device').reset();
  await authenticate(await request('/functions/v1/mfc-device-login',{device:saved.device,code}),false);
});
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const home=()=>new URL('./',location.href).href;
$('google').onclick=()=>run(async()=>{
  if(!googleAvailable)return;
  begin();
  const verifier=base64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  storage(flowKey,{verifier,started:Date.now()});
  if(!storage(flowKey))throw Error('Разрешите хранилище вкладки для входа через Google.');
  const params=new URLSearchParams({provider:'google',redirect_to:home(),prompt:'select_account',
    code_challenge_method:'s256',code_challenge:base64url(new Uint8Array(digest))});
  location.assign(api+'/auth/v1/authorize?'+params);
});
async function restore(){
  const url=new URL(location.href);
  if(url.searchParams.has('code')||url.searchParams.has('error')||url.hash.startsWith('#error=')){
    const flow=storage(flowKey),code=url.searchParams.get('code');
    history.replaceState(null,'',home());storage(flowKey,null);
    if(!flow?.verifier||Date.now()-flow.started>600000||!code)throw Error('Вход через Google отменён или срок подтверждения истёк.');
    const result=await request('/auth/v1/token?grant_type=pkce',{auth_code:code,code_verifier:flow.verifier});
    if(!result.user?.identities?.some(i=>i.provider==='google'))throw Error('Подтвердите привязку Google в «МФЦ Справки».');
    return authenticate(result);
  }
  const saved=storage(tabKey);
  if(!saved)return;
  const age=Date.now()-saved.activeAt;
  if(!(age>=0&&age<idleLimit)){forgetTab();throw Error('Сеанс завершён после 15 минут бездействия.');}
  activeAt=saved.activeAt;session=credentials(saved.auth);arm();
  view=['docs','portal'].includes(saved.view)?saved.view:'rows';
  try{await refresh();}
  catch(e){
    if(!(e instanceof TypeError)&&e.name!=='TimeoutError')forgetTab();
    session=null;view='rows';clearTimeout(idle);throw e;
  }
}
const remembered=storage(loginKey,undefined,true);
if(typeof remembered==='string'){$('username').value=remembered;$('remember').checked=true;}
choose(!!trusted());
run(restore).then(async()=>{
  if(data||factor)return;
  try{
    const settings=await request('/auth/v1/settings',undefined,'GET',false);
    googleAvailable=!!settings?.external?.google;
    $('google').hidden=!googleAvailable||!!factor||!!data;
  }catch{/* Вход по паролю доступен независимо от проверки Google. */}
});
