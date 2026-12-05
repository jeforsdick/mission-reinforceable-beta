# Research Admin — Batch 1 usability audit

Scope: December 5, 2026. Source review of all nine workspace destinations, the existing participant-detail renderer, observer/weekly calendar integration, task board, integrity monitor, and teacher-measure reconciliation. This is a code-based review, not an authenticated browser usability test. No production release, live data mutation, new schema migration, or revised scientific scoring rule in this batch.

## Findings and changes
- Overview: rename ambiguous paired-summary coverage; consolidate links to the primary follow-up queue and direct intake navigation. Run detailed integrity checks on demand. Preserve the old diagnostic summary in a collapsed troubleshooting section.
- Participants: section shortcuts for preparation, current records, intake, archives. Archives are real-case read-only summaries, not Game Studio targets. Preparation checklists and formal evidence retain existing sources; logistics and reminders are separate.
- Teacher Measures: dedicated destination and participant-specific filter; preserve the existing reviewed numeric CSV import and scoring. Clearly distinguish not-due measures, archived records, original data and provisional scoring. Confirm before discarding an unsaved local CSV import.
- Calendar: distinguish semester planning and official weekly assignment tools, support subsection links that reveal collapsed panels. Avoid loading calendar tools at sign-in unless requested. Refresh linked preparation/weekly/integrity views after calendar changes.
- Observer Team: load training details when opened, guard against stale fetch results, refresh the central research snapshot after recording a clearance. Preserve existing authorization and scoring procedures.
- Game Studio: current game-authoring records separate from explicitly flagged QA cases and test accounts. Historical real research cases belong under Participants, with no editing or game-launch button.
- Data & Exports: retain the existing interim observation export and link to teacher-report exports; do not represent this as the final analysis package.
- Navigation: common desktop and mobile destinations in both dashboard and participant detail views, subsection links reveal their containing disclosure, focus/scroll to the intended section, and honor native modified-click behavior.
- Sign-out: invalidate pending UI loads, abort the calendar mount, clear research panels and local import/authoring state.

## Outstanding issues and deliberate boundaries
- Batch 2: reconcile actual instructional-day eligibility, phase-decision gates, simultaneous baseline/probe timing, raw fidelity and student-behavior scoring, IOA eligibility and denominators, procedural fidelity sampling/availability evidence, legacy adherence and missing-item scoring decisions. These are methodological and server-side issues, not resolved by navigation cleanup.
- Before intervention: replace legacy shared-survey personalization instructions with the investigator's approved individualized weekly-survey links and test token completion/email delivery. The original recorded tasks remain intact; do not activate emails during baseline.
- Batch 3: final coded dataset/export manifest, historical/withdrawn-record handling, completeness reconciliation and qualitative references.
- Fieldwork and release verification: test actual participant linking, observer clearance, sign-up/approval/attendance, replacement scheduling, full collection/finalization/IOA lifecycle, responsive authenticated browser views, and security/permissions. Reconcile the working specification with the current approved protocol. No claim that every usability defect or research requirement is resolved.
- Existing old layout assertions outside the required release workflow may still reference retired legacy layouts. Review those tests for genuine regressions before final release rather than weakening them.
