create or replace view training_mail_private.events as
with submissions as (
 select auth_user_id uid,id,created_at ts,case_id kind,qualified passed,teacher_fidelity_agreement f,student_behavior_agreement b from public.observer_training_attempts where source_environment='production' and ((case_id='nora' and attempt_type='practice') or (case_id='kai' and attempt_type='qualification'))
 union all select auth_user_id,id,created_at,'feedback',true,null,null from public.observer_training_feedback where source_environment='production'
 union all select auth_user_id,id,created_at,'questions',true,null,null from public.observer_training_questions where source_environment='production'
), ranked as (
 select *,row_number() over(partition by uid,kind order by ts,id) rn from submissions where uid is not null
), stages as (
 select uid,kind||'-'||id::text k,ts,case when kind='nora' then 'started' when kind='kai' then 'repeat' else kind end stage,f,b,null::numeric nf,null::numeric nb from ranked
 where (kind='nora' and rn=1) or (kind='kai' and passed=false) or kind in ('feedback','questions')
 union all
 select uid,'complete-'||uid::text,max(ts),'complete',max(f) filter(where kind='kai'),max(b) filter(where kind='kai'),max(f) filter(where kind='nora'),max(b) filter(where kind='nora')
 from (select distinct on(uid,kind) * from ranked order by uid,kind,ts desc,id desc) x group by uid having count(*)=4 and bool_and(passed is true)
)
select s.k event_key,s.ts,s.stage,s.f,s.b,s.nf,s.nb,o.observer_code code,split_part(o.display_name,' ',1) first_name
from stages s join public.research_observer_accounts a on a.auth_user_id=s.uid and a.active
join public.research_observers o on o.id=a.observer_id and o.active and o.observer_type='trained_observer'
left join public.research_observer_clearance c on c.observer_id=o.id
where coalesce(c.clearance_status,'pending')<>'revoked';
