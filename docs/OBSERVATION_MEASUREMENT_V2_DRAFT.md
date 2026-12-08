# Observation measurement v2 — isolated draft
Status: **Fictional QA only. Do not merge or deploy as an approved research instrument.**

This branch begins the December 7 measurement audit refinements. The new pure module is `observe/measurement-v2.mjs`. The separate replay UI is `observer/measurement-qa/index.html`. It uses fabricated records, in-memory submission snapshots, and a restrictive content security policy. It does not import the live observer/auth code or connect to any database. It is not a replacement for live timing or Sam calibration.

## Run the isolated tests
```sh
node --test observe/measurement-v2.test.mjs observer/measurement-qa/fixtures.test.mjs
node --test observe/observation-model.test.mjs observe/opportunity-analysis.test.mjs
```
Serve the repo locally using a static HTTP server; navigate to /observer/measurement-qa/. No credentials are needed. Do not enter participant information. Do not serve the live observer or admin portal in this sandbox.

## Walkthrough
1. Select Mixed scoring, submit, and inspect the raw fictional snapshot. Correct 2/3 = 66.7%; known unobservable event excluded; original item-level convention retained as supplemental.
2. Select No fidelity opportunities, submit. Fidelity is null; student behavior = 1/120.
3. Select Student unobservable, submit. Student percentage is null; fidelity = 100%.
4. Select Blank replay. Submission fails until every target is explicitly reviewed and all 120 intervals are resolved. Open an opportunity at the trigger; record its score at the assessment time. Record known unscoreable opportunities separately from periods where occurrence itself could not be determined.
5. Select Paired IOA example. Submit A and B individually, confirm common start and observability, compare at ±5 s: teacher 4/7 = 57.1%; student 100/115 = 87.0%. Compare ±2 s if desired. This is a numerical demonstration, not validated tolerance.
6. Dense event candidates and observability boundaries are flagged, not silently interpreted as final agreement. Keep both raw records. The 1-second default start-offset threshold and 2/5-second event tolerances are **provisional QA candidates**.

## What remains before formal activation
- Chair review and applicable IRB authorization of individualized opportunity-based scoring, missingness and revised IOA. Define minimum observation observability/valid-data criteria and exact timestamp/episode conventions.
- Independently score Sam and additional realistic practice; calibrate timestamp anchoring, clock synchronization, tolerances, exclusion rules and dense-event cases. Freeze procedure before baseline. Preserve original Nora/Kai/Sam records.
- Integrate reviewed definitions and target version snapshots into live observer and training controls, retain existing simplicity. Keep game targets stable. Update final server-side validation and transactionally reconcile raw events, item rollups and summaries. Do not permit bypass of observer access controls.
- Build and test database migrations in an isolated local database only: separate nullable outcome fields and reasons, versioned formal agreement fields, immutable raw records and comparison audit trail, independent null denominators and outcome-specific coverage. Do not alter existing historical records or use production data.
- Update admin, mastery indicator (descriptive), graphs, coded export and research data dictionary after approvals. Retain four instructional weeks. Retain item-level scores and legacy formal IOA rather than silently changing meaning of existing columns.
- Execute full local database and browser tests, verify accessibility and simultaneous-observation burden with observers, then obtain explicit release authorization. No live workflow changes were made by this commit.
