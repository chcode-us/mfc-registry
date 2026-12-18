'use strict';
const $ = id => document.getElementById(id);
const api = 'https://lffetyshtimphkpichjc.supabase.co';
const apikey = 'sb_publishable_2Y8M0ZYvoD9ZueQB4IQy2A_mvgSxIrx';
const archiveURL = 'https://chcode-us.github.io/mfc-spravki/';
let session, factor, data, idle, view='rows', busy=false;
function node(tag,text) {
  const el=document.createElement(tag);
  el.textContent=text ?? '—';
  return el;
}
function resetTimer(){
  clearTimeout(idle);
  if(session) idle=setTimeout(logout,900000);
}
for(const type of ['pointerdown','keydown','scroll']) addEventListener(type,resetTimer);
function logout(){
  if(session) request('/auth/v1/logout?scope=local',{}).catch(()=>{});
  session=data=factor=null;
  $('modal').close();
  document.body.replaceChildren();
  location.reload();
}
async function request(path,body){
  const headers={apikey,'Content-Type':'application/json'};
  if(session) headers.Authorization='Bearer '+session.access_token;
  const response=await fetch(api+path,{method:'POST',headers,body:JSON.stringify(body),
    cache:'no-store',keepalive:path.includes('logout'),signal:AbortSignal.timeout(20000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok){
    if(data && (response.status===401 || /MFC_DENIED|MFC_MFA_REQUIRED/.test(result?.message))) logout();
    if(result?.code==='23505') throw Error('Этот номер уже зарегистрирован.');
    if(result?.code==='23514') throw Error('Проверьте обязательные поля.');
    if(result?.message==='MFC_DENIED') throw Error('Для работы с базой нужны права оператора или администратора.');
    if(result?.message==='MFC_LOCKED') throw Error('Включён режим архива.');
    if(response.status===429) throw Error('Слишком много попыток. Попробуйте позже.');
    throw Error(path.includes('factors')?'Проверьте код подтверждения.':path.includes('password')?'Проверьте логин и пароль.':'Запрос отклонён. Обновите страницу и войдите снова.');
  }
  return result;
}
async function rpc(op='read',p={}){
  if(session.expires_at<Date.now()/1000+60)
    session=await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token});
  return request('/rest/v1/rpc/mfc_registry',{op,p});
}
async function run(action){
  if(busy)return;
  busy=true;
  $('error').textContent=$('msg').textContent='';
  const buttons=[...document.querySelectorAll('button:enabled')];
  buttons.forEach(b=>b.disabled=true);
  try{await action();}
  catch(e){
    $($('modal').open?'error':'msg').textContent=e instanceof TypeError || e.name==='TimeoutError'
      ?'Связь прервана. Перед повторной выдачей проверьте журнал.':e.message;
  }finally{busy=false;buttons.forEach(b=>b.disabled=false);}
}
function submit(id,action){
  $(id).onsubmit=e=>{
    e.preventDefault();
    const values=Object.fromEntries(new FormData(e.target));
    run(()=>action(values));
  };
}
submit('login',async ({login,password})=>{
  session=null;
  $('login').reset();
  session=await request('/auth/v1/token?grant_type=password',{email:login.trim().toLowerCase()+'@staff.example.com',password});
  resetTimer();
  factor=session.user.factors?.find(f=>f.status==='verified' && f.factor_type==='totp');
  if(factor){
    $('login').hidden=true;
    $('otp').hidden=false;
    $('otp').elements.code.focus();
  }else await refresh();
});
submit('otp',async ({code})=>{
  const path='/auth/v1/factors/'+factor.id;
  const challenge=await request(path+'/challenge',{});
  session=await request(path+'/verify',{challenge_id:challenge.id,code});
  $('otp').reset();
  await refresh();
});
$('exit').onclick=$('back').onclick=logout;
async function refresh(){
  data=await rpc();
  $('gate').hidden=true;
  $('desk').hidden=$('exit').hidden=false;
  $('who').textContent=data.employee;
  $('add').hidden=data.locked;
  $('states').replaceChildren(...[...new Set(data.rows.map(r=>r.state))].map(s=>new Option(s,s)));
  render();
}
function date(value){
  return value && /^\d{4}-\d\d-\d\d/.test(value) ? new Date(value).toLocaleDateString('ru-RU',{timeZone:'Europe/Samara'}) : value;
}
function documents(){
  const local=data.issues.map(i=>({num:'Р-'+i.serial,title:'О регистрации № '+i.num+' · '+i.snapshot.title,
    date:date(i.issued),employee:i.employee,state:'Выдана',issue:i}));
  return local.concat(data.archive.map(a=>({...a,date:date(a.date)})));
}
function render(){
  const regs=view==='rows';
  $('rows').classList.toggle('active',regs);
  $('docs').classList.toggle('active',!regs);
  $('search').placeholder=regs?'Номер, название, ИНН или состояние':'Номер справки, название или сотрудник';
  const all=regs?data.rows:documents();
  const old=$('filter').value;
  const states=[...new Set(all.map(r=>r.state).filter(Boolean))].sort();
  $('filter').replaceChildren(new Option('Все состояния',''),...states.map(s=>new Option(s,s)));
  if(states.includes(old)) $('filter').value=old;
  const term=$('search').value.toLowerCase().trim();
  const items=all.filter(r=>(!$('filter').value || r.state===$('filter').value) &&
    Object.values(r).join(' ').toLowerCase().includes(term));
  $('count').textContent=(data.locked?'Только просмотр · ':'')+'Найдено '+items.length+' из '+all.length;
  const header=document.createElement('tr');
  for(const label of (regs?['Номер','Вид и название','ИНН и № сотрудника','Состояние','Карточка']:
    ['Номер','Справка','Дата','Сотрудник','Статус','Источник'])) header.append(node('th',label));
  $('head').replaceChildren(header);
  $('list').replaceChildren(...items.map(r=>{
    const row=document.createElement('tr');
    for(const val of (regs?[r.num,r.title,r.company,r.state]:[r.num,r.title,r.date,r.employee,r.state])) row.append(node('td',val));
    const td=document.createElement('td');
    if(regs||r.issue){
      const btn=node('button',regs?'Открыть':'Печать');
      btn.onclick=()=>show(regs?r:r.issue.snapshot,r.issue);
      td.append(btn);
    }else{
      const a=node('a','МФЦ Справки ↗');
      a.href=archiveURL;a.target='_blank';a.rel='noopener';td.append(a);
    }
    row.append(td);
    return row;
  }));
}
function change(viewName){
  view=viewName;
  $('search').value=$('filter').value='';
  render();
}
for(const id of ['rows','docs']) $(id).onclick=()=>change(id);
$('search').oninput=$('filter').onchange=render;
$('refresh').onclick=()=>run(refresh);
setInterval(()=>{if(data&&!busy&&!document.hidden&&!$('modal').open)run(refresh);},60000);
$('close').onclick=()=>$('modal').close();
$('modal').oncancel=e=>{if(busy)e.preventDefault();};
$('add').onclick=()=>{
  $('entry').reset();
  $('entry').hidden=false;
  $('detail').replaceChildren();
  $('error').textContent='';
  $('modal').showModal();
};
submit('entry',async fields=>{
  const num=await rpc('add',fields);
  $('modal').close();
  await refresh();
  change('rows');
  const row=data.rows.find(r=>r.num===num);
  if(row)show(row);
});
function show(row,issue){
  $('entry').hidden=true;
  $('error').textContent='';
  const box=$('detail');
  box.replaceChildren(node('small','ОБЩАЯ БАЗА МФЦ'),node('h2',issue?'Справка о регистрации № Р-'+issue.serial:'Регистрация № '+row.num));
  if(issue)box.append(node('p','Дата выдачи '+date(issue.issued)));
  const dl=document.createElement('dl');
  for(const [key,val] of [['Регистрационный номер',row.num],['Вид и название',row.title],['ИНН фирмы и № сотрудника',row.company],['Состояние',row.state],['Отзыв или примечание',row.note||'—']])
    dl.append(node('dt',key),node('dd',val));
  box.append(dl);
  if(issue)box.append(node('p','Сотрудник МФЦ  __________________  '+issue.employee));
  else box.append(node('p','Источник · '+row.source+'   /   Справок выдано · '+data.issues.filter(i=>i.num===row.num).length));
  const btn=node('button',issue?'Распечатать / сохранить PDF':'Выдать справку');
  btn.className='primary';
  const requestId=crypto.randomUUID();
  btn.onclick=issue?()=>window.print():()=>run(async()=>{
    const issued=await rpc('issue',{num:row.num,request:requestId});
    if(!data.issues.some(i=>i.serial===issued.serial))data.issues.unshift(issued);
    render();
    show(issued.snapshot,issued);
  });
  if(issue||!data.locked)box.append(btn);
  if(!$('modal').open)$('modal').showModal();
}
