create table mfc_private.registrations (
  num text primary key check (length(trim(num)) between 1 and 80),
  title text not null check (length(trim(title)) between 1 and 300),
  company text not null check (length(trim(company)) between 1 and 200),
  state text not null check (length(trim(state)) between 1 and 100),
  note text not null default '' check (length(note)<=3000),
  added timestamptz not null default now(),
  author uuid, source text not null default 'МФЦ'
);
create unique index registrations_num_ci on mfc_private.registrations(lower(trim(num)));
create table mfc_private.registration_issues (
  serial bigint generated always as identity primary key,
  num text not null references mfc_private.registrations(num),
  issued timestamptz not null default now(),
  author uuid not null, employee text not null,
  request_id uuid not null unique, snapshot jsonb not null
);
create index registration_issues_num on mfc_private.registration_issues(num);
alter table mfc_private.registrations enable row level security;
alter table mfc_private.registration_issues enable row level security;
revoke all on mfc_private.registrations, mfc_private.registration_issues from public, anon, authenticated;

create table mfc_private.registry_pins (
  owner uuid not null,
  doc_key text not null,
  primary key(owner,doc_key)
);
alter table mfc_private.registry_pins enable row level security;
revoke all on mfc_private.registry_pins from public,anon,authenticated;

alter table mfc_private.registrations add column add_request uuid;
create unique index registrations_request on mfc_private.registrations(author,add_request) where add_request is not null;
create index registrations_numeric on mfc_private.registrations ((num::numeric)) where num ~ '^[0-9]+$';
create function mfc_private.publish_registration(d mfc_private.registration_issues)
returns void language plpgsql set search_path='' as $fn$
declare
  number text := 'Р-'||d.serial::text;
  profile mfc_private.staff;
  office jsonb;
  form jsonb;
begin
  select * into profile from mfc_private.staff where id=d.author;
  select offices->0 into strict office from mfc_private.settings where singleton;
  if office is null then raise exception 'MFC_OFFICE'; end if;
  form:=jsonb_build_object('id','mfc-registry','num','ОБ-001','code','РЕГ-001','group','Общие',
    'title','Справка о регистрации объекта','anonymous',true,
    'body',E'Объект: {Заявитель}\nРегистрационный номер: {Регистрация}\nИНН фирмы и № сотрудника: {Организация}\nСостояние: {Состояние}\nПримечание: {Примечание}',
    'fields','[{"name":"Регистрация","type":"text","required":true},{"name":"Организация","type":"text","required":true},{"name":"Состояние","type":"text","required":true},{"name":"Примечание","type":"text","required":false}]'::jsonb);
  insert into mfc_private.records(id,issued_by,created,body)
  values(number,d.author,d.issued,jsonb_build_object(
    'id',number,'created',to_char(d.issued at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'date',to_char(d.issued at time zone 'Europe/Samara','YYYY-MM-DD'),
    'applicant',d.snapshot->>'title','staff',d.author,'name',d.employee,
    'desk',coalesce(profile.desk::text,''),'job',coalesce(profile.job,'Сотрудник МФЦ'),
    'signature','paper','status','Выдана','office',office,'template',form,
    'values',jsonb_build_array(d.num,d.snapshot->>'company',d.snapshot->>'state',coalesce(d.snapshot->>'note',''))));
  update mfc_private.settings set rev=rev+1 where singleton;
end $fn$;
revoke all on function mfc_private.publish_registration(mfc_private.registration_issues) from public,anon,authenticated;

lock table mfc_private.registration_issues in share row exclusive mode;
do $backfill$
declare d mfc_private.registration_issues;
begin
  for d in select * from mfc_private.registration_issues loop
    perform mfc_private.publish_registration(d);
  end loop;
end $backfill$;

create or replace function public.mfc_registry(op text default 'read', p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  u mfc_private.staff := mfc_private.actor();
  n text := trim(p->>'num');
  locked boolean;
  r mfc_private.registrations;
  doc mfc_private.registration_issues;
begin
  if u.role is null or u.role not in ('admin','operator') then raise exception 'MFC_DENIED'; end if;
  select archive_only into strict locked from mfc_private.settings where singleton;
  if op='pin' then
    if not exists(select 1 from mfc_private.records where 'a:'||(body->>'id')=n)
       and not exists(select 1 from mfc_private.registration_issues where 'r:'||serial::text=n)
    then raise exception 'UNKNOWN_DOCUMENT'; end if;
    if p->'on'='true'::jsonb then
      insert into mfc_private.registry_pins(owner,doc_key) values(u.id,n) on conflict do nothing;
    elsif p->'on'='false'::jsonb then
      delete from mfc_private.registry_pins where owner=u.id and doc_key=n;
    else raise exception 'INVALID_PIN'; end if;
    return p->'on';
  end if;
  if op='read' then
    return jsonb_build_object('employee',u.name,'locked',locked,
      'pins',coalesce((select jsonb_agg(doc_key) from mfc_private.registry_pins where owner=u.id),'[]'),
      'rows',coalesce((select jsonb_agg(to_jsonb(a)-'author'-'add_request' order by added desc,num) from mfc_private.registrations a),'[]'),
      'issues',coalesce((select jsonb_agg((to_jsonb(i)-'author'-'request_id') || jsonb_build_object('mine',i.author=u.id,'token',a.token,'status',a.body->>'status') order by i.serial desc) from mfc_private.registration_issues i left join mfc_private.records a on a.id='Р-'||i.serial::text),'[]'),
      'archive',coalesce((select jsonb_agg(jsonb_build_object('num',body->>'id','title',body#>>'{template,title}',
        'mine',issued_by=u.id,'applicant',body->>'applicant','group',body#>>'{template,group}',
        'signature',body->>'signature','date',body->>'date','state',body->>'status','employee',body->>'name') order by created desc)
        from mfc_private.records a where not exists (select 1 from mfc_private.registration_issues i where a.id='Р-'||i.serial::text)),'[]'));
  end if;
  if locked is distinct from false then raise exception 'MFC_LOCKED'; end if;
  if op='add' then
    lock table mfc_private.registrations in share row exclusive mode;
    select num into n from mfc_private.registrations
      where author=u.id and add_request=(p->>'request')::uuid;
    if not found then
      select (coalesce(max(num::numeric),0)+1)::text into n
        from mfc_private.registrations where num ~ '^[0-9]+$';
      insert into mfc_private.registrations(num,title,company,state,note,author,add_request)
      values(n,trim(p->>'title'),trim(p->>'company'),trim(p->>'state'),coalesce(trim(p->>'note'),''),u.id,(p->>'request')::uuid);
    end if;
    return to_jsonb(n);
  elsif op='issue' then
    select * into strict r from mfc_private.registrations where num=n;
    insert into mfc_private.registration_issues(num,author,employee,request_id,snapshot)
    values(n,u.id,u.name,(p->>'request')::uuid,to_jsonb(r)-'author'-'add_request')
    on conflict(request_id) do nothing returning * into doc;
    if found then
      perform mfc_private.publish_registration(doc);
    else
      select * into strict doc from mfc_private.registration_issues
        where request_id=(p->>'request')::uuid and author=u.id and num=n;
    end if;
    return (select (to_jsonb(doc)-'author'-'request_id') || jsonb_build_object('mine',true,'token',a.token,'status',a.body->>'status')
            from mfc_private.records a where a.id='Р-'||doc.serial::text);
  end if;
  raise exception 'UNKNOWN_OPERATION';
end $$;
revoke all on function public.mfc_registry(text,jsonb) from public,anon;
grant execute on function public.mfc_registry(text,jsonb) to authenticated;
