create table fidelity_review.coach_links(
 mailbox text primary key, digest text unique not null, expires timestamptz not null,
 issued_by uuid not null, failures int not null default 0, retry_after timestamptz);
alter table fidelity_review.coach_links enable row level security;
alter table fidelity_review.access add column method text not null default 'district email';
alter table fidelity_review.responses add column method text not null default 'district email';
create function public.fidelity_coach_link(selected text, cancel_link boolean default false)
returns text language plpgsql security definer set search_path='' as $$
declare who text; key text;
begin
 if public.is_research_admin() is not true then raise exception 'Research admin required' using errcode='42501';end if;
 select mailbox into strict who from fidelity_review.current_packets where packet->>'code'=selected;
 if cancel_link then
  delete from fidelity_review.coach_links where mailbox=who;
 else
  key:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  insert into fidelity_review.coach_links(mailbox,digest,expires,issued_by)
  values(who,encode(sha256(convert_to(key,'UTF8')),'hex'),now()+interval '14 days',auth.uid())
  on conflict(mailbox) do update set digest=excluded.digest,expires=excluded.expires,issued_by=excluded.issued_by,failures=0,retry_after=null;
 end if;
 update fidelity_review.access set session_hash=null where mailbox=who and method='personal link';
 return key;
end $$;
revoke all on function public.fidelity_coach_link(text,boolean) from public,anon;
grant execute on function public.fidelity_coach_link(text,boolean) to authenticated;

create function public.fidelity_open_link(link_digest text,code_digest text,new_session text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l fidelity_review.coach_links%rowtype;
begin
 select * into l from fidelity_review.coach_links where digest=link_digest and expires>now() and (retry_after is null or retry_after<=now()) for update;
 if not found then return null; end if;
 if code_digest is distinct from '779a4670fc38bfd8e2e02e7c6a0095dfe48bd7458e2cde241bcbf8b794f32a02' then
 update fidelity_review.coach_links set failures=(failures+1)%5,retry_after=case when failures>=4 then now()+interval '10 minutes' end where mailbox=l.mailbox;
 return null;
 end if;
 update fidelity_review.coach_links set failures=0,retry_after=null where mailbox=l.mailbox;
 insert into fidelity_review.access(mailbox,issued,window_start,sends,session_hash,session_until,method)
 values(l.mailbox,now()-interval '2 minutes',now(),0,new_session,least(now()+interval '90 minutes',l.expires),'personal link')
 on conflict(mailbox) do update set session_hash=excluded.session_hash,session_until=excluded.session_until,method=excluded.method;
 return public.fidelity_review_exchange('list',null,new_session,null,null);
end $$;
revoke all on function public.fidelity_open_link(text,text,text) from public,anon,authenticated;
grant execute on function public.fidelity_open_link(text,text,text) to service_role;
create or replace function public.fidelity_review_exchange(op text,box text,proof text,fresh text,answer jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a fidelity_review.access%rowtype; p record; who text; result jsonb;
begin
if op='issue' then
 if not exists(select from fidelity_review.current_packets where mailbox=box) or proof is null then return 'false'; end if;
 insert into fidelity_review.access as t(mailbox,issued,sends,window_start,challenge)
 values(box,now(),1,now(),proof)
 on conflict(mailbox) do update set issued=now(),attempts=0,challenge=proof,
 sends=case when t.window_start<now()-interval '1 hour' then 1 else t.sends+1 end,
 window_start=case when t.window_start<now()-interval '1 hour' then now() else t.window_start end
 where t.issued<now()-interval '60 seconds' and (t.sends<5 or t.window_start<now()-interval '1 hour');
 return to_jsonb(found);
elsif op='verify' then
 select * into a from fidelity_review.access where mailbox=box for update;
 if not found or a.challenge is null or a.attempts>=5 or a.issued<now()-interval '10 minutes' then return null; end if;
 if proof is distinct from a.challenge or fresh is null then
 update fidelity_review.access set attempts=attempts+1 where mailbox=box; return null; end if;
 update fidelity_review.access set method='district email',challenge=null,session_hash=fresh,session_until=now()+interval '90 minutes' where mailbox=box;
 who:=box;
else
 select mailbox into who from fidelity_review.access where session_hash=proof and session_until>now() for update;
 if who is null then return null; end if;
 if op='logout' then update fidelity_review.access set session_hash=null where mailbox=who; return 'true'; end if;
 if op='submit' then
 select * into p from fidelity_review.current_packets where mailbox=who and packet->>'code'=answer->>'code' and revision=answer->>'revision';
 if not found then return '{"stale":true}'; end if;
 if jsonb_typeof(answer->'ratings') is distinct from 'array' or jsonb_typeof(answer->'answers') is distinct from 'array'
 or jsonb_array_length(answer->'ratings')<>jsonb_array_length(p.packet->'items')+1
 or jsonb_array_length(answer->'answers')<>jsonb_array_length(p.packet->'questions')
 or length(answer::text)>30000 or (answer->'confirmed') is distinct from 'true'::jsonb
 or (answer->>'source') not in ('plan','partial') or answer->>'source' is null
 or exists(select from jsonb_array_elements(answer->'ratings') r where coalesce(r->>'choice','') not in ('ok','edit') or (r->>'choice'='edit' and coalesce(trim(r->>'note'),'')=''))
 or exists(select from jsonb_array_elements(answer->'answers') v where jsonb_typeof(v)<>'string' or trim(v#>>'{}')='')
 then return '{"invalid":true}'; end if;
 insert into fidelity_review.responses(case_id,mailbox,coach,revision,packet,response,method)
 values(p.cid,who,p.coach,p.revision,p.packet,answer,(select method from fidelity_review.access where mailbox=who)) on conflict do nothing;
 elsif op<>'list' then return null; end if;
end if;
select coalesce(jsonb_agg(jsonb_build_object('packet',v.packet,'revision',v.revision,'submitted',r.submitted,'response',r.response) order by v.packet->>'code'),'[]') into result
from fidelity_review.current_packets v left join fidelity_review.responses r on r.case_id=v.cid and r.revision=v.revision and r.mailbox=v.mailbox where v.mailbox=who;
return result;
end $$;
revoke all on function public.fidelity_review_exchange(text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.fidelity_review_exchange(text,text,text,text,jsonb) to service_role;

create or replace function public.fidelity_review_inbox() returns jsonb language plpgsql security definer set search_path='' as $$
begin
if public.is_research_admin() is not true then raise exception 'Research admin required' using errcode='42501'; end if;
return (select jsonb_agg(jsonb_build_object('packet',v.packet,'revision',v.revision,'coach',v.coach,'recipient',v.mailbox,'expires',(select expires from fidelity_review.coach_links where mailbox=v.mailbox),
'history',(select coalesce(jsonb_agg(to_jsonb(r)-'case_id' order by submitted desc),'[]') from fidelity_review.responses r where r.case_id=v.cid)) order by v.packet->>'code') from fidelity_review.current_packets v);
end $$;
revoke all on function public.fidelity_review_inbox() from public,anon;
grant execute on function public.fidelity_review_inbox() to authenticated;
