// Analysis export: strict output schema, coded relational keys, source/revision provenance.
// Nothing is written to the study database. No narrative, login, school, token, contact or survey URL columns.
import {EXPORT_VERSION,UUID,selectExportCases} from './analysis-export-sources.mjs?v=20261205-batch3';
import {phaseOnDate,phaseEpisodes,canonicalPhases,eligibleStudyDates,localStudyDate,shiftDate,validStudyDate,phaseHistoryIssues} from './research-timing.mjs';
import {weekStart,COMPONENTS} from './procedural-fidelity.mjs';
import {recomputeObservation,recomputeComparison,comparisonMatches,samePercent,RAW_AUDIT_VERSION} from './measurement-audit.mjs';
import {INSTRUMENTS,SCORING_VERSION,scoreResponse,timingWarnings} from './teacher-measures-model.mjs';
import {CHECKLIST,MEASURES,COACHING_FOCUSES} from './operations-model.mjs';
import {crc32,makeZip} from './analysis-export-zip.mjs?v=20261205-batch3';

const PHASE='prebaseline baseline intervention maintenance complete withdrawn';
const DOM='proactive teaching reinforcement response crisis';
const SCORE='implemented not_implemented no_opportunity';
const INTERVAL='occurred did_not_occur not_observed';
const SECONDARY='formal_ioa supported_calibration calibration_and_ioa';
const MEASURE='tses_pre tses_post urp_ir weekly_teacher_report teacher_interview';
const DELIVERY='daily weekly';
const COMPONENT=Object.values(COMPONENTS).flat().map(x=>x[0]).join(' ');
const EVENT='teacher_absence student_absence school_schedule_disruption missed_observation technical_issue email_delivery_issue bsp_change safety_concern support_requested withdrawal placement_change protocol_deviation observer_issue advisor_pi_decision other';
const enumType=x=>'enum('+x.replaceAll(' ','|')+')';
const schema=(name,grain,source,cols)=>({name,grain,source,columns:cols.split('\u001e').map(c=>{const [field,type,...description]=c.split(':');return {field,type,description:description.join(':')};})});
const C='study_id:study:Assigned research code\u001e'; // Common participant key; never use case_id or participant_id in output.
const k=(name,desc)=>name+':key:'+desc;
const date=(name,desc)=>name+':date:'+desc;
const ts=(name,desc)=>name+':timestamp:'+desc;
const e=(name,values,desc)=>name+':'+enumType(values)+':'+desc;
const b=(name,desc)=>name+':boolean:'+desc;
const n=(name,desc)=>name+':number:'+desc;
const i=(name,desc)=>name+':integer:'+desc;
const p=(name,desc)=>name+':percent:'+desc;
const code=(name,desc)=>name+':code:'+desc;
const join=(...fields)=>fields.join('\u001e');
const scoped=(...fields)=>C+join(...fields);
const obsKey=k('observation_key','Stable observation record key');
const slotKey=k('slot_key','Stable official observation assignment key');
const rawKey=k('raw_record_key','Stable individual observer record key');
const targetKey=k('target_key','Stable original fidelity target key');
const observerKey=k('observer_key','Stable pseudonymous observer roster key');
const reviewKey=k('review_key','Stable primary delivery review revision key');
const responseKey=k('response_key','Stable imported response revision key');
const phaseDate=e('phase',PHASE,'Phase recorded in source');
const effectivePhase=e('effective_phase',PHASE,'Resolved phase from dated phase events');
const statusDate=date('recorded_on','Recorded date in America/Denver');
const recordedAt=ts('recorded_at','UTC timestamp of recorded event');
const current=b('is_current','Latest applicable revision or event in its source history');
const measureKey=e('measure',MEASURE,'Measure or report type');
const qscope=e('scope',DELIVERY,'Daily or weekly procedural review');
const reviewDate=date('review_date','Daily study date or Monday of reporting week');
const responseBase=scoped(responseKey,measureKey,date('response_date','Recorded response date'),i('week_number','Recorded intervention report week number'),date('week_start','Reporting Monday'),i('revision_number','Response revision sequence'),current,b('finished','Source response finished flag'));
export const DATASETS=[
 schema('participants','One row per included real coded dyad','operations',scoped(i('stagger_position','Recorded stagger position'),i('baseline_minimum','Recorded minimum baseline observations'),e('current_phase',PHASE,'Phase recorded by operations dashboard'),effectivePhase,b('archived','Record archived at capture'),date('archive_date','Archive date in Denver'),b('withdrawn','Effective phase is withdrawn'),b('case_access_active','Current case access setting'),b('participant_access_active','Current participant access setting'),b('reminders_enabled','Current reminder setting'),i('active_fidelity_targets','Active checklist targets recorded'))),
 schema('phase_history','Every recorded phase event, including same-date revisions','operations',scoped(k('phase_event_key','Stable phase event key'),phaseDate,date('effective_date','Recorded effective date'),recordedAt,b('effective_event_on_date','Latest revision for this effective date'),b('future_dated','Effective date after capture date'))),
 schema('stagger_history','Every recorded stagger assignment event','stagger_history',scoped(k('event_key','Stable event key'),i('stagger_position','Stagger position'),i('baseline_minimum','Planned baseline observation minimum'),recordedAt)),
 schema('permission_preparation_history','Each checklist status event; not original consent documents','operations',scoped(k('event_key','Stable checklist event key'),e('item',CHECKLIST.map(x=>x[0]).join(' '),'Checklist item'),e('status','pending complete not_applicable','Recorded status'),date('status_date','Documented status date'),recordedAt,current)),
 schema('probe_events','Each actual baseline probe milestone event','probe_events',scoped(k('event_key','Stable probe event key'),e('event_type','preintervention_series_started','Recorded probe event'),date('effective_date','Effective event date'),recordedAt)),
 schema('intervention_start_reviews','Each saved launch decision review','start_reviews',scoped(k('review_key','Stable launch review key'),k('phase_event_key','Related phase event'),i('baseline_observation_count','Recorded finalized baseline count at review'),i('planned_baseline_minimum','Recorded assigned minimum'),i('stagger_position','Recorded stagger position'),b('baseline_pattern_reviewed','Investigator review attestation'),b('recent_series_reviewed','Investigator recent series review attestation'),i('initial_series_count','Recorded initial series count'),i('intermittent_probe_count','Recorded intermittent probe count'),i('preintervention_series_count','Recorded final series count'),b('orientation_completed','Recorded intervention orientation completion'),recordedAt)),
 schema('setup_history','Historical measurement setup versions; definitions excluded','setup_history',scoped(k('event_key','Stable setup revision key'),code('setup_code','Bundle-local routine and behavior-definition snapshot label'),recordedAt)),
 schema('fidelity_targets','Current and inactive original fidelity target identifiers; text excluded','targets',scoped(targetKey,e('domain',DOM,'Recorded target domain'),i('sort_order','Recorded checklist order'),b('active','Active at capture'),ts('created_at','UTC creation time'),ts('updated_at','UTC update time'))),
 schema('observation_outcomes','One row per observation identity; current finalized summary or no summary','observations + revisions + raw + slots',scoped(obsKey,date('observation_date','Recorded classroom observation date'),phaseDate,effectivePhase,b('phase_history_match','Recorded phase matches effective date'),i('session_number','Recorded session number within phase'),e('baseline_measurement_role','daily_baseline initial_series intermittent_probe preintervention_series','Recorded probe role'),code('setup_code','Bundle-local routine and behavior-definition snapshot label'),slotKey,observerKey,k('secondary_observer_key','Secondary observer roster key'),code('start_time','Recorded local classroom start time'),code('end_time','Recorded local classroom end time'),k('summary_revision_key','Latest summary revision key'),i('summary_revision_number','Latest saved revision number'),b('finalized','Current summary exists'),p('teacher_fidelity_percent','Current saved teacher fidelity outcome'),p('student_target_behavior_percent','Current saved partial-interval outcome'),p('teacher_fidelity_ioa_percent','Current saved teacher IOA summary'),p('student_behavior_ioa_percent','Current saved student IOA summary'),rawKey,i('scoreable_items','Submitted primary implemented + not implemented'),i('observed_intervals','Submitted primary occurred + did not occur'),p('recomputed_teacher_percent','Primary raw outcome under current convention'),p('recomputed_student_percent','Primary raw outcome under current convention'),b('raw_summary_match','Primary raw scores match current saved outcomes'),b('formal_comparison_recorded','Linked source comparison marked formal with correct role and links'),b('formal_comparison_arithmetic_match','Linked formal comparison independently recalculated and matches source'))),
 schema('observation_summary_revisions','Every observation summary revision, not only current','revisions',scoped(obsKey,k('revision_key','Stable summary revision key'),i('revision_number','Recorded revision sequence'),current,p('teacher_fidelity_percent','Saved revision outcome'),p('student_target_behavior_percent','Saved revision outcome'),p('teacher_fidelity_ioa_percent','Saved revision IOA summary'),p('student_behavior_ioa_percent','Saved revision IOA summary'),recordedAt,b('correction_reason_present','Correction rationale exists in protected source; content omitted'))),
 schema('official_observation_slots','Actual live assignment history; excludes provisional planner-only positions','slots',scoped(slotKey,obsKey,date('observation_date','Assigned classroom date'),code('planned_start_time','Assigned local start time'),code('planned_end_time','Assigned local end time'),observerKey,k('secondary_observer_key','Assigned second observer'),e('secondary_role',SECONDARY,'Recorded paired observer role'),e('status','needs_assignment scheduled confirmed completed needs_reschedule cancelled','Official assignment status'),e('attendance','unchecked student_present student_absent not_applicable','Recorded attendance status'),b('reschedule_reason_present','Reschedule reason exists; text omitted'),ts('created_at','UTC creation time'),ts('updated_at','UTC last modification time'))),
 schema('observer_records','One individual digital observer record, including unfinished drafts; use submitted only for analyses','raw',scoped(rawKey,slotKey,obsKey,observerKey,e('observer_role','primary secondary','Assigned observer role'),e('status','draft submitted','Digital submission status'),date('observation_date','Recorded session date'),phaseDate,effectivePhase,code('setup_code','Bundle-local measurement snapshot'),ts('started_at','UTC timer start'),ts('collection_ended_at','UTC recorded collection end'),ts('submitted_at','UTC submission time'),i('elapsed_seconds','Saved elapsed seconds'),i('interval_seconds','Saved interval duration in seconds'),i('interval_count','Saved interval count'),p('teacher_fidelity_percent','Stored raw-record fidelity outcome'),p('student_target_behavior_percent','Stored raw-record student outcome'),i('implemented_items','Implemented checklist items'),i('not_implemented_items','Not implemented checklist items'),i('no_opportunity_items','No-opportunity checklist items'),i('scoreable_items','Implemented plus not implemented items'),i('occurred_intervals','Observed intervals with target behavior'),i('absent_intervals','Observed intervals without target behavior'),i('not_observed_intervals','Intervals explicitly not observed'),i('observed_intervals','Occurred plus did not occur'),p('recomputed_teacher_percent','Independent recalculation; no opportunity excluded'),p('recomputed_student_percent','Independent recalculation; not observed excluded'),b('raw_payload_valid','Independent checklist and interval validation'),b('stored_scores_match','Recomputed outcomes agree with stored raw scores'),b('duration_matches','Recorded duration and interval-count fields meet 30-minute structure'),b('clock_duration_matches','Recorded end minus start equals 1800 seconds'))),
 schema('fidelity_item_scores','Each original assigned checklist item per observer record; original wording omitted','raw',scoped(rawKey,slotKey,obsKey,targetKey,e('domain',DOM,'Snapshot domain'),i('item_order','Snapshot checklist item order'),e('score',SCORE,'Original resolved item status; blank unresolved'),e('desired_outcome','yes no unclear','Supplemental desired outcome for implemented item; not primary fidelity score'))),
 schema('fidelity_opportunities','Each logged opportunity event, preserved separately from item-level outcome','raw',scoped(rawKey,slotKey,obsKey,targetKey,i('event_index','Saved array order, one-based within record'),i('elapsed_seconds','Elapsed observation seconds when logged'),e('implementation','implemented not_implemented','Logged implementation status'),e('desired_outcome','yes no unclear','Supplemental desired outcome, when recorded'))),
 schema('student_intervals','One row per expected interval per observer record (including missing draft values)','raw',scoped(rawKey,slotKey,obsKey,i('interval_number','One-based interval index'),i('start_second','Start offset seconds from recorded timer'),i('end_second','End offset seconds from recorded timer'),e('score',INTERVAL,'Original partial-interval status; blank unresolved'))),
 schema('classroom_ioa','Each stored paired comparison, including calibration-only records','comparisons + raw + slots',scoped(k('comparison_key','Stable stored comparison key'),slotKey,obsKey,k('primary_record_key','Linked original primary observer record'),k('secondary_record_key','Linked original secondary observer record'),e('secondary_role',SECONDARY,'Stored comparison role'),b('source_counts_toward_ioa','Source formal designation'),b('formal_link_verified','Formal designation and distinct submitted same-case/date/phase snapshot links'),p('teacher_fidelity_ioa_percent','Stored checklist agreement percent'),p('student_behavior_ioa_percent','Stored interval agreement percent'),i('teacher_agreements','Stored checklist matches'),i('teacher_disagreements','Stored checklist mismatches'),i('student_agreements','Stored comparable interval matches'),i('student_disagreements','Stored comparable interval mismatches'),i('excluded_intervals','Stored excluded interval count'),p('recomputed_teacher_ioa','Independent exact checklist agreement'),p('recomputed_student_ioa','Independent comparable-interval agreement'),p('teacher_ioa_excluding_mutual_no_opportunity','Supplemental comparison excluding mutual no opportunity; not approved replacement'),i('mutual_no_opportunity','Recomputed both no-opportunity checklist items'),n('start_offset_seconds','Absolute difference between recorded observer start times'),b('timing_review','Start or duration needs review; not a determination of real-world synchronization'),b('arithmetic_matches','Recomputed comparison agrees with saved numerators and percentages'),ts('calculated_at','UTC source comparison calculation time'))),
 schema('classroom_ioa_coverage','One row per included dyad and research phase','observation_outcomes + classroom_ioa',scoped(phaseDate,i('finalized_observations','Current finalized observations in recorded phase'),i('formal_linked','Finalized observations with verified formal comparison link'),i('formal_arithmetic_match','Formal linked observations with matching comparison arithmetic'),i('summary_only','Paired summary but no verified formal comparison'),p('formal_linked_percent','Formal linked divided by finalized count; blank if no finalized data'),i('protocol_minimum_pairs','Ceiling 20% of finalized observations'),i('planning_goal_pairs','Ceiling 50% of finalized observations'))),
 schema('observer_training','Recorded training events for observers linked to included real records','training',join(observerKey,k('event_key','Stable training event key'),e('event_type','training practice recalibration retraining','Recorded training event type'),date('event_date','Training event date'),p('teacher_fidelity_agreement','Recorded training agreement percent'),p('student_behavior_agreement','Recorded training agreement percent'),b('both_at_least_85','Both recorded agreement percentages meet 85% threshold; not clearance'),recordedAt)),
 schema('observer_clearance','Current clearance record for linked observer, not historical approval proof','clearance',join(observerKey,e('clearance_status','cleared pending suspended not_cleared training_needed recalibration_required','Recorded clearance status'),ts('cleared_at','Recorded clearance timestamp'),ts('updated_at','Latest modification time'))),
 schema('study_day_context_history','Every recorded availability/context status event','availability',scoped(k('event_key','Stable availability event key'),date('study_date','Affected date'),e('reason','teacher_unavailable teacher_absent student_absent schedule_disruption','Original reason; blank can mean correction clearing reason'),e('source','daily_email research_admin','Recorded event source'),k('prior_event_key','Superseded event when present'),recordedAt,current)),
 schema('intervention_access_events','Every recorded launch/access and reminder action; no email identifiers','launch_events',scoped(k('event_key','Stable access event key'),e('action','game_access_enabled game_access_disabled reminders_enabled reminders_disabled game_login_email_attempted game_login_email_sent game_login_email_failed account_setup_email_attempted account_setup_email_sent account_setup_email_failed','Recorded access or email lifecycle action'),i('protected_content_version','Recorded version, when present'),recordedAt)),
 schema('mission_sessions','Every non-QA session, including started/abandoned and sessions outside actual intervention','sessions',scoped(k('session_key','Stable mission session key'),code('mission_code','Bundle-local mission identifier, scoped to study ID and version'),e('mode','daily wild wildcard mystery crisis','Saved mission mode'),i('content_version','Saved protected content version'),ts('started_at','UTC session start'),ts('ended_at','UTC recorded end'),date('study_date','Denver end date, or start date if unfinished'),effectivePhase,e('status','started completed abandoned','Saved session status'),i('duration_seconds','Saved total duration'),i('active_duration_seconds','Saved active duration'),n('score','Saved scenario score, not classroom fidelity'),n('max_score','Saved maximum score'),n('accuracy','Saved game accuracy; source units retained'),i('total_questions','Recorded response count target'),i('plan_aligned_count','Plan-aligned selections'),i('refine_count','Workable/refine selections'),i('missed_count','Missed-opportunity selections'),b('hints_used','Any hint use recorded'),i('total_hints_opened','Recorded hint openings'),i('questions_with_hints','Recorded questions with hints'),n('hint_use_rate','Saved hint-use rate; source units retained'))),
 schema('mission_decisions','Every non-QA saved response, coded path and choice; content text excluded','responses + sessions',scoped(k('decision_key','Stable response row key'),k('session_key','Verified original mission session key'),k('source_session_key','Original saved session reference, even if unresolved'),b('session_link_verified','Session agrees with participant, mission and version'),code('mission_code','Bundle-local mission identifier'),code('step_code','Bundle-local scenario/branch step identifier'),i('step_index','Original step index'),code('choice_code','Bundle-local response option identifier'),targetKey,e('domain',DOM,'Linked fidelity domain'),n('selected_score','Original selected response score'),e('alignment','plan_aligned workable_refine missed_opportunity','Original choice alignment'),b('hint_opened','Hint opened for this response'),i('hint_open_count','Number of hint openings'),i('time_to_hint_ms','Time to hint in milliseconds'),i('time_hint_to_answer_ms','Hint-to-answer time in milliseconds'),i('response_time_ms','Response latency in milliseconds'),i('content_version','Protected content version'),ts('created_at','UTC response timestamp'))),
 schema('resource_usage','Each non-QA resource event','resources',scoped(k('event_key','Stable resource event key'),e('event_name','resources_opened resource_section_opened','Recorded resource event'),e('section','bip functionForest prevention replacement reinforcement errorCorrection library coaching fidelity','Fixed resource-map section'),i('content_version','Protected content version'),ts('occurred_at','UTC event timestamp'),effectivePhase)),
 schema('intervention_exposure_days','Each completed eligible instructional date within each actual recorded intervention episode','phase history + availability + sessions',scoped(date('study_date','Completed instructional date in Denver'),date('intervention_start','Actual effective intervention episode start'),e('availability_reason','teacher_unavailable teacher_absent student_absent schedule_disruption','Latest recorded reason; blank if none or cleared'),b('mission_expected','True unless teacher unavailable under current convention'),i('sessions_started_or_logged','Non-QA sessions assigned to day using end/start rule'),i('missions_completed','Number of non-QA completed sessions on date'),b('expected_mission_completed','At least one completion on expected date'),date('week_start','Reporting Monday'))),
 schema('weekly_report_admin','Each non-QA recorded report administration event; no response content','weekly',scoped(k('weekly_key','Stable weekly administration record'),date('week_start','Recorded Monday'),date('week_end','Recorded Friday'),ts('link_issued_at','UTC report link issue time'),ts('completed_at','UTC secure completion signal'),ts('created_at','UTC record creation'))),
 schema('expected_weekly_reports','Expected elapsed intervention reporting weeks under current working convention','phase history + exposure + weekly',scoped(date('week_start','Monday of elapsed intervention week'),i('eligible_instructional_days','Elapsed eligible dates in that week'),i('expected_mission_days','Eligible dates not marked teacher unavailable'),i('completed_expected_mission_days','Expected dates with at least one completion'),b('report_due','Friday elapsed or intervention episode closed; provisional final partial-week convention'),b('link_issued','At least one linked administration record shows link issued'),b('completion_recorded','At least one linked administration record shows completion'))),
 schema('delivery_reviews','Every primary daily/weekly procedural fidelity review revision','delivery',scoped(reviewKey,qscope,reviewDate,recordedAt,current,i('yes_count','Saved delivered component count'),i('applicable_count','Saved scoreable component count'),p('fidelity_percent','Saved procedural fidelity percentage'),i('recomputed_yes','Yes among recognized components'),i('recomputed_applicable','Yes + No among recognized components'),p('recomputed_percent','Recalculated yes / applicable; blank if none'),b('component_payload_complete','All required components have Yes, No or N/A status'),b('system_evidence_present','System evidence attached in protected source; contents excluded'))),
 schema('delivery_components','Each required procedural fidelity component per primary revision','delivery',scoped(reviewKey,qscope,reviewDate,e('component',COMPONENT,'Fixed procedural fidelity checklist component'),e('status','yes no na','Original component status; blank missing'))),
 schema('delivery_reliability','Each independent review assignment, including cancelled and historic revisions','reliability',scoped(k('assignment_key','Stable independent review assignment key'),reviewKey,observerKey,qscope,reviewDate,ts('assigned_at','UTC assignment creation'),ts('cancelled_at','UTC cancellation time'),ts('submitted_at','UTC independent submission time'),b('current_primary','Primary revision is current'),b('eligible_at_capture','Source eligibility at capture; not historical certification'),b('reviewer_authorized_at_capture','Source reviewer authorization at capture'),i('agreements','Saved exact agreements'),i('disagreements','Saved exact disagreements'),i('both_na','Saved mutual N/A count'),p('agreement_percent','Saved exact agreement percent'),p('comparable_agreement_percent','Saved agreement excluding mutual N/A'),i('recomputed_agreements','Exact component agreements recalculated'),i('recomputed_disagreements','Exact component disagreements recalculated'),i('recomputed_both_na','Mutual N/A recalculated'),p('recomputed_agreement_percent','Recomputed exact agreement'),p('recomputed_comparable_percent','Supplemental excluding mutual N/A'),b('arithmetic_matches','Recomputed comparison matches saved counts and scores'))),
 schema('delivery_reliability_items','Original independent and paired primary component statuses for submitted assignments','reliability',scoped(k('assignment_key','Independent assignment key'),reviewKey,e('component',COMPONENT,'Fixed checklist component'),e('primary_status','yes no na','Primary reviewed component'),e('independent_status','yes no na','Independent component score'))),
 schema('delivery_reviewer_status','Latest authorization and training status for reviewers linked to included records','reliability',join(observerKey,b('account_ready','Source account readiness'),b('authorized','Current authorization'),date('training_date','Recorded training date'),ts('authorization_recorded_at','UTC authorization record time'))),
 schema('coaching_contacts','Each recorded coaching-as-usual contact; narratives omitted','operations',scoped(k('contact_key','Stable coaching contact key'),date('contact_date','Recorded contact date'),effectivePhase,e('format','in_person virtual email phone other','Recorded contact format'),i('approximate_duration_minutes','Recorded contact duration; blank unknown'),e('provider_role_category','bcba behavior_specialist social_worker school_psychologist teacher coach administrator district_staff school_staff unclassified','Recognized exact role category; arbitrary original role text not exported'),code('focus_codes','Fixed documented focus codes joined by vertical bar'),b('source_note_present','Context note present; content excluded'),recordedAt)),
 schema('context_events','Each recorded contextual or deviation event; narrative retained externally','operations',scoped(k('event_key','Stable study event key'),date('event_date','Recorded event date'),effectivePhase,e('event_type',EVENT,'Recorded context category'),b('affects_observation','Observation impact flag'),b('affects_mr_exposure','MR exposure impact flag'),b('affects_phase_interpretation','Interpretation impact flag'),b('source_note_present','Narrative exists in protected record'),b('action_documented','Action note exists in protected record'),ts('created_at','UTC source creation'),ts('resolved_at','UTC resolution date/time'))),
 schema('measure_admin_history','Each recorded administration status event; external references omitted','operations',scoped(k('event_key','Stable measure event key'),measureKey,e('status','pending complete declined not_applicable','Recorded administration status'),date('completed_on','Documented completion date'),recordedAt,current,b('external_reference_present','Protected external reference exists; value excluded'))),
 schema('teacher_response_revisions','All reviewed coded numeric response revisions','measures',responseBase+'\u001e'+join(k('prior_response_key','Prior response revision when present'),k('import_batch_key','Opaque import batch record key'),e('source_kind','qualtrics paper','Recorded numeric response source'),recordedAt,i('answered_items','Count of original nonmissing items'),i('required_items','Instrument item count'),code('scoring_version','Version of current descriptive scoring rule'),b('timing_review','Recorded measure timing requires review'))),
 schema('teacher_measure_items','All imported original and scored numeric item values, by revision','measures',responseBase+'\u001e'+join(i('item_number','Original instrument item number, one-based'),i('original_value','Original coded response; blank skipped'),i('scored_value','Reverse-coded when applicable; blank skipped'),b('reverse_coded','Item reverse scoring required'))),
 schema('teacher_measure_factors','All provisional factor means by response revision; no weekly or URP total','measures',responseBase+'\u001e'+join(code('factor','Instrument factor key'),i('answered_items','Answered factor items'),i('required_items','Items in factor'),n('mean','Unweighted complete-item mean; blank if any factor item missing'),code('scoring_version','Current provisional scoring version'))),
 schema('tses_change','Three factor-level pre/post descriptive changes per paired participant, if both responses exist','measures',scoped(code('factor','TSES short-form factor'),k('pre_response_key','Current TSES Pre revision'),k('post_response_key','Current TSES Post revision'),n('pre_mean','Current provisional pre factor mean'),n('post_mean','Current provisional post factor mean'),n('post_minus_pre','Post minus pre if both means available'))),
 schema('qualitative_index','External qualitative occasions and available documentation indicators, not transcripts','operations + expected weeks + measures',scoped(e('occasion','teacher_interview weekly_barriers_facilitators weekly_behavior_context','External qualitative occasion'),date('week_start','Reporting Monday for weekly prompts'),e('administration_status','pending complete declined not_applicable link_issued not_recorded','Recorded administration indicator, not confirmation of qualitative response'),date('completed_on','Documented completion date when available'),b('external_reference_present','Protected external reference indicator if recorded'),b('manual_reconciliation_required','Verify external storage, completeness and de-identification separately')))
];
const schemas=new Map(DATASETS.map(x=>[x.name,x]));
const enumValues=t=>t.slice(5,-1).split('|');
const isNum=v=>typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.trim()!==''&&/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v)&&Number.isFinite(Number(v));
const hasText=v=>typeof v==='string'&&!!v.trim();
const key=(prefix,v)=>UUID.test(v||'')?prefix+'_'+v.toLowerCase():null;
const asDate=v=>validStudyDate(v)?v:null;
const toDate=v=>{const t=new Date(v||'invalid');return Number.isFinite(+t)?localStudyDate(t):null;};
const latest=(rows,fields)=>{const map=new Map();for(const r of [...rows].sort((a,b)=>String(a.recorded_at||a.created_at||'').localeCompare(String(b.recorded_at||b.created_at||''))||String(a.id).localeCompare(String(b.id))))map.set(fields.map(f=>String(r[f]??'')).join('|'),r);return map;};
const one=(rows,predicate)=>{const found=rows.filter(predicate);return found.length===1?found[0]:null;};
const percent=(a,b)=>b>0?Math.round(10000*a/b)/100:null;
const statusOf=(obj,k)=>typeof obj?.[k]==='string'?obj[k]:obj?.[k]?.status;
function safeValue(v,type){
 if(v===null||v===undefined||v==='')return null;
 if(type==='study')return typeof v==='string'&&/^MR-[A-Z0-9][A-Z0-9_-]{0,39}$/i.test(v)?v:null;
 if(type==='key')return typeof v==='string'&&/^[a-z]+_[0-9a-f-]{36}$/.test(v)&&UUID.test(v.split('_')[1])?v:null;
 if(type==='date')return asDate(v);
 if(type==='timestamp'){const d=new Date(v);return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(+d)?d.toISOString():null;}
 if(type==='boolean')return typeof v==='boolean'?v:null;
 if(type==='number'||type==='integer'||type==='percent'){const x=isNum(v)?Number(v):null;return x===null||type==='integer'&&!Number.isInteger(x)||type==='percent'&&(x<0||x>100)?null:x;}
 if(type.startsWith('enum('))return enumValues(type).includes(v)?v:null;
 // "code" only allows internally generated labels, fixed factor/score keys, time strings, and focus enums.
 if(type==='code')return typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:|+-]{0,159}$/.test(v)?v:null;
 return null;
}
function codebook(prefix,keys){
 const map=new Map([...new Set(keys.filter(x=>x!==null&&x!==undefined))].sort().map((x,i)=>[x,prefix+String(i+1).padStart(5,'0')]));
 return x=>map.get(x)||null;
}
const tuple=(...v)=>JSON.stringify(v);
const setupTuple=(caseId,routine,behavior)=>tuple(caseId,routine??null,behavior??null);
const missionTuple=r=>tuple(r.case_id,r.game_content_version??null,r.mission_id??null);
const stepTuple=r=>tuple(missionTuple(r),r.step_id??null);
const choiceTuple=r=>tuple(stepTuple(r),r.choice_id??null);
function providerCategory(v){
 const map={'bcba':'bcba','board certified behavior analyst':'bcba','behavior specialist':'behavior_specialist','behavior_specialist':'behavior_specialist','social worker':'social_worker','social_worker':'social_worker','school psychologist':'school_psychologist','school_psychologist':'school_psychologist','teacher':'teacher','coach':'coach','administrator':'administrator','district staff':'district_staff','district_staff':'district_staff','school staff':'school_staff','school_staff':'school_staff'};
 return map[String(v||'').trim().toLowerCase()]||'unclassified';
}
export function csvValue(v){
 if(v===null||v===undefined)return '""';
 if(typeof v==='number')return Number.isFinite(v)?String(v):'""';
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 let s=String(v);if(/^[\s\uFEFF]*[=+\-@]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
export function csvRows(headers,rows){return [headers,...rows].map(r=>r.map(csvValue).join(',')).join('\r\n')+'\r\n';}
const QUALITY={
 invalid_value:'A value failed the strict output type or enum allowlist. Blank retained; reconcile original source.',
 phase_history:'Recorded phase history needs investigator review.',
 orphan_observation:'No current summary revision for an observation identity.',
 observation_phase:'Observation date or recorded phase disagrees with effective phase history.',
 raw_link:'Missing or ambiguous linked submitted primary observer record.',
 raw_score:'Raw outcome, current summary, or measurement payload requires reconciliation; no source rewritten.',
 partial_interval:'Not-observed student intervals recorded; denominator convention and session interpretability need review.',
 draft_record:'Unsubmitted observer record retained for provenance only; not a finalized observation.',
 ioa_review:'Comparison arithmetic, independent observer links or recorded timing require review.',
 summary_only_ioa:'Summary reports IOA without a verified formal linked comparison.',
 mission_phase:'Non-QA mission activity falls outside recorded intervention phase.',
 response_link:'Decision has no matching included non-QA session or disagrees with participant/version/mission binding.',
 missing_delivery:'An elapsed expected delivery review has no current primary checklist.',
 delivery_score:'Procedural fidelity component payload or stored counts differ from recalculation.',
 independent_delivery_score:'Independent delivery comparison needs arithmetic or primary revision reconciliation.',
 measure_response:'Measure response invalid, ambiguous, or timing/administration requires review.',
 qualitative:'Qualitative narratives and original references are external; reconcile separately.',
 duplicated_key:'Source contains a duplicate key or revision; do not treat duplicate as extra data.',
 no_records:'No current real research data in scope; header-only tables are templates, not zero-valued outcomes.'
};
export function buildAnalysisPackage(capture){
 if(!capture?.ok||!capture.data?.operations)throw Error('All required sources must be captured before building a package');
 const data=capture.data,cases=selectExportCases(data.operations),caseMap=new Map(cases.map(c=>[c.id,c]));
 const today=localStudyDate(new Date(capture.capturedAt)),by=(name,c)=>Array.isArray(data[name])?data[name].filter(r=>r.case_id===c.id):[];
 const tables=Object.fromEntries(DATASETS.map(s=>[s.name,[]])),flags=[],seenFlags=new Set();
 function flag(code,study_id=null,record_key=null,dataset=null){
  const entry={severity:'review',code,study_id,record_key,dataset,detail:QUALITY[code]||'Review the protected source.'};const hash=JSON.stringify(entry);
  if(!seenFlags.has(hash)){seenFlags.add(hash);flags.push(entry);}
 }
 function emit(name,row){
  const s=schemas.get(name);if(!s)throw Error('Unknown dataset');
  const values=s.columns.map(({field,type})=>{
   const v=row[field],safe=safeValue(v,type);
   if(safe===null&&v!==null&&v!==undefined&&v!=='')flag('invalid_value',row.study_id||null,null,name+'.'+field);
   return safe;
  });
  tables[name].push(values);
 }
 const pk=(c)=>({study_id:c.study_id}), obsId=v=>key('obs',v), slId=v=>key('slot',v), rawId=v=>key('raw',v), obId=v=>key('observer',v), tId=v=>key('target',v), revId=v=>key('revision',v), evId=v=>key('event',v), delId=v=>key('delivery',v), resId=v=>key('response',v), sesId=v=>key('session',v);
 const included=r=>caseMap.has(r.case_id);
 const obs=data.observations.filter(included),slots=data.slots.filter(included),raw=data.raw.filter(included);
 const obsBy=new Map(obs.map(r=>[r.id,r])),slotBy=new Map(slots.map(r=>[r.id,r])),rawBy=new Map(raw.map(r=>[r.id,r]));
 const revisionGroups=new Map();
 for(const r of data.revisions){if(!obsBy.has(r.observation_id))throw Error('Revision scope mismatch');const list=revisionGroups.get(r.observation_id)||[];list.push(r);revisionGroups.set(r.observation_id,list);}
 const revLatest=new Map([...revisionGroups].map(([id,rs])=>[id,[...rs].sort((a,b)=>Number(a.revision_number)-Number(b.revision_number)||String(a.recorded_at).localeCompare(String(b.recorded_at))||a.id.localeCompare(b.id)).at(-1)]));
 const sessions=data.sessions.filter(r=>included(r)&&r.qa_mode===false),sessionBy=new Map(sessions.map(r=>[r.id,r])),decisions=data.responses.filter(r=>included(r)&&r.qa_mode===false);
 const setupCode=codebook('SET',[...obs.map(r=>setupTuple(r.case_id,r.target_routine_snapshot,r.target_behavior_definition_snapshot)),...raw.map(r=>setupTuple(r.case_id,r.target_routine_snapshot,r.target_behavior_definition_snapshot)),...data.setup_history.filter(included).map(r=>setupTuple(r.case_id,r.target_routine,r.target_behavior_definition))]);
 const missionCode=codebook('MIS',[...sessions,...decisions].map(missionTuple)),stepCode=codebook('STEP',decisions.map(stepTuple)),choiceCode=codebook('CHOICE',decisions.map(choiceTuple));
 const formalByObs=new Map();
 for(const cmp of data.comparisons){
  const slot=slotBy.get(cmp.slot_id);if(!slot)throw Error('Comparison scope mismatch');
  const c=caseMap.get(slot.case_id),a=rawBy.get(cmp.primary_record_id),z=rawBy.get(cmp.secondary_record_id),o=obsBy.get(slot.observation_id);
  const comparison=a&&z?recomputeComparison(a,z):null;
  const formal=cmp.counts_toward_ioa===true&&['formal_ioa','calibration_and_ioa'].includes(cmp.secondary_role)&&slot.status==='completed'&&!!o&&o.case_id===c.id&&a?.case_id===c.id&&z?.case_id===c.id&&a.slot_id===slot.id&&z.slot_id===slot.id&&a.observation_date===o.observation_date&&a.phase===o.phase&&z.observation_date===o.observation_date&&z.phase===o.phase&&comparison?.valid===true;
  const matches=comparison?.valid?comparisonMatches(cmp,comparison):null;
  emit('classroom_ioa',{...pk(c),comparison_key:key('comparison',cmp.id),slot_key:slId(slot.id),observation_key:obsId(o?.id),primary_record_key:rawId(cmp.primary_record_id),secondary_record_key:rawId(cmp.secondary_record_id),secondary_role:cmp.secondary_role,source_counts_toward_ioa:cmp.counts_toward_ioa,formal_link_verified:formal,...Object.fromEntries(['teacher_fidelity_ioa_percent','student_behavior_ioa_percent','teacher_agreements','teacher_disagreements','student_agreements','student_disagreements','excluded_intervals','calculated_at'].map(k=>[k,cmp[k]])),recomputed_teacher_ioa:comparison?.teacher,recomputed_student_ioa:comparison?.student,teacher_ioa_excluding_mutual_no_opportunity:comparison?.teacherApplicable,mutual_no_opportunity:comparison?.bothNoOpportunity,start_offset_seconds:comparison?.startOffsetSeconds,timing_review:comparison?.timingReview,arithmetic_matches:matches});
  if(formal){if(formalByObs.has(o.id)){flag('duplicated_key',c.study_id,obsId(o.id),'classroom_ioa');formalByObs.set(o.id,{formal:false,matches:false});}else formalByObs.set(o.id,{formal:true,matches:matches===true});}
  if(!comparison?.valid||matches!==true||comparison.timingReview||cmp.counts_toward_ioa&&!formal)flag('ioa_review',c.study_id,key('comparison',cmp.id),'classroom_ioa');
 }
 for(const c of cases){
  const study=pk(c),effective=phaseOnDate(c,today),phaseEvents=canonicalPhases(c),effectiveIds=new Set(phaseEvents.map(r=>r.id));
  if(phaseHistoryIssues(c,today).length)flag('phase_history',c.study_id,null,'phase_history');
  emit('participants',{...study,stagger_position:c.protocol?.stagger_position,baseline_minimum:c.protocol?.planned_baseline_observations,current_phase:c.current_phase,effective_phase:effective,archived:!!c.archived_at,archive_date:toDate(c.archived_at),withdrawn:effective==='withdrawn',case_access_active:c.case_active,participant_access_active:c.participant_active,reminders_enabled:c.prepared_content?.reminders_enabled,active_fidelity_targets:c.active_fidelity_target_count});
  for(const r of c.phase_history||[])emit('phase_history',{...study,phase_event_key:key('phase',r.id),phase:r.phase,effective_date:r.effective_date,recorded_at:r.recorded_at,effective_event_on_date:effectiveIds.has(r.id),future_dated:validStudyDate(r.effective_date)&&r.effective_date>today});
  const ch=c.checklist_history||[],chLatest=latest(ch,['item_key']);
  for(const r of ch)emit('permission_preparation_history',{...study,event_key:evId(r.id),item:r.item_key,status:r.status,status_date:r.status_date,recorded_at:r.recorded_at,is_current:chLatest.get(r.item_key)?.id===r.id});
  for(const r of by('stagger_history',c))emit('stagger_history',{...study,event_key:evId(r.id),stagger_position:r.stagger_position,baseline_minimum:r.planned_baseline_observations,recorded_at:r.recorded_at});
  for(const r of by('probe_events',c))emit('probe_events',{...study,event_key:evId(r.id),event_type:r.event_type,effective_date:r.effective_date,recorded_at:r.recorded_at});
  for(const r of by('start_reviews',c))emit('intervention_start_reviews',{...study,...r,review_key:key('launchreview',r.id),phase_event_key:key('phase',r.phase_event_id)});
  for(const r of by('setup_history',c))emit('setup_history',{...study,event_key:evId(r.id),setup_code:setupCode(setupTuple(c.id,r.target_routine,r.target_behavior_definition)),recorded_at:r.recorded_at});
  for(const r of by('targets',c))emit('fidelity_targets',{...study,...r,target_key:tId(r.id)});
  for(const r of by('slots',c))emit('official_observation_slots',{...study,...r,slot_key:slId(r.id),observation_key:obsId(r.observation_id),observer_key:obId(r.primary_observer_id),secondary_observer_key:obId(r.secondary_observer_id),attendance:r.attendance_status,reschedule_reason_present:hasText(r.reschedule_reason)});
  const records=by('raw',c);
  for(const r of records){
   const slot=slotBy.get(r.slot_id),submitted=r.status==='submitted',calc=submitted?recomputeObservation(r):null,base={...study,raw_record_key:rawId(r.id),slot_key:slId(r.slot_id),observation_key:obsId(slot?.observation_id)};
   emit('observer_records',{...r,...base,observer_key:obId(r.observer_id),effective_phase:phaseOnDate(c,r.observation_date),setup_code:setupCode(setupTuple(c.id,r.target_routine_snapshot,r.target_behavior_definition_snapshot)),implemented_items:calc?.yes,not_implemented_items:calc?.no,no_opportunity_items:calc?.noOpportunity,scoreable_items:calc?.scoreable,occurred_intervals:calc?.occurred,absent_intervals:calc?.absent,not_observed_intervals:calc?.notObserved,observed_intervals:calc?.observed,recomputed_teacher_percent:calc?.teacher,recomputed_student_percent:calc?.student,raw_payload_valid:calc?.valid,stored_scores_match:calc?.storedScoresMatch,duration_matches:calc?.durationOk,clock_duration_matches:calc?.recordedDurationOk});
   if(!submitted)flag('draft_record',c.study_id,rawId(r.id),'observer_records');
   else if(!calc.valid||!calc.storedScoresMatch||!calc.durationOk||!calc.recordedDurationOk||!slot||slot.case_id!==c.id)flag('raw_score',c.study_id,rawId(r.id),'observer_records');
   if(calc?.notObserved>0)flag('partial_interval',c.study_id,rawId(r.id),'student_intervals');
   for(const t of Array.isArray(r.fidelity_target_snapshot)?r.fidelity_target_snapshot:[])emit('fidelity_item_scores',{...base,target_key:tId(t.id),domain:t.domain,item_order:t.sort_order,score:r.fidelity_scores?.[t.id],desired_outcome:r.fidelity_outcomes?.[t.id]});
   const opp=Array.isArray(r.fidelity_opportunities)?r.fidelity_opportunities:[];
   opp.forEach((x,j)=>emit('fidelity_opportunities',{...base,target_key:tId(x.target_id),event_index:j+1,elapsed_seconds:x.elapsed_seconds,implementation:x.implementation,desired_outcome:x.desired_outcome}));
   for(let j=0;j<120;j++)emit('student_intervals',{...base,interval_number:j+1,start_second:j*15,end_second:(j+1)*15,score:r.interval_scores?.[j]});
  }
  const coverage=Object.fromEntries(['baseline','intervention','maintenance'].map(p=>[p,{n:0,formal:0,matching:0,summaryOnly:0}]));
  for(const r of by('observations',c)){
   const summary=revLatest.get(r.id),phase=phaseOnDate(c,r.observation_date),slot=one(by('slots',c),s=>s.observation_id===r.id&&s.status==='completed'),primary=slot?one(records,a=>a.slot_id===slot.id&&a.status==='submitted'&&a.observer_role==='primary'&&a.phase===r.phase&&a.observation_date===r.observation_date):null,calc=primary?recomputeObservation(primary):null,formal=formalByObs.get(r.id),rawMatch=calc?.valid&&summary?samePercent(summary.teacher_fidelity_percent,calc.teacher)&&samePercent(summary.student_target_behavior_percent,calc.student):null;
   if(!summary)flag('orphan_observation',c.study_id,obsId(r.id),'observation_outcomes');
   if(phase!==r.phase||!validStudyDate(r.observation_date)||r.observation_date>today)flag('observation_phase',c.study_id,obsId(r.id),'observation_outcomes');
   if(summary&&!primary)flag('raw_link',c.study_id,obsId(r.id),'observation_outcomes');
   if(rawMatch===false)flag('raw_score',c.study_id,obsId(r.id),'observation_outcomes');
   const hasPair=summary&&summary.teacher_fidelity_ioa_percent!=null&&summary.student_behavior_ioa_percent!=null;
   if(hasPair&&!formal?.formal)flag('summary_only_ioa',c.study_id,obsId(r.id),'observation_outcomes');
   const z=coverage[r.phase];if(summary&&z){z.n++;if(formal?.formal)z.formal++;if(formal?.matches)z.matching++;if(hasPair&&!formal?.formal)z.summaryOnly++;}
   emit('observation_outcomes',{...r,...study,...(summary||{}),observation_key:obsId(r.id),effective_phase:phase,phase_history_match:phase===r.phase,setup_code:setupCode(setupTuple(c.id,r.target_routine_snapshot,r.target_behavior_definition_snapshot)),slot_key:slId(slot?.id),observer_key:obId(r.primary_observer_id),secondary_observer_key:obId(r.secondary_observer_id),summary_revision_key:revId(summary?.id),summary_revision_number:summary?.revision_number,finalized:!!summary,raw_record_key:rawId(primary?.id),scoreable_items:calc?.scoreable,observed_intervals:calc?.observed,recomputed_teacher_percent:calc?.teacher,recomputed_student_percent:calc?.student,raw_summary_match:rawMatch,formal_comparison_recorded:summary?formal?.formal===true:null,formal_comparison_arithmetic_match:formal?.formal?formal.matches:null});
   const revs=revisionGroups.get(r.id)||[],seq=new Set();
   for(const rev of revs){if(seq.has(rev.revision_number))flag('duplicated_key',c.study_id,obsId(r.id),'observation_summary_revisions');seq.add(rev.revision_number);emit('observation_summary_revisions',{...rev,...study,observation_key:obsId(r.id),revision_key:revId(rev.id),is_current:summary?.id===rev.id,correction_reason_present:hasText(rev.correction_reason)});}
  }
  for(const [phase,z] of Object.entries(coverage))emit('classroom_ioa_coverage',{...study,phase,finalized_observations:z.n,formal_linked:z.formal,formal_arithmetic_match:z.matching,summary_only:z.summaryOnly,formal_linked_percent:percent(z.formal,z.n),protocol_minimum_pairs:Math.ceil(z.n*.20),planning_goal_pairs:Math.ceil(z.n*.50)});
  const avail=by('availability',c),availLatest=latest(avail,['study_date']);
  for(const r of avail)emit('study_day_context_history',{...r,...study,event_key:evId(r.id),prior_event_key:evId(r.supersedes_event_id),is_current:availLatest.get(r.study_date)?.id===r.id});
  for(const r of by('launch_events',c))emit('intervention_access_events',{...r,...study,event_key:evId(r.id)});
  const ss=sessions.filter(r=>r.case_id===c.id),sessionDay=new Map();
  for(const r of ss){
   const day=toDate(r.ended_at||r.started_at),phase=phaseOnDate(c,day);
   const list=sessionDay.get(day)||[];list.push(r);sessionDay.set(day,list);
   emit('mission_sessions',{...r,...study,session_key:sesId(r.id),mission_code:missionCode(missionTuple(r)),content_version:r.game_content_version,study_date:day,effective_phase:phase});
   if(phase!=='intervention')flag('mission_phase',c.study_id,sesId(r.id),'mission_sessions');
  }
  for(const r of decisions.filter(r=>r.case_id===c.id)){
   const session=sessionBy.get(r.session_id),linked=session&&session.case_id===c.id&&session.participant_id===r.participant_id&&session.mission_id===r.mission_id&&(session.game_content_version??null)===(r.game_content_version??null);
   if(!linked)flag('response_link',c.study_id,key('decision',r.id),'mission_decisions');
   emit('mission_decisions',{...r,...study,decision_key:key('decision',r.id),session_key:linked?sesId(r.session_id):null,source_session_key:sesId(r.session_id),session_link_verified:!!linked,mission_code:missionCode(missionTuple(r)),step_code:stepCode(stepTuple(r)),choice_code:choiceCode(choiceTuple(r)),target_key:tId(r.fidelity_target_id),domain:r.fidelity_domain,content_version:r.game_content_version});
  }
  for(const r of by('resources',c).filter(r=>r.qa_mode===false))emit('resource_usage',{...r,...study,event_key:evId(r.id),section:r.section_key,content_version:r.game_content_version,effective_phase:phaseOnDate(c,toDate(r.occurred_at))});
  const weeks=new Map(),days=[];
  for(const iv of phaseEpisodes(c,today).filter(r=>r.phase==='intervention')){
   const end=shiftDate(iv.nextDate||today,-1);
   for(const day of eligibleStudyDates(iv.start,end)){
    const reason=availLatest.get(day)?.reason??null,expected=reason!=='teacher_unavailable',onDay=sessionDay.get(day)||[],completed=onDay.filter(r=>r.status==='completed').length,w=weekStart(day);
    days.push(day);
    emit('intervention_exposure_days',{...study,study_date:day,intervention_start:iv.start,availability_reason:reason,mission_expected:expected,sessions_started_or_logged:onDay.length,missions_completed:completed,expected_mission_completed:expected&&completed>0,week_start:w});
    const z=weeks.get(w)||{days:0,expected:0,completed:0,closed:false};z.days++;if(expected)z.expected++;if(expected&&completed)z.completed++;z.closed ||= !!iv.nextDate;weeks.set(w,z);
   }
  }
  const weekly=by('weekly',c).filter(r=>r.qa_mode===false);
  for(const r of weekly)emit('weekly_report_admin',{...r,...study,weekly_key:key('weekly',r.id)});
  const dueWeeks=[];
  for(const [w,z] of weeks){
   const ws=weekly.filter(r=>r.week_start===w),due=shiftDate(w,4)<today||z.closed,issued=ws.some(r=>r.link_issued_at),done=ws.some(r=>r.completed_at);
   if(due)dueWeeks.push(w);
   emit('expected_weekly_reports',{...study,week_start:w,eligible_instructional_days:z.days,expected_mission_days:z.expected,completed_expected_mission_days:z.completed,report_due:due,link_issued:issued,completion_recorded:done});
   if(due||ws.length)for(const occasion of ['weekly_barriers_facilitators','weekly_behavior_context'])emit('qualitative_index',{...study,occasion,week_start:w,administration_status:done?'complete':issued?'link_issued':'pending',completed_on:toDate(ws.find(r=>r.completed_at)?.completed_at),manual_reconciliation_required:true});
  }
  const history=data.delivery[c.id].history,deliveryLatest=new Map(history.filter(r=>r.is_current===true).map(r=>[r.review_scope+'|'+(r.study_date||r.week_start),r]));
  for(const day of days)if(!deliveryLatest.has('daily|'+day))flag('missing_delivery',c.study_id,null,'daily_delivery:'+day);
  for(const w of dueWeeks)if(!deliveryLatest.has('weekly|'+w))flag('missing_delivery',c.study_id,null,'weekly_delivery:'+w);
  for(const r of history){
   const scope=r.review_scope,dt=r.study_date||r.week_start,keys=(COMPONENTS[scope]||[]).map(x=>x[0]),statuses=keys.map(k=>statusOf(r.components,k)),complete=keys.length>0&&statuses.every(x=>['yes','no','na'].includes(x)),yes=complete?statuses.filter(x=>x==='yes').length:null,app=complete?statuses.filter(x=>x==='yes'||x==='no').length:null,calc=complete?percent(yes,app):null,base={...study,review_key:delId(r.id),scope,review_date:dt};
   emit('delivery_reviews',{...r,...base,recorded_at:r.reviewed_at,recomputed_yes:yes,recomputed_applicable:app,recomputed_percent:calc,component_payload_complete:complete,system_evidence_present:!!r.system_evidence&&Object.keys(r.system_evidence).length>0});
   keys.forEach(k=>emit('delivery_components',{...base,component:k,status:statusOf(r.components,k)}));
   if(!complete||Number(r.yes_count)!==yes||Number(r.applicable_count)!==app||!samePercent(r.fidelity_percent,calc))flag('delivery_score',c.study_id,delId(r.id),'delivery_reviews');
  }
  for(const r of (data.reliability.assignments||[]).filter(r=>r.case_id===c.id)){
   const keys=(COMPONENTS[r.scope]||[]).map(x=>x[0]),submitted=!!r.submitted_at,matchPrimary=history.find(x=>x.id===r.primary_review_id),pairs=keys.map(k=>[statusOf(r.primary_components,k),statusOf(r.secondary_components,k)]),valid=submitted&&!!matchPrimary&&keys.length>0&&pairs.every(x=>x.every(v=>['yes','no','na'].includes(v))),agree=valid?pairs.filter(([a,b])=>a===b).length:null,disagree=valid?keys.length-agree:null,both=valid?pairs.filter(([a,b])=>a==='na'&&b==='na').length:null,exact=valid?percent(agree,keys.length):null,app=valid?percent(agree-both,keys.length-both):null,matches=valid?Number(r.agreements)===agree&&Number(r.disagreements)===disagree&&Number(r.both_na)===both&&samePercent(r.agreement_percent,exact)&&samePercent(r.comparable_agreement_percent,app):null;
   emit('delivery_reliability',{...r,...study,assignment_key:key('assignment',r.id),review_key:delId(r.primary_review_id),observer_key:obId(r.observer_id),review_date:r.date,current_primary:r.current,eligible_at_capture:r.eligible,reviewer_authorized_at_capture:r.reviewer_authorized,recomputed_agreements:agree,recomputed_disagreements:disagree,recomputed_both_na:both,recomputed_agreement_percent:exact,recomputed_comparable_percent:app,arithmetic_matches:matches});
   if(submitted)for(const k of keys)emit('delivery_reliability_items',{...study,assignment_key:key('assignment',r.id),review_key:delId(r.primary_review_id),component:k,primary_status:statusOf(r.primary_components,k),independent_status:statusOf(r.secondary_components,k)});
   if(submitted&&matches!==true)flag('independent_delivery_score',c.study_id,key('assignment',r.id),'delivery_reliability');
  }
  for(const r of c.coaching_contacts||[])emit('coaching_contacts',{...r,...study,contact_key:key('contact',r.id),effective_phase:phaseOnDate(c,r.contact_date),provider_role_category:providerCategory(r.provider_role),focus_codes:Array.isArray(r.focuses)?r.focuses.filter(x=>COACHING_FOCUSES.includes(x)).join('|'):null,source_note_present:hasText(r.brief_note)});
  for(const r of c.study_events||[])emit('context_events',{...r,...study,event_key:evId(r.id),effective_phase:phaseOnDate(c,r.event_date),source_note_present:hasText(r.brief_note),action_documented:hasText(r.action_taken)});
  const mh=c.measure_history||[],mLatest=latest(mh,['measure_key']);
  for(const r of mh)emit('measure_admin_history',{...r,...study,event_key:evId(r.id),measure:r.measure_key,is_current:mLatest.get(r.measure_key)?.id===r.id,external_reference_present:hasText(r.external_reference)});
  const interview=mLatest.get('teacher_interview');
  if(interview||phaseEpisodes(c,today).some(p=>p.phase==='intervention'&&p.nextDate))emit('qualitative_index',{...study,occasion:'teacher_interview',administration_status:interview?.status||'not_recorded',completed_on:interview?.completed_on,external_reference_present:interview?hasText(interview.external_reference):null,manual_reconciliation_required:true});
  const ms=data.measures.cases.find(x=>x.case_id===c.id),responses=data.measures.responses.filter(r=>r.case_id===c.id),scored=[];
  for(const r of responses){
   if(r.study_id!==c.study_id)throw Error('Coded measure binding mismatch');
   let score;try{score=scoreResponse(r.measure,r.items);}catch{flag('measure_response',c.study_id,resId(r.id),'teacher_response_revisions');const base={...study,...r,response_key:resId(r.id)};emit('teacher_response_revisions',{...base,prior_response_key:resId(r.prior_revision_id),import_batch_key:key('batch',r.batch_id),scoring_version:SCORING_VERSION,timing_review:true});for(const [j,value] of (Array.isArray(r.items)?r.items:[]).entries())emit('teacher_measure_items',{...base,item_number:j+1,original_value:value,scored_value:null,reverse_coded:INSTRUMENTS[r.measure]?.reverse.includes(j+1)});continue;}
   const base={...study,...r,response_key:resId(r.id)},warnings=timingWarnings(r,ms),admin=mLatest.get(r.measure);
   emit('teacher_response_revisions',{...base,prior_response_key:resId(r.prior_revision_id),import_batch_key:key('batch',r.batch_id),answered_items:score.answered,required_items:score.required,scoring_version:score.version,timing_review:warnings.length>0});
   r.items.forEach((v,j)=>emit('teacher_measure_items',{...base,item_number:j+1,original_value:v,scored_value:score.corrected[j],reverse_coded:INSTRUMENTS[r.measure].reverse.includes(j+1)}));
   for(const factor of score.scores)emit('teacher_measure_factors',{...base,factor:factor.key,answered_items:factor.answered,required_items:factor.required,mean:factor.mean,scoring_version:score.version});
   if(warnings.length||r.is_current&&r.measure!=='weekly_teacher_report'&&(admin?.status!=='complete'||admin.completed_on!==r.response_date)||!r.finished)flag('measure_response',c.study_id,resId(r.id),'teacher_response_revisions');
   if(r.is_current===true)scored.push({r,score});
  }
  for(const m of ['tses_pre','tses_post','urp_ir'])if(mLatest.get(m)?.status==='complete'&&!scored.some(x=>x.r.measure===m))flag('measure_response',c.study_id,null,'missing_'+m);
  const pre=one(scored,x=>x.r.measure==='tses_pre'),post=one(scored,x=>x.r.measure==='tses_post');
  if(pre&&post)for(const a of pre.score.scores){const z=post.score.scores.find(s=>s.key===a.key);emit('tses_change',{...study,factor:a.key,pre_response_key:resId(pre.r.id),post_response_key:resId(post.r.id),pre_mean:a.mean,post_mean:z?.mean,post_minus_pre:a.mean!=null&&z?.mean!=null?z.mean-a.mean:null});}
  if(scored.filter(x=>x.r.measure==='tses_pre').length>1||scored.filter(x=>x.r.measure==='tses_post').length>1)flag('measure_response',c.study_id,null,'tses_change');
  for(const w of dueWeeks)if(weekly.some(r=>r.week_start===w&&r.completed_at)&&!scored.some(x=>x.r.measure==='weekly_teacher_report'&&x.r.week_start===w))flag('measure_response',c.study_id,null,'missing_weekly_'+w);
 }
 const linkedObservers=new Set([...raw.map(r=>r.observer_id),...obs.flatMap(r=>[r.primary_observer_id,r.secondary_observer_id]),...slots.flatMap(r=>[r.primary_observer_id,r.secondary_observer_id]),...data.reliability.assignments.filter(included).map(r=>r.observer_id)].filter(Boolean));
 for(const r of data.training.filter(r=>linkedObservers.has(r.observer_id)))emit('observer_training',{...r,observer_key:obId(r.observer_id),event_key:evId(r.id),both_at_least_85:r.teacher_fidelity_agreement==null||r.student_behavior_agreement==null?null:Number(r.teacher_fidelity_agreement)>=85&&Number(r.student_behavior_agreement)>=85});
 for(const r of data.clearance.filter(r=>linkedObservers.has(r.observer_id)))emit('observer_clearance',{...r,observer_key:obId(r.observer_id)});
 for(const r of data.reliability.reviewers.filter(r=>linkedObservers.has(r.observer_id)))emit('delivery_reviewer_status',{...r,observer_key:obId(r.observer_id)});
 if(!cases.length)flag('no_records');
 flag('qualitative',null,null,'qualitative_index');
 const entries=[],inventory=[];
 const add=(name,content,count,grain,source)=>{entries.push({name,content});inventory.push({file:name,rows:count,grain,source,crc32:crc32(new TextEncoder().encode(content)).toString(16).padStart(8,'0')});};
 for(const s of DATASETS)add(s.name+'.csv',csvRows(s.columns.map(x=>x.field),tables[s.name]),tables[s.name].length,s.grain,s.source);
 const sourceRows=capture.sources.map(s=>[s.key,s.source,s.status,s.rows]);
 add('source_status.csv',csvRows(['source_key','source','capture_status','source_row_count'],sourceRows),sourceRows.length,'Source capture log','read-only capture');
 const flagsRows=flags.map(f=>[f.severity,f.code,f.study_id,f.record_key,f.dataset,f.detail]);
 add('quality_flags.csv',csvRows(['severity','issue_code','study_id','record_key','dataset','review_instruction'],flagsRows),flagsRows.length,'Review flags; not automatic exclusions','independent export validation');
 const dictionary=DATASETS.flatMap(s=>s.columns.map(col=>[s.name+'.csv',col.field,col.type,col.description,s.grain,s.source,'Blank means missing, unknown, not applicable or unresolved; never impute zero.']));
 for(const [file,columns] of [['source_status.csv',['source_key','source','capture_status','source_row_count']],['quality_flags.csv',['severity','issue_code','study_id','record_key','dataset','review_instruction']],['instrument_scoring_key.csv',['measure','item_number','minimum','maximum','reverse_coded','factor','item_label','scoring_version']],['data_dictionary.csv',['file','column','type_or_allowed_values','definition','row_grain','source','missing_value_rule']]])for(const col of columns)dictionary.push([file,col,'metadata','Capture or review metadata; see file header.','One source/check','export validation','Blank means unavailable or not applicable.']);
 add('data_dictionary.csv',csvRows(['file','column','type_or_allowed_values','definition','row_grain','source','missing_value_rule'],dictionary),dictionary.length,'One row per dataset column','export schema');
 const instruments=Object.entries(INSTRUMENTS).flatMap(([measure,s])=>Array.from({length:s.count},(_,j)=>[measure,j+1,1,s.max,s.reverse.includes(j+1),s.factors.filter(f=>f[2].includes(j+1)).map(f=>f[0]).join('|'),s.labels?.[j]||'Original instrument item '+(j+1),SCORING_VERSION]));
 add('instrument_scoring_key.csv',csvRows(['measure','item_number','minimum','maximum','reverse_coded','factor','item_label','scoring_version'],instruments),instruments.length,'Original item grouping and coding direction; not item text','June 18 scoring materials and provisional scoring module');
 const manifest={export_version:EXPORT_VERSION,capture_started_at:capture.startedAt,capture_finished_at:capture.capturedAt,authoritative_timezone:'America/Denver',scope:'All explicitly non-QA coded research cases, including archived and withdrawn; prospective planner-only positions excluded.',case_count:cases.length,archived_count:cases.filter(c=>c.archived_at).length,withdrawn_count:cases.filter(c=>phaseOnDate(c,today)==='withdrawn').length,quantitative_capture_status:'loaded_with_review_required',analysis_status:cases.length?'research_snapshot_not_final_dataset':'schema_only_no_real_records',source_consistency:'Paginated exact-count reads and roster/authorization rechecks; not a single database transaction. Capture during quiet data-entry periods and reconcile changes before analysis.',scoring_version:SCORING_VERSION,raw_audit_version:RAW_AUDIT_VERSION,quality_flag_count:flags.length,external_materials:['consent/permission/assent documents and code key','individualized BSP and operational definitions, narrative/correction/context notes','original Qualtrics exports, interview recordings/transcripts, weekly open-ended responses and qualitative analytic memos','manual verification of protocol, IRB approval and final inclusion decisions'],files:inventory};
 entries.push({name:'manifest.json',content:JSON.stringify(manifest,null,2)+'\n'});
 entries.push({name:'README.txt',content:'MISSION: REINFORCEABLE | CODED RESEARCH EXPORT\n\n'+
 'This is a sensitive coded research snapshot, NOT anonymous data and NOT an approved final analysis dataset. Store only in authorized password-protected research storage; share only with approved study personnel. The ZIP is not encrypted. Do not send it via ordinary email or upload it to unapproved services.\n\n'+
 'START: read manifest.json, source_status.csv, quality_flags.csv, data_dictionary.csv and instrument_scoring_key.csv. Select current finalized observation_outcomes for visual analysis; preserve revisions separately. Join on study_id and the explicitly named record keys. Source record keys are stable opaque research row UUIDs with prefixes; they do not contain auth IDs. SET, MIS, STEP and CHOICE labels are deterministic only inside this export; they are not durable identifiers across exports. Match source version and protected source records when reconciling across captures.\n\n'+
 'Draft observations are not collected outcomes. Planned slots and availability are not observations. A blank is not zero. Use only validated and reviewed records. Classroom fidelity is item-level implemented / (implemented + not implemented), excluding no opportunity. Student behavior uses occurred / observed intervals under the current unapproved missing-interval convention. Classroom IOA uses exact item matches and observed interval comparisons; verify timer synchronization and mutual no-opportunity convention. Formal linked designation is distinct from arithmetic and investigator approval. Mission scores are descriptive, not classroom fidelity. Eligible instructional dates exclude weekends/recorded holidays; no availability event means expected unless teacher unavailable; review actual exposures and partial-week policy. No automatic phase decision or missing-item imputation. TSES and URP factors use provisional complete-item means; no total URP score. Weekly ratings remain distinct.\n\n'+
 'No names, school labels, contact details, auth identifiers, tokens, survey URLs, source survey response IDs, source item text, BSP content, or free-text notes/transcripts are included. Use protected original records to reconcile qualitative evidence, correction reasons, operational definitions, contact role details, and eligibility/consent. Archived and withdrawn records are retained for investigator inclusion decisions; do not assume they belong in final analysis. Original response revisions and draft records are not independent observations. All protocol deviations and final scoring decisions require investigator review.\n'});
 return {entries,inventory,manifest,flags,tables,caseCount:cases.length};
}
export function packageZip(pkg){return makeZip(pkg.entries);}
