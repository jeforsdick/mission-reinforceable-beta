# Sam calibration without retraining — development draft

## Guiding constraint
Keep the existing Observer portal, Sam collection controls, Nora/Kai training, completed qualification records, and field criterion. Begin with the existing 4:52 practice exercise (20 scheduled 15-second intervals, final partial interval 285–292 seconds). The original collector records timestamps at scoring, not opportunity onset. The new Sam comparison is read-only through the existing admin-authorized RPC. It does not write attempts or change qualification.

## Investigator workflow
1. Jess and each observer use the existing Sam video and familiar practice collector. Agree on the same video start, no pausing/rewinding during independent collection, and submit before discussing ratings. Keep the same practice plan.
2. After the read-only add-on is approved for use, select the appropriate saved attempts on the existing Sam Practice Comparison page. Confirm independent collection, common start, and whether fidelity opportunities were jointly observable. If visibility is uncertain, the legacy records cannot establish a valid fidelity denominator; do not invent exclusions from missing clicks.
3. Compare provisional ±2 and ±5 second score-click windows using same-target one-to-one matching without using implementation scores. Matches are candidates only.
4. Review video-event identity after independent submission. Assign a common reference code only to records of the same actual opportunity for the same fidelity target. Distinct events have distinct codes; mark uncertainty. Reference review tests pairing, not high agreement. Review the complete video separately for events missed by both observers.
5. Determine whether score-click timestamps are adequate across representative practice episodes, including omissions, closely spaced events and simultaneous student recording. Neither tolerance is selected automatically. Add an onset tap only if evidence shows it is necessary.
6. Explain essential scoring clarifications in the existing team meeting; document competency and calibration without repeating full training. The existing live collector still conflates no opportunity/unobservable and rejects zero scoreable fidelity; those remain live-study integration requirements.
7. Do additional short calibration only if needed. Formal revised measurement remains pending investigator/faculty review and applicable authorization.

## Scope
Development branch only. Existing Sam admin page and comparison module are updated; the collector, training records, video source and database migrations are untouched. The browser test uses a fictional response from the existing read-only RPC. No actual observer or participant data is accessed. Coded comparison files exclude names, notes and original record/event IDs. Coded practice records must still be stored in approved storage. QA auth is mocked, not a production security certification. Practice IOA is never study IOA.
