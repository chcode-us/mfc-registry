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
function logout(){
  forgetTab();
  if(session) request('/auth/v1/logout?scope=local',{}).catch(()=>{});
  session=data=factor=null;
  $('modal').close();
  document.body.replaceChildren();
  location.reload();
}
async function request(path,body,method='POST',authorized=true){
  const headers={apikey,'Content-Type':'application/json'};
  if(session&&authorized) headers.Authorization='Bearer '+session.access_token;
  const response=await fetch(api+path,{method,headers,body:JSON.stringify(body),
    cache:'no-store',keepalive:path.includes('logout'),signal:AbortSignal.timeout(20000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok){
    if(data && (response.status===401 || /MFC_DENIED|MFC_MFA_REQUIRED/.test(result?.message))) logout();
    if(path.includes('refresh_token')&&[400,401,403].includes(response.status))logout();
    if(path.includes('device-login'))throw Error('Код не принят. Проверьте аутентификатор или войдите по паролю.');
    if(path.includes('pkce'))throw Error('Google не подтвердил вход. Повторите попытку.');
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
  await renew();
  return request('/rest/v1/rpc/mfc_registry',{op,p});
}
async function run(action){
  if(busy)return;
  busy=true;
  $('loginError').textContent=$('error').textContent=$('msg').textContent='';
  const buttons=[...document.querySelectorAll('button:enabled')];
  buttons.forEach(b=>b.disabled=true);
  try{await action();}
  catch(e){
    $($('modal').open?'error':data?'msg':'loginError').textContent=e instanceof TypeError || e.name==='TimeoutError'
      ?(data?'Связь прервана. Перед повторной выдачей проверьте журнал.':'Нет связи с общей базой. Проверьте сеть.'):e.message;
  }finally{busy=false;buttons.forEach(b=>b.disabled=false);}
}
function submit(id,action){
  $(id).onsubmit=e=>{
    e.preventDefault();
    const values=Object.fromEntries(new FormData(e.target));
    run(()=>action(values));
  };
}
$('exit').onclick=$('back').onclick=logout;
async function refresh(){
  data=await rpc();
  persistTab();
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
  const local=data.issues.map(i=>({key:'r:'+i.serial,mine:i.mine,group:'Регистрации',num:'Р-'+i.serial,title:'О регистрации № '+i.num+' · '+i.snapshot.title,
    date:date(i.issued),source:'Общая база',employee:i.employee,state:i.status||'Нет в архиве',issue:i}));
  return local.concat(data.archive.map(a=>({...a,key:'a:'+a.num,date:date(a.date),source:'МФЦ Справки'})));
}
let folder='all',limit=24;
const isoDay=d=>String(d||'').split('.').reverse().join('-');
function renderPortal(all){
  const pins=new Set(data.pins||[]);
  const folders=[
    ['all','Все документы',()=>true],
    ['mine','Мои выдачи',r=>r.mine],
    ['pins','Закреплённые',r=>pins.has(r.key)],
    ['online','Онлайн-отметка',r=>r.signature==='online'],
    ['void','Аннулированные',r=>r.state==='Аннулирована']
  ];
  $('groups').replaceChildren(...folders.map(([id,name,match])=>{
    const button=action(name+' · '+all.filter(match).length,()=>{folder=id;limit=24;render();},folder===id);
    button.setAttribute('aria-pressed',String(folder===id));
    return button;
  }));
  const current=$('category').value;
  const cats=[...new Set(all.map(r=>r.group).filter(Boolean))].sort();
  $('category').replaceChildren(new Option('Все категории',''),...cats.map(s=>new Option(s,s)));
  if(cats.includes(current))$('category').value=current;
  const match=folders.find(f=>f[0]===folder)[2];
  return r=>match(r)&&(!$('category').value||$('category').value===r.group)&&
    (!$('from').value||isoDay(r.date)>=$('from').value)&&(!$('until').value||isoDay(r.date)<=$('until').value);
}
function documentCard(r){
  const card=node('article','');
  const top=node('div','');
  const pinned=(data.pins||[]).includes(r.key);
  const pin=action(pinned?'★ Открепить':'☆ Закрепить',()=>run(async()=>{
    const on=await rpc('pin',{num:r.key,on:!pinned});
    const pins=new Set(data.pins||[]);
    if(on)pins.add(r.key);else pins.delete(r.key);
    data.pins=[...pins];render();
  }));
  pin.setAttribute('aria-pressed',String(pinned));
  top.append(node('span',r.source),pin);
  const state=node('span',r.state);
  state.className=r.state==='Аннулирована'?'void':'valid';
  card.append(top,node('h3',r.title),node('p','№ '+r.num+' · '+r.date),
    node('p',r.applicant||r.issue?.snapshot.company||'Заявитель не указан'),node('p',r.employee),state);
  card.append(action(r.issue&&r.state==='Выдана'?'Открыть и распечатать':'Открыть документ',()=>r.issue?preview(r.issue.snapshot,r.issue):archiveDetails(r)));
  return card;
}
function archiveDetails(r){
  resetPaper();
  $('entry').hidden=true;
  $('error').textContent='';
  const box=$('detail');
  box.replaceChildren(node('small',r.source),node('h2',r.title));
  const dl=node('dl','');
  for(const [name,value] of [['Номер',r.num],['Дата',r.date],['Статус',r.state],['Заявитель',r.applicant],
    ['Сотрудник',r.employee],['Категория',r.group],['Подписание',r.signature==='online'?'Онлайн-отметка':r.signature==='paper'?'На бумаге':'—']])
    dl.append(node('dt',name),node('dd',value||'—'));
  const link=node('a','Перейти в МФЦ Справки ↗');
  link.href=archiveURL;link.target='_blank';link.rel='noopener';
  const copy=action('Скопировать номер',async()=>{
    try{await navigator.clipboard.writeText(r.num);copy.textContent='Номер скопирован';}
    catch{$('error').textContent='Выделите номер и скопируйте вручную.';}
  });
  box.append(dl,copy,node('p','Чтобы открыть оригинал, найдите этот номер в разделе «МоиДокументы» исходного приложения.'),link);
  $('modal').showModal();
}
function render(){
  const regs=view==='rows';
  $('rows').classList.toggle('active',regs);
  const portal=view==='portal';
  $('desk').classList.toggle('archive-mode',portal);
  $('heading').hidden=portal;
  if(portal){
    const records=documents(),today=date(new Date().toISOString());
    $('totals').replaceChildren(...[
      ['Всего документов',records.length],['Оформлено сегодня',records.filter(r=>r.date===today&&r.state!=='Аннулирована').length],
      ['Мои выдачи',records.filter(r=>r.mine).length],['Аннулировано',records.filter(r=>r.state==='Аннулирована').length]
    ].map(([label,n])=>{const el=node('div','');el.append(node('strong',n),node('span',label));return el;}));
  }
  $('portal').classList.toggle('active',portal);
  $('docs').classList.toggle('active',view==='docs');
  $('heading').textContent=portal?'Мои документы':'Общий реестр';
  $('folders').hidden=$('cards').hidden=!portal;
  $('grid').hidden=portal;
  $('more').hidden=true;
  $('search').placeholder=regs?'Номер, название, ИНН или состояние':'Номер, название, заявитель или сотрудник';
  const all=regs?data.rows:documents();
  $('rows').textContent='Регистрации · '+data.rows.length;
  $('docs').textContent='Журнал справок · '+(data.issues.length+data.archive.length);
  const origin=$('source').value;
  const origins=[...new Set(all.map(r=>r.source))];
  $('source').replaceChildren(new Option('Все источники',''),...origins.map(s=>new Option(s,s)));
  if(origins.includes(origin))$('source').value=origin;
  const old=$('filter').value;
  const states=[...new Set(all.map(r=>r.state).filter(Boolean))].sort();
  $('filter').replaceChildren(new Option('Все состояния',''),...states.map(s=>new Option(s,s)));
  if(states.includes(old)) $('filter').value=old;
  const normalize=value=>String(value).toLowerCase().replaceAll('ё','е');
  const words=normalize($('search').value).trim().split(/\s+/);
  const matches=portal?renderPortal(all):()=>true;
  const items=all.filter(r=>{
    if(!matches(r))return false;
    if($('source').value && r.source!==$('source').value)return false;
    if($('filter').value && r.state!==$('filter').value)return false;
    const haystack=normalize([r.num,r.title,r.date,r.employee,r.company,r.state,r.note,r.applicant,r.group,r.source,r.issue?.snapshot.company].join(' '));
    return words.every(w=>haystack.includes(w));
  });
  const sort=$('order').value;
  const day=r=>String(r.date||'').split('.').reverse().join('');
  if(sort==='title'||sort==='num')items.sort((a,b)=>String(a[sort]).localeCompare(String(b[sort]),'ru',{numeric:true}));
  else if(!regs)items.sort((a,b)=>day(b).localeCompare(day(a)));
  $('clear').hidden=!($('search').value||$('filter').value||$('source').value||sort!=='recent'||(portal&&(folder!=='all'||$('from').value||$('until').value||$('category').value)));
  $('empty').hidden=items.length>0;
  $('count').textContent=(data.locked?'Только просмотр · ':'')+'Найдено '+items.length+' из '+all.length;
  if(portal){
    $('cards').replaceChildren(...items.slice(0,limit).map(documentCard));
    $('more').hidden=items.length<=limit;
    return;
  }
  $('cards').replaceChildren();
  const header=document.createElement('tr');
  for(const label of (regs?['Номер','Вид и название','ИНН и № сотрудника','Состояние','Карточка']:
    ['Номер','Справка','Дата','Сотрудник','Статус','Источник'])) header.append(node('th',label));
  $('head').replaceChildren(header);
  $('list').replaceChildren(...items.map(r=>{
    const row=document.createElement('tr');
    for(const val of (regs?[r.num,r.title,r.company,r.state]:[r.num,r.title,r.date,r.employee,r.state])) row.append(node('td',val));
    const td=document.createElement('td');
    if(regs||r.issue){
      const btn=node('button',regs?'Открыть':r.state==='Выдана'?'Общая база · Печать':'Общая база · Просмотр');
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
  view=viewName;persistTab();folder='all';limit=24;
  $('from').value=$('until').value=$('category').value='';
  $('order').value='recent';
  $('source').value=$('search').value=$('filter').value='';
  render();
}
$('more').onclick=()=>{limit+=24;render();};
$('today').onclick=()=>{$('from').value=$('until').value=isoDay(date(new Date().toISOString()));render();};
$('from').onchange=$('until').onchange=$('category').onchange=()=>{limit=24;render();};
for(const id of ['rows','docs','portal']) $(id).onclick=()=>change(id);
$('search').oninput=$('source').onchange=$('order').onchange=$('filter').onchange=render;
$('clear').onclick=()=>change(view);
addEventListener('keydown',e=>{
  if(!data||$('modal').open||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('input,textarea,select'))return;
  if(e.key==='/'){e.preventDefault();$('search').focus();}
});
$('refresh').onclick=()=>run(refresh);
setInterval(()=>{if(data&&!busy&&!document.hidden&&!$('modal').open)run(refresh);},60000);
$('close').onclick=()=>$('modal').close();
$('modal').oncancel=e=>{if(busy)e.preventDefault();};
let addRequest;
$('add').onclick=()=>{
  addRequest=crypto.randomUUID();
  $('entry').reset();
  $('entry').hidden=false;
  $('detail').replaceChildren();
  $('error').textContent='';
  $('modal').showModal();
};
submit('entry',async fields=>{
  const num=await rpc('add',{...fields,request:addRequest});
  $('modal').close();
  try{await refresh();}
  catch{
    $('msg').textContent='Регистрация № '+num+' сохранена. Обновите список, чтобы открыть карточку.';
    return;
  }
  change('rows');
  const row=data.rows.find(r=>r.num===num);
  if(row)show(row);
});
const formats=[
  ['a4','A4 · полный лист','210 × 297 мм'],
  ['half','½ A4 · верхняя половина','Бланк 190 × 128 мм в верхней половине A4'],
  ['a5','A5 · отдельный лист','148 × 210 мм']
];
let mode='a4';
try{
  const saved=localStorage.getItem('registry.format');
  if(formats.some(f=>f[0]===saved))mode=saved;
}catch{}
function action(label,fn,primary=false){
  const btn=node('button',label);
  btn.type='button';
  btn.onclick=fn;
  if(primary)btn.className='primary';
  return btn;
}
function resetPaper(){
  $('paper').replaceChildren();
  $('modal').classList.remove('wide');
}
$('modal').onclose=()=>{if(!$('modal').open)resetPaper();};
function fields(row){
  return [['Регистрационный номер',row.num],['Вид и название',row.title],
    ['ИНН фирмы и № сотрудника',row.company],['Состояние',row.state],['Отзыв или примечание',row.note||'—']];
}
function show(row,issue){
  if(issue)return preview(issue.snapshot,issue);
  resetPaper();
  $('entry').hidden=true;
  $('error').textContent='';
  const box=$('detail');
  box.replaceChildren(node('small','ОБЩАЯ БАЗА МФЦ'),node('h2','Регистрация № '+row.num));
  const dl=document.createElement('dl');
  for(const [key,val] of fields(row))dl.append(node('dt',key),node('dd',val));
  box.append(dl,node('p','Источник · '+row.source));
  if(!data.locked)box.append(action('Оформить справку',()=>preview(row),true));
  const history=data.issues.filter(i=>i.num===row.num);
  box.append(node('h3','История выдачи · '+history.length));
  if(!history.length)box.append(node('p','Справки ещё не выдавались.'));
  for(const i of history)box.append(action('Р-'+i.serial+' · '+date(i.issued)+' · '+i.employee,()=>preview(i.snapshot,i)));
  if(!$('modal').open)$('modal').showModal();
}
function verification(issue){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(issue?.token))return null;
  return archiveURL+'#verify='+issue.token;
}
function qrPanel(issue){
  const link=verification(issue);
  if(!link)return node('span','Проверка недоступна');
  const code=qrcode(0,'M');
  code.addData(link,'Byte');
  code.make();
  const a=node('a','');
  a.href=link;a.target='_blank';a.rel='noopener';a.className='qr';
  a.innerHTML=code.createSvgTag({cellSize:2,margin:8,scalable:true});
  a.append(node('span','Проверить в реестре МФЦ\nКод сверки · '+issue.token.slice(0,8)));
  return a;
}
function sheet(row,issue){
  const page=node('section','');
  page.className='sheet';
  const heading=node('div','Общая база МФЦ');
  heading.append(node('span',issue?date(issue.issued):'Предпросмотр'));
  page.append(heading,node('h2','Справка о регистрации'+(issue?' № Р-'+issue.serial:'')));
  for(const [label,value] of fields(row)){
    const line=node('p','');
    line.append(node('strong',label+'  '),node('span',value));
    page.append(line);
  }
  const footer=node('footer','');
  footer.append(node('span','Сотрудник МФЦ     __________________     '+(issue?.employee||data.employee)));
  if(issue)footer.append(qrPanel(issue));
  page.append(footer);
  return page;
}
function preview(row,issue){
  const modal=$('modal'),box=$('detail');
  resetPaper();
  modal.classList.add('wide');
  $('entry').hidden=true;
  $('error').textContent='';
  const select=document.createElement('select');
  select.id='print-mode';
  for(const [id,title] of formats)select.append(new Option(title,id));
  const label=node('label','Формат печати');
  label.append(select);
  const hint=node('p',''),surface=node('div','');
  surface.className='preview';
  surface.append(sheet(row,issue));
  const actions=node('div','');
  actions.className='actions';
  const printable=issue?.status==='Выдана'&&!!verification(issue);
  if(printable){
    $('paper').append(sheet(row,issue));
    actions.append(action('Печать / PDF',()=>run(async()=>{
      const status=await request('/rest/v1/rpc/mfc_verify',{code:issue.token},'POST',false);
      if(status!=='issued'){
        issue.status=status==='revoked'?'Аннулирована':'Нет в архиве';
        render();preview(row,issue);return;
      }
      await document.fonts.ready;
      if(modal.open)window.print();
    }),true));
  }else if(!issue){
    const requestId=crypto.randomUUID();
    actions.append(action('Выдать справку',()=>run(async()=>{
      const issued=await rpc('issue',{num:row.num,request:requestId});
      if(!data.issues.some(i=>i.serial===issued.serial))data.issues.unshift(issued);
      render();
      preview(issued.snapshot,issued);
    }),true));
  }
  actions.append(action('К карточке',()=>show(data.rows.find(r=>r.num===row.num)||row)));
  box.replaceChildren(node('h2',issue?(printable?'Справка выдана':issue.status==='Аннулирована'?'Справка аннулирована':'Запись не подтверждена'):'Предпросмотр справки'),label,hint,surface,
    node('p',issue?(printable?'Справка в «МоиДокументы». Повторная печать сохранит номер и QR-код.':'Печать недоступна. Закройте окно и обновите реестр.'):'Номер будет присвоен при выдаче. После этого можно распечатать бланк или сохранить PDF.'),actions);
  const apply=()=>{
    surface.dataset.mode=$('paper').dataset.mode=mode;
    hint.textContent=formats.find(f=>f[0]===mode)[2]+'. Масштаб 100%, без колонтитулов. Длинный текст продолжится на следующей странице.';
  };
  select.value=mode;
  select.onchange=()=>{
    mode=select.value;
    try{localStorage.setItem('registry.format',mode);}catch{}
    apply();
  };
  apply();
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
