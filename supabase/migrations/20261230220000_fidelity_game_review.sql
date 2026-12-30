create table fidelity_review.game_notes (
 id uuid primary key, case_id uuid not null references public.cases(id), mailbox text not null,
 coach text not null, method text not null, sent_at timestamptz not null default now(),
 mission_revision uuid references public.case_game_mission_draft_revisions(id),
 setup_revision uuid not null references public.case_game_setup_draft_revisions(id),
 resources_revision uuid not null references public.case_game_resource_draft_revisions(id),
 topic text not null, body text not null check(length(body) between 1 and 2500)
);
alter table fidelity_review.game_notes enable row level security;
create function public.fidelity_game_review(operation text, proof text, actor uuid, input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v record; a record; s record; r record; m record; mid uuid; note_id uuid;
begin
 if actor is not null then
  if not exists(select 1 from public.profiles where id=actor and role='research_admin' and active) or operation='feedback' then return null; end if;
  if operation='inbox' then
   return (select coalesce(jsonb_agg(jsonb_build_object('code',c.case_code,'coach',n.coach,'sent',n.sent_at,'topic',n.topic,'body',n.body,'kind',d.mission_type,'number',d.slot_number,'title',d.mission->>'title','revision',n.mission_revision,'setup',n.setup_revision,'resources',n.resources_revision,'method',n.method) order by n.sent_at desc),'[]')
   from fidelity_review.game_notes n join public.cases c on c.id=n.case_id left join public.case_game_mission_draft_revisions d on d.id=n.mission_revision);
  end if;
 else
  select mailbox,method into a from fidelity_review.access where session_hash=proof and session_until>now() for share;
  if not found then return null; end if;
  if not exists(select 1 from fidelity_review.current_packets where packet->>'code'=input->>'code' and mailbox=a.mailbox) then return null; end if;
 end if;
 select cid,mailbox,coach into v from fidelity_review.current_packets where packet->>'code'=input->>'code';
 if not found then return null; end if;
 if operation='catalog' then
  select id into s from public.case_game_setup_draft_revisions where case_id=v.cid order by created_at desc,id desc limit 1;
  select id into r from public.case_game_resource_draft_revisions where case_id=v.cid order by created_at desc,id desc limit 1;
  return jsonb_build_object('setup',s.id,'resources',r.id,'missions',(
   select coalesce(jsonb_agg(jsonb_build_object('kind',mission_type,'number',slot_number,'revision',id,'title',mission->>'title') order by mission_type,slot_number),'[]')
   from (select distinct on (mission_type,slot_number) * from public.case_game_mission_draft_revisions where case_id=v.cid
     and mission_type in ('daily','crisis','wild') and slot_number between 1 and (case when mission_type='daily' then 10 else 5 end)
     order by mission_type,slot_number,created_at desc,id desc) latest));
 end if;
 select id,setup into s from public.case_game_setup_draft_revisions where case_id=v.cid and id=(input->>'setup')::uuid;
 if not found then return null; end if;
 select id,resources into r from public.case_game_resource_draft_revisions where case_id=v.cid and id=(input->>'resources')::uuid;
 if not found then return null; end if;
 mid:=(input->>'revision')::uuid;
 if mid is not null then
  select id,mission_type,slot_number,mission into m from public.case_game_mission_draft_revisions where case_id=v.cid and id=mid;
  if not found then return null; end if;
 end if;
 if operation='play' and mid is not null then
  if mid is distinct from (select id from public.case_game_mission_draft_revisions where case_id=v.cid and mission_type=m.mission_type and slot_number=m.slot_number order by created_at desc,id desc limit 1)
  or s.id is distinct from (select id from public.case_game_setup_draft_revisions where case_id=v.cid order by created_at desc,id desc limit 1)
  or r.id is distinct from (select id from public.case_game_resource_draft_revisions where case_id=v.cid order by created_at desc,id desc limit 1) then return '{"stale":true}'; end if;
  return jsonb_build_object('mission',m.mission,'kind',m.mission_type,'number',m.slot_number,'briefing',s.setup->>'bipBriefing','resources',r.resources,'alias',(select student_alias from public.cases where id=v.cid));
 elsif operation='feedback' and actor is null then
  if coalesce(input->>'topic','') not in ('Plan alignment','Classroom realism','Clarity','Other') or coalesce(trim(input->>'body'),'')='' or length(input->>'body')>2500 then return null; end if;
  note_id:=(input->>'noteId')::uuid;
  insert into fidelity_review.game_notes(id,case_id,mailbox,coach,method,mission_revision,setup_revision,resources_revision,topic,body)
  values(note_id,v.cid,v.mailbox,v.coach,a.method,mid,s.id,r.id,input->>'topic',trim(input->>'body')) on conflict(id) do nothing;
  return '{"saved":true}';
 end if;
 return null;
end $$;
revoke all on function public.fidelity_game_review(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fidelity_game_review(text,text,uuid,jsonb) to service_role;