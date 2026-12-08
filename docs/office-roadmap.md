# Office roadmap

## Live in Production (7-Specialist Office)

The current milestone completes seven operational desks in one architectural workspace: Visibility Analyst, GBP Specialist, Reporting Specialist, Data Scientist, Conversion Optimization Specialist, AI Visibility Strategist, and Map & OneBox Specialist. All seven use live workflow labels and actual scoped status. The exact workflow versions and evidence limits are documented in [Seven-specialist architecture](office-seven-specialists-architecture.md).

The room has six workstations and a seventh map briefing station, with seven people, keyboard-accessible projected labels, a compact workflow strip and a docked assignment form. List view, reduced motion, evidence drawers, day/night themes and WebGL fallback remain available. Optional Visibility AI interpretation starts unchecked.

## Implemented today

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

### Verification recorded December 7, 2026

The date above uses America/New_York. [PR #25](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/pull/25) is merged as `8b0ab0cc8e3f6b4ea630353f4f15515a270ccc7c`, preserving reviewed application tree `cb0a83a263c7f781bf23cd1b680110a4ce9a5ea2`. The release passed **1,160 unit tests**, web and worker TypeScript checks, **77 rendered-browser checks with zero runtime errors** in an isolated synthetic component harness, and isolated database acceptance for all four additional roles. CI evidence includes [review run 47987349583](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/actions/runs/47987349583) and successful [merged-commit run 47988350826](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/actions/runs/47988350826). The production telemetry views were applied and independently verified.

The production web deployment is verified: Vercel `dpl_49kEbt1uqvpq8myM9MojHW4x9FWK` is `READY` at the exact merged commit and serves `www.stakeoutsearch.com` and `stakeoutsearch.com`. Read-only unauthenticated production checks confirmed `/` 200, `/office` 307 to `/login`, and `/api/office` 401 JSON.

The worker activation is verified. Railway `6c6ed6f4-8aba-4031-bece-8fc4eaaebe2d` reached `SUCCESS` at the exact merged commit and was the verified active deployment at **11:51 p.m. EST on December 7, 2026**. The 23:51:50 EST check found `worker-specialists-v2` approximately eight seconds old and the generic worker, original specialist, automation, AI, Google and Claude Workspace heartbeats approximately one second old. The older incompatible queue consumer was removed before `OFFICE_ADVANCED_SPECIALISTS_ENABLED=true` was applied.

All seven implemented specialist workflows are live in production. This release record confirms deployment and capability readiness at that time; the synthetic harness and isolated database acceptance remain separate from customer source access or attributed outcomes. The full evidence and ordered handover record are in [Release verification](office-seven-specialists-architecture.md#release-verification).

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
