# Research Admin Batch 5 — release review

Scope: development preview only. Actual study records, recruitment, phase changes, teacher-facing emails, and game access remain untouched.

## Changes

- Outcome graphs resolve effective phase history, omit invalid, future, mismatched, and missing values from plots, and explicitly flag source rows requiring review. The original records remain in exports.
- Quick CSV uses case-insensitive duplicate-code detection, strict dates, and warns on phase-history mismatch. Whitespace cannot become a zero-valued outcome.
- Observer access loss clears protected details, pending asynchronous loaders, schedule and independent reviewer panels, and unsaved form values; pending operations cannot repaint private details after access is lost.
- Researcher calendar preview explicitly says reservations are disabled.
- Fictional database replay seeds separate fake auth users compatible with the historical clean migration schema.
- Browser smoke workflow uses actual application HTML, CSS and JS in Chromium with a fictional transport and all remote app/network calls blocked. Tests desktop navigation, graph review, ZIP download, mobile calendar, volunteer paired reservation, researcher read-only preview, sign-out and unauthorized access. It does not exercise production authentication, RLS, or real participant data.

## Required before fieldwork / release

- Verify full CI on exact proposed release commit and inspect the protected Vercel preview.
- Review current approved IRB amendment and document concurrence, intervention duration, maintenance window, missing intervals, mutual no-opportunity agreement, and missing teacher measure scoring conventions.
- Verify approved storage of coded exports, consent and permission records, survey originals, interview data, and code keys. Coded ZIP is confidential and not encrypted.
- Confirm classroom observation windows, data collector authorizations and availability, and the schedule with the researcher. Do not publish held or unconfirmed enrollments.
- Researcher signs in to the protected preview and checks participant record transitions and collector workflow using an approved fictional QA case; never create real observations as a test.
- Review the existing server-side phase-transition and launch gates independently from advisory monitoring.
- Production promotion is a separate release decision; no automatic phase changes or observer sign-up publication.

Browser fixtures are fictional and ephemeral; no participant identifiers are present.
