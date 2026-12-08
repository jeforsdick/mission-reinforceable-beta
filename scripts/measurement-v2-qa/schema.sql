-- Disposable PostgreSQL QA contract. NOT a Supabase migration.
-- Run only in a freshly created database named mr_measurement_qa.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'mr_measurement_qa' THEN RAISE EXCEPTION 'QA database only'; END IF;
END $$;
CREATE SCHEMA mr_measurement_qa;
REVOKE ALL ON SCHEMA mr_measurement_qa FROM PUBLIC;
CREATE TABLE mr_measurement_qa.assignments (
 observation_key text NOT NULL CHECK (observation_key LIKE 'fictional-%'),
 observer_key text NOT NULL CHECK (observer_key IN ('fictional-A','fictional-B')),
 guide_version text NOT NULL CHECK (guide_version LIKE 'fictional-%'),
 targets jsonb NOT NULL CHECK (jsonb_typeof(targets)='array'),
 PRIMARY KEY(observation_key,observer_key)
);
CREATE TABLE mr_measurement_qa.submissions (
 observation_key text NOT NULL,
 observer_key text NOT NULL,
 raw_record jsonb NOT NULL,
 summary jsonb NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(observation_key,observer_key),
 FOREIGN KEY(observation_key,observer_key) REFERENCES mr_measurement_qa.assignments(observation_key,observer_key)
);
ALTER TABLE mr_measurement_qa.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE mr_measurement_qa.submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mr_measurement_qa FROM PUBLIC;
CREATE FUNCTION mr_measurement_qa.require(ok boolean,msg text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%', msg USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION mr_measurement_qa.pct(n bigint,d bigint) RETURNS numeric
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$ SELECT 100.0*n/nullif(d,0) $$;
CREATE FUNCTION mr_measurement_qa.nonempty_string(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$ SELECT jsonb_typeof(v)='string' AND length(btrim(v#>>'{}'))>0 $$;
CREATE FUNCTION mr_measurement_qa.contains_time(w jsonb, seconds numeric) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT seconds >= (w->>'start_seconds')::numeric AND (seconds < (w->>'end_seconds')::numeric OR (seconds=1800 AND (w->>'end_seconds')::numeric=1800))
$$;
CREATE FUNCTION mr_measurement_qa.compute_summary(r jsonb, trusted_targets jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 t jsonb; e jsonb; w jsonb; k text; target_id text; expected text; es jsonb;
 c bigint; n bigint; u bigint; wc bigint; sc bigint;
 correct_total bigint:=0; incorrect_total bigint:=0; unobs_total bigint:=0;
 item_correct bigint:=0; item_scoreable bigint:=0; all_absent boolean:=true;
 occurred bigint; absent bigint; not_observed bigint; by_target jsonb:='[]'::jsonb;
 anchor numeric; scored numeric; start_s numeric; end_s numeric;
BEGIN
 PERFORM mr_measurement_qa.require(jsonb_typeof(r)='object' AND r->>'measurement_version'='mr-observation-v2-draft-1','Invalid measurement version');
 PERFORM mr_measurement_qa.require(r->'duration_seconds'='1800'::jsonb AND r->'interval_seconds'='15'::jsonb,'Invalid session duration');
 PERFORM mr_measurement_qa.require(mr_measurement_qa.nonempty_string(r->'started_at'),'Missing start time');
 -- Require explicit UTC/offset. Parsing checks dates without silently accepting malformed text.
 PERFORM mr_measurement_qa.require((r->>'started_at') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$','Invalid start time');
 PERFORM (r->>'started_at')::timestamptz;
 PERFORM mr_measurement_qa.require(r->'targets'=trusted_targets AND jsonb_typeof(trusted_targets)='array','Guide snapshot mismatch');
 PERFORM mr_measurement_qa.require(jsonb_array_length(trusted_targets)>0,'No targets');
 PERFORM mr_measurement_qa.require(jsonb_typeof(r->'events')='array' AND jsonb_typeof(r->'unobservable_windows')='array' AND jsonb_typeof(r->'target_reviews')='object' AND jsonb_typeof(r->'interval_scores')='array','Incomplete raw record');
 PERFORM mr_measurement_qa.require(jsonb_array_length(r->'events')<=300 AND jsonb_array_length(r->'unobservable_windows')<=300,'QA payload too large');
 PERFORM mr_measurement_qa.require(jsonb_array_length(r->'interval_scores')=120,'Resolve 120 intervals');
 PERFORM mr_measurement_qa.require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'interval_scores') q(v) WHERE jsonb_typeof(q.v)<>'string' OR q.v#>>'{}' NOT IN ('occurred','did_not_occur','not_observed')),'Invalid interval score');
 PERFORM mr_measurement_qa.require((SELECT count(*) FROM jsonb_object_keys(r->'target_reviews'))=jsonb_array_length(trusted_targets),'Every target requires explicit review');
 PERFORM mr_measurement_qa.require((SELECT count(DISTINCT q.v->>'id') FROM jsonb_array_elements(trusted_targets) q(v))=jsonb_array_length(trusted_targets),'Duplicate or missing target key');
 FOR t IN SELECT value FROM jsonb_array_elements(trusted_targets) LOOP
  FOREACH k IN ARRAY ARRAY['id','description','opportunity','correct','incorrect','repeat_rule','exclusions','time_anchor'] LOOP
   PERFORM mr_measurement_qa.require(mr_measurement_qa.nonempty_string(t->k),'Incomplete guide definition');
  END LOOP;
 END LOOP;
 PERFORM mr_measurement_qa.require((SELECT count(DISTINCT q.v->>'event_id') FROM jsonb_array_elements(r->'events') q(v))=jsonb_array_length(r->'events'),'Duplicate or missing event ID');
 FOR e IN SELECT value FROM jsonb_array_elements(r->'events') LOOP
  PERFORM mr_measurement_qa.require(mr_measurement_qa.nonempty_string(e->'event_id') AND EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_targets) q(v) WHERE q.v->>'id'=e->>'target_id'),'Invalid event ID or target');
  PERFORM mr_measurement_qa.require(jsonb_typeof(e->'anchor_seconds')='number' AND jsonb_typeof(e->'scored_seconds')='number','Timestamps must be numeric');
  anchor:=(e->>'anchor_seconds')::numeric;scored:=(e->>'scored_seconds')::numeric;
  PERFORM mr_measurement_qa.require(anchor>=0 AND scored>=anchor AND scored<=1800,'Invalid event time');
  PERFORM mr_measurement_qa.require(e->>'implementation' IN ('implemented','not_implemented','unobservable'),'Invalid implementation classification');
  IF e->>'implementation'='implemented' THEN
   PERFORM mr_measurement_qa.require(e->>'desired_outcome' IN ('yes','no','unclear'),'Correct event needs desired outcome');
  ELSE
   PERFORM mr_measurement_qa.require(e->>'desired_outcome' IS NULL,'Desired outcome not applicable');
  END IF;
  IF e->>'implementation'='unobservable' THEN
   PERFORM mr_measurement_qa.require(mr_measurement_qa.nonempty_string(e->'reason'),'Unobservable event needs reason');
  END IF;
 END LOOP;
 FOR w IN SELECT value FROM jsonb_array_elements(r->'unobservable_windows') LOOP
  PERFORM mr_measurement_qa.require(EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_targets) q(v) WHERE q.v->>'id'=w->>'target_id'),'Invalid window target');
  PERFORM mr_measurement_qa.require(jsonb_typeof(w->'start_seconds')='number' AND jsonb_typeof(w->'end_seconds')='number','Window timestamps must be numeric');
  start_s:=(w->>'start_seconds')::numeric;end_s:=(w->>'end_seconds')::numeric;
  PERFORM mr_measurement_qa.require(start_s>=0 AND end_s>start_s AND end_s<=1800 AND mr_measurement_qa.nonempty_string(w->'reason'),'Invalid unobservable window');
  PERFORM mr_measurement_qa.require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'events') q(v) WHERE q.v->>'target_id'=w->>'target_id' AND mr_measurement_qa.contains_time(w,(q.v->>'anchor_seconds')::numeric)),'Event overlaps own unobservable occurrence period');
 END LOOP;
 FOR t IN SELECT value FROM jsonb_array_elements(trusted_targets) LOOP
  target_id:=t->>'id';
  SELECT count(*) FILTER(WHERE q.v->>'implementation'='implemented'),count(*) FILTER(WHERE q.v->>'implementation'='not_implemented'),count(*) FILTER(WHERE q.v->>'implementation'='unobservable') INTO c,n,u FROM jsonb_array_elements(r->'events') q(v) WHERE q.v->>'target_id'=target_id;
  SELECT count(*) INTO wc FROM jsonb_array_elements(r->'unobservable_windows') q(v) WHERE q.v->>'target_id'=target_id;
  sc:=c+n;
  expected:=CASE WHEN wc>0 OR u>0 THEN 'limited_observability' WHEN sc>0 THEN 'events_reviewed' ELSE 'no_opportunity' END;
  PERFORM mr_measurement_qa.require(r->'target_reviews'->>target_id=expected,'Missing or inconsistent target review');
  all_absent:=all_absent AND expected='no_opportunity';
  correct_total:=correct_total+c;incorrect_total:=incorrect_total+n;unobs_total:=unobs_total+u;
  IF sc>0 THEN item_scoreable:=item_scoreable+1;IF n=0 THEN item_correct:=item_correct+1;END IF;END IF;
  by_target:=by_target||jsonb_build_array(jsonb_build_object('target_id',target_id,'correct',c,'incorrect',n,'unobservable',u,'scoreable',sc,'percent',mr_measurement_qa.pct(c,sc),'review',expected,'unobservable_window_count',wc,'item_score',CASE WHEN sc=0 THEN NULL WHEN n=0 THEN 'implemented' ELSE 'not_implemented' END));
 END LOOP;
 SELECT count(*) FILTER(WHERE q.v#>>'{}'='occurred'),count(*) FILTER(WHERE q.v#>>'{}'='did_not_occur'),count(*) FILTER(WHERE q.v#>>'{}'='not_observed') INTO occurred,absent,not_observed FROM jsonb_array_elements(r->'interval_scores') q(v);
 RETURN jsonb_build_object('measurement_version',r->>'measurement_version',
 'fidelity',jsonb_build_object('correct',correct_total,'incorrect',incorrect_total,'scoreable',correct_total+incorrect_total,'unobservable',unobs_total,'percent',mr_measurement_qa.pct(correct_total,correct_total+incorrect_total),'recorded_correct_per_minute',correct_total/30.0,'recorded_incorrect_per_minute',incorrect_total/30.0,'missing_reason',CASE WHEN correct_total+incorrect_total>0 THEN NULL WHEN all_absent THEN 'no_opportunities' ELSE 'no_scoreable_opportunities' END,'item_correct',item_correct,'item_scoreable',item_scoreable,'item_percent',mr_measurement_qa.pct(item_correct,item_scoreable),'by_target',by_target),
 'student',jsonb_build_object('occurred',occurred,'did_not_occur',absent,'not_observed',not_observed,'observed',occurred+absent,'percent',mr_measurement_qa.pct(occurred,occurred+absent),'missing_reason',CASE WHEN occurred+absent>0 THEN NULL ELSE 'no_observed_intervals' END));
END $$;
CREATE FUNCTION mr_measurement_qa.validate_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a mr_measurement_qa.assignments%ROWTYPE;
BEGIN
 SELECT * INTO a FROM mr_measurement_qa.assignments x WHERE x.observation_key=NEW.observation_key AND x.observer_key=NEW.observer_key;
 PERFORM mr_measurement_qa.require(FOUND,'No trusted fictional assignment');
 PERFORM mr_measurement_qa.require(NEW.raw_record->>'observation_key'=NEW.observation_key AND NEW.raw_record->>'observer_key'=NEW.observer_key AND NEW.raw_record->>'guide_version'=a.guide_version,'Record identity or guide mismatch');
 NEW.summary:=mr_measurement_qa.compute_summary(NEW.raw_record,a.targets);
 RETURN NEW;
END $$;
CREATE TRIGGER compute_before_insert BEFORE INSERT ON mr_measurement_qa.submissions FOR EACH ROW EXECUTE FUNCTION mr_measurement_qa.validate_insert();
CREATE FUNCTION mr_measurement_qa.reject_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'Fictional submitted record or assignment is immutable' USING ERRCODE='55000'; END $$;
CREATE TRIGGER immutable_submission BEFORE UPDATE OR DELETE ON mr_measurement_qa.submissions FOR EACH ROW EXECUTE FUNCTION mr_measurement_qa.reject_mutation();
CREATE TRIGGER immutable_assignment BEFORE UPDATE OR DELETE ON mr_measurement_qa.assignments FOR EACH ROW EXECUTE FUNCTION mr_measurement_qa.reject_mutation();
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA mr_measurement_qa FROM PUBLIC;
COMMIT;
