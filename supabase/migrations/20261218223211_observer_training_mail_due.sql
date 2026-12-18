create function public.mr_training_mail_due() returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from training_mail_private.events e join public.research_observers o on o.observer_code=e.code join public.research_observer_accounts a on a.observer_id=o.id and a.active where a.auth_user_id=auth.uid() and not exists(select 1 from training_mail_private.processed p where p.event_key=e.event_key))
$$;
revoke all on function public.mr_training_mail_due() from public,anon;
grant execute on function public.mr_training_mail_due() to authenticated;