create schema if not exists fidelity_review;
revoke all on schema fidelity_review from public, anon, authenticated;
create table fidelity_review.assignments(
 case_id uuid primary key references public.cases(id), mailbox text not null,
 questions jsonb not null, enabled boolean not null default true
);
create table fidelity_review.access(
 mailbox text primary key, issued timestamptz not null, sends int not null, window_start timestamptz not null,
 challenge text, attempts int default 0, session_hash text, session_until timestamptz
);
create table fidelity_review.responses(
 id uuid primary key default gen_random_uuid(),case_id uuid not null references public.cases(id),
 mailbox text not null, coach text not null, submitted timestamptz not null default now(),
 packet jsonb not null, response jsonb not null, revision text not null, unique(case_id,mailbox,revision)
);
alter table fidelity_review.assignments enable row level security;
alter table fidelity_review.access enable row level security;
alter table fidelity_review.responses enable row level security;

insert into fidelity_review.assignments(case_id,mailbox,questions)
select c.id,lower(trim(i.coach_email)),to_jsonb(case c.case_code
when 'CASE-001' then array[
'How much work earns a reward? What tells the observer the work is finished, and what should the teacher provide?',
'Which early signs call for support? Please check raised voice, repeated refusal, pushing work away and moving toward the exit. What marks a new episode?',
'During work, should the teacher offer a fidget first and then a break? What changes between activities, and when should staff take over?',
'Which examples of property misuse and aggression fit this plan? Any exceptions or safety limits for observation?']
when 'CASE-002' then array[
'How can we recognize the assigned seat, and when should we expect feedback on the individual checklist?',
'Is verbal refusal an early cue to prompt help, a break, alternative work or coping? Which statements count as refusal in the current plan?',
'Is the current break routine to contact support and offer an activity while waiting? What happens if support is delayed?',
'Where is the boundary for elopement, which departures are allowed and who supervises if the student leaves?']
when 'CASE-003' then array[
'Is an individualized function-based plan currently in use? What is its effective date, and where can Jess review it securely? Please flag anything still being developed.',
'For throwing, aggression and leaving the area, what is the suspected function of each and which replacement response should staff support?',
'When should the teacher give positive attention independent of behavior? What would count as a missed opportunity?',
'When do the class chart, menu or praise apply? What should the teacher do when the student asks for help or a break?',
'What area counts as leaving during instruction? Are there any safety or supervision limits for observations?']
when 'CASE-004' then array[
'Before which group activities should the teacher review expectations and how to ask for help? Which social skills should the teacher reinforce?',
'Does the teacher provide positive attention every 10 minutes? When does timing start or reset?',
'When should the teacher offer a star, and how can observers tell it is due? Please clarify 30 minutes versus a 30–60 minute window.',
'After yelling or property misuse, when should the teacher offer help, a prompt or a classroom break? Which steps belong to other staff?',
'Do throwing and eating nonfood materials belong under property misuse? Are there exclusions or safety limits to flag?'] end)
from public.cases c join public.case_intake i on i.case_id=c.id
where c.case_code in ('CASE-001','CASE-002','CASE-003','CASE-004') and c.archived_at is null
and lower(trim(i.coach_email)) like '%@graniteschools.org'
and exists(select from public.intake_requests r where r.converted_case_id=c.id and r.status='converted' and lower(trim(r.coach_email))=lower(trim(i.coach_email)));
do $$ begin if (select count(*) from fidelity_review.assignments)<>4 then raise exception 'check intake links'; end if; end $$;

create view fidelity_review.current_packets as
select b.*,encode(sha256(convert_to(packet::text,'UTF8')),'hex') as revision from (
select c.id as cid,a.mailbox,i.coach_name as coach,jsonb_build_object(
'code',c.case_code,'teacher',upper(left(trim(i.teacher_name),1)||left(regexp_replace(trim(i.teacher_name),'^.*[[:space:]]',''),1)),
'routine',s.target_routine,'behavior',s.target_behavior_definition,'items',k.items,'questions',a.questions) packet
from fidelity_review.assignments a join public.cases c on c.id=a.case_id
join public.case_intake i on i.case_id=c.id and lower(trim(i.coach_email))=a.mailbox
join research_spring_private.observer_checklists k on k.case_id=c.id
join public.research_observation_setup s on s.case_id=c.id
where a.enabled and c.archived_at is null and jsonb_array_length(k.items)>0
and a.mailbox=(select lower(trim(r.coach_email)) from public.intake_requests r where r.converted_case_id=c.id and r.status='converted' order by converted_at desc nulls last limit 1)
) b;

create function public.fidelity_review_exchange(op text,box text,proof text,fresh text,answer jsonb)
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
 update fidelity_review.access set challenge=null,session_hash=fresh,session_until=now()+interval '90 minutes' where mailbox=box;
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
 insert into fidelity_review.responses(case_id,mailbox,coach,revision,packet,response)
 values(p.cid,who,p.coach,p.revision,p.packet,answer) on conflict do nothing;
 elsif op<>'list' then return null; end if;
end if;
select coalesce(jsonb_agg(jsonb_build_object('packet',v.packet,'revision',v.revision,'submitted',r.submitted,'response',r.response) order by v.packet->>'code'),'[]') into result
from fidelity_review.current_packets v left join fidelity_review.responses r on r.case_id=v.cid and r.revision=v.revision and r.mailbox=v.mailbox where v.mailbox=who;
return result;
end $$;
revoke all on function public.fidelity_review_exchange(text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.fidelity_review_exchange(text,text,text,text,jsonb) to service_role;

create function public.fidelity_review_inbox() returns jsonb language plpgsql security definer set search_path='' as $$
begin
if public.is_research_admin() is not true then raise exception 'Research admin required' using errcode='42501'; end if;
return (select jsonb_agg(jsonb_build_object('packet',v.packet,'revision',v.revision,'coach',v.coach,
'history',(select coalesce(jsonb_agg(to_jsonb(r)-'case_id' order by submitted desc),'[]') from fidelity_review.responses r where r.case_id=v.cid)) order by v.packet->>'code') from fidelity_review.current_packets v);
end $$;
revoke all on function public.fidelity_review_inbox() from public,anon;
grant execute on function public.fidelity_review_inbox() to authenticated;
