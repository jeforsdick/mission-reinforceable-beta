-- Frozen, minimized first-mission review capabilities. No existing authorization,
-- participant access, publication flag, source row, or study setting is changed.
create schema if not exists coach_review_private;
revoke all on schema coach_review_private from public, anon, authenticated, service_role;

create table coach_review_private.shares (
  id uuid primary key,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scope jsonb not null check (jsonb_typeof(scope) = 'object'),
  snapshot_hash text not null check (snapshot_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  created_by uuid not null,
  revoked_at timestamptz,
  revoked_by uuid,
  check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  check ((revoked_at is null) = (revoked_by is null))
);
create index coach_review_shares_case_idx on coach_review_private.shares ((scope->>'caseId'), created_at desc);
create table coach_review_private.audit (
  id bigint generated always as identity primary key,
  review_id uuid not null references coach_review_private.shares(id),
  action text not null check (action in ('issued','revoked')),
  actor_id uuid not null,
  occurred_at timestamptz not null default now()
);
alter table coach_review_private.shares enable row level security;
alter table coach_review_private.audit enable row level security;
revoke all on all tables in schema coach_review_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema coach_review_private from public, anon, authenticated, service_role;

create function coach_review_private.keep_snapshot_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'revoked_at' - 'revoked_by') is distinct from (to_jsonb(old) - 'revoked_at' - 'revoked_by')
    or old.revoked_at is not null then
    raise exception 'coach_review_snapshot_immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function coach_review_private.keep_snapshot_immutable() from public, anon, authenticated, service_role;
create trigger coach_review_snapshot_immutable before update on coach_review_private.shares
for each row execute function coach_review_private.keep_snapshot_immutable();

-- Only the server's service role can call these RPCs. Browser callers never
-- receive this role and have no grant to the private schema or these functions.
create function public.coach_review_issue(share jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (share->>'created_by')::uuid;
  case_uuid uuid := (share->'scope'->>'caseId')::uuid;
  review_uuid uuid := (share->>'id')::uuid;
  mission_uuid uuid;
  setup_uuid uuid;
  resource_uuid uuid;
  created timestamptz := (share->>'created_at')::timestamptz;
  expires timestamptz := (share->>'expires_at')::timestamptz;
begin
  if not exists (select 1 from public.profiles p where p.id = actor and p.role = 'research_admin' and p.active) then
    raise exception 'coach_review_admin_required' using errcode = '42501';
  end if;
  if share is null or jsonb_typeof(share) <> 'object'
    or created is null or expires is null or created < now() - interval '5 minutes' or created > now() + interval '1 minute'
    or expires <= created or expires > created + interval '30 days'
    or jsonb_typeof(share->'snapshot') <> 'object'
    or (share->'snapshot'->>'schemaVersion') is distinct from '1'
    or jsonb_array_length(share->'snapshot'->'daily_missions') is distinct from 1
    or (share->'snapshot'->'daily_missions'->0->>'id') is distinct from 'COACH_REVIEW_DAILY_01'
    or (share->'snapshot'->'wildcard_missions') is distinct from '[]'::jsonb
    or (share->'snapshot'->'crisis_missions') is distinct from '[]'::jsonb then
    raise exception 'coach_review_invalid_share' using errcode = '22023';
  end if;

  -- A concurrent authoring edit must force the admin to review a new snapshot.
  -- Lock the revision tables for this short transaction so latest-source checks
  -- and capability insertion are one atomic operation.
  lock table public.case_game_mission_draft_revisions, public.case_game_setup_draft_revisions,
    public.case_game_resource_draft_revisions in share mode;
  select id into mission_uuid from public.case_game_mission_draft_revisions
    where case_id = case_uuid and mission_type = 'daily' and slot_number = 1
    order by created_at desc, id desc limit 1;
  select id into setup_uuid from public.case_game_setup_draft_revisions
    where case_id = case_uuid order by created_at desc, id desc limit 1;
  select id into resource_uuid from public.case_game_resource_draft_revisions
    where case_id = case_uuid order by created_at desc, id desc limit 1;
  if mission_uuid is null or setup_uuid is null or resource_uuid is null
    or mission_uuid is distinct from (share->'scope'->>'missionRevisionId')::uuid
    or setup_uuid is distinct from (share->'scope'->>'setupRevisionId')::uuid
    or resource_uuid is distinct from (share->'scope'->>'resourceRevisionId')::uuid then
    raise exception 'coach_review_source_changed' using errcode = '40001';
  end if;
  insert into coach_review_private.shares(id, token_hash, scope, snapshot_hash, snapshot, created_at, expires_at, created_by)
  values (review_uuid, share->>'token_hash', share->'scope', share->>'snapshot_hash', share->'snapshot', created, expires, actor);
  insert into coach_review_private.audit(review_id,action,actor_id) values (review_uuid,'issued',actor);
  return jsonb_build_object('id',review_uuid);
end;
$$;

create function public.coach_review_read(submitted_token_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',s.id,'snapshot_hash',s.snapshot_hash,'snapshot',s.snapshot,
    'created_at',s.created_at,'expires_at',s.expires_at,'revoked_at',s.revoked_at)
  from coach_review_private.shares s
  where submitted_token_hash ~ '^[0-9a-f]{64}$' and s.token_hash = submitted_token_hash
    and s.revoked_at is null and s.created_at <= now() and s.expires_at > now();
$$;

create function public.coach_review_revoke(review_id uuid, actor_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = actor_id and p.role = 'research_admin' and p.active) then
    raise exception 'coach_review_admin_required' using errcode = '42501';
  end if;
  update coach_review_private.shares set revoked_at=now(), revoked_by=actor_id where id=review_id and revoked_at is null;
  if found then insert into coach_review_private.audit(review_id,action,actor_id) values (review_id,'revoked',actor_id); end if;
  return jsonb_build_object('revoked',true);
end;
$$;

create function public.coach_review_list(selected_case_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'case_id',s.scope->>'caseId',
    'mission_title',s.snapshot->'daily_missions'->0->>'title','created_at',s.created_at,'expires_at',s.expires_at,
    'revoked_at',s.revoked_at,'snapshot_hash',s.snapshot_hash,'scope',s.scope) order by s.created_at desc),'[]'::jsonb)
  from coach_review_private.shares s where s.scope->>'caseId'=selected_case_id::text;
$$;

revoke all on function public.coach_review_issue(jsonb) from public, anon, authenticated;
revoke all on function public.coach_review_read(text) from public, anon, authenticated;
revoke all on function public.coach_review_revoke(uuid,uuid) from public, anon, authenticated;
revoke all on function public.coach_review_list(uuid) from public, anon, authenticated;
grant execute on function public.coach_review_issue(jsonb) to service_role;
grant execute on function public.coach_review_read(text) to service_role;
grant execute on function public.coach_review_revoke(uuid,uuid) to service_role;
grant execute on function public.coach_review_list(uuid) to service_role;
comment on table coach_review_private.shares is 'Private frozen first-mission coach review snapshots. Hash-only revocable capabilities; never teacher activity or approval.';
notify pgrst, 'reload schema';
