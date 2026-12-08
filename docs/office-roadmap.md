# Office roadmap

## Release candidate — seven-specialist office

The current milestone completes seven operational desks in one architectural workspace: Visibility Analyst, GBP Specialist, Reporting Specialist, Data Scientist, Conversion Optimization Specialist, AI Visibility Strategist, and Map & OneBox Specialist. All seven use live workflow labels and actual scoped status. The exact workflow versions and evidence limits are documented in [Seven-specialist architecture](office-seven-specialists-architecture.md).

The room has six workstations and a seventh map briefing station, with seven people, keyboard-accessible projected labels, a compact workflow strip and a docked assignment form. List view, reduced motion, evidence drawers, day/night themes and WebGL fallback remain available. Optional Visibility AI interpretation starts unchecked.

## Implemented in this candidate

| Area | Delivered scope |
| --- | --- |
| Verified visibility | Saved-scan analysis, compatible comparisons and pin receipts, with an existing separately selected AI interpretation option. |
| GBP | Authorized listing/review analysis, prepared drafts and an explicit single-submission provider approval path. |
| Reporting | Source-backed current/prior reporting and downloads with frozen scope, source citations and coverage limitations. |
| Data Scientist | Descriptive current/prior analysis, bounded segment drivers and daily GSC/GA4/GBP coverage and comparisons. |
| Conversion | GA4 page/channel and native session key-event rate review, measurement checks and a proposed experiment backlog. |
| AI Visibility | Observed mentions/citations and coverage from eligible saved Google Search and AI Mode captures. |
| Map & OneBox | Saved local visibility and explicit result-format observations; unknown formats stay unknown. |
| Observation foundation | `ScanObservationSnapshot` reads existing durable scan events and frozen assignment inputs. |
| Outcome foundation | `ActionOutcomeRecord` retains recommendations, baseline hashes/metrics and GBP execution state; business outcomes remain `NOT_MEASURED`. |

Before this milestone is called live, the release owner must confirm the reviewed worker and web deployments, schema/view prerequisites, fresh capability heartbeats and production smoke checks. Admission for the four new workflows stays behind `OFFICE_ADVANCED_SPECIALISTS_ENABLED` until the compatible worker is serving the queue.

## Next milestones

These are planned product capabilities, not claims about the current release. No delivery dates or customer outcomes are implied.

| Priority | Next capability | Completion evidence |
| --- | --- | --- |
| 1 | Measure outcomes for reviewed actions and experiments | Explicit treatment identity/time, frozen baseline, predeclared outcome and review window, linked follow-up observations, and confounder handling. Keep execution success separate from business impact. |
| 2 | Broaden reliable observation history | Consistent per-source daily series and capture provenance, missingness/retention rules, exact business/location identity, and explicit result-format collection wherever supported. Historical unknowns remain unknown. |
| 3 | Connect commercial attribution | Authorized calls, forms, leads and sales with stable identities, deduplication, attribution windows and consent boundaries. Validate qualified outcomes before associating them with recommendations. |
| 4 | Add calibrated forecasts | Sufficient stable histories, explicit seasonality and intervention handling, held-out backtests, error calibration, prediction intervals, drift monitoring and clear unsupported cases. A descriptive trend alone does not qualify. |
| 5 | Expand AI platform coverage | Named, authorized capture mechanisms for additional platforms, platform-specific source/evidence contracts and repeatable evaluation. Keep platform coverage visible instead of extrapolating from Google observations. |
| 6 | Add voice collaboration | User-started voice sessions, clear transcription/retention controls, accessible text parity, and explicit confirmation before any assignment or external action. A spoken suggestion must not silently publish a change. |
| 7 | Deepen cross-specialist coordination | Explicit handoff artifacts and reviewed dependencies between reports, experiments and actions, while keeping account scope and each specialist's evidence boundary visible. |

## Product decisions that continue to apply

The Office remains useful when a source is missing: show coverage and the next available action. An implemented role can be temporarily connecting, offline or access-limited. Surface these states through real worker capability rather than decorative activity.

Preserve a direct route from the specialist to its source form and from each finding to its evidence. Keep the report's recorded scope and time visible. Treat recommendations as hypotheses to review, record executed treatments separately, and leave attributed outcomes unmeasured until supported by an explicit measurement contract.

The architectural room can gain richer licensed people or furniture after mobile performance and lifecycle checks. Its role is to make the team and selected work understandable; essential actions and evidence remain accessible in the DOM workspace.
