# Live in Production (7-Specialist Office)

The Office has seven functional specialist roles sharing one authenticated workspace, one durable assignment runtime, and one source-backed report contract. The 3D room is a selectable presentation of those roles. It does not authorize a source, start work, run a model, or publish a change.

This document describes the production release verified on **December 7, 2026 (America/New_York)**. The reviewed web deployment, compatible activated worker, specialist capability heartbeats and telemetry views are verified. The operational runbook is [Stakeout Office](stakeout-office.md); the rendering contract is [Office 3D](office-3d.md). The implemented capabilities below are distinct from the future work in [Office roadmap](office-roadmap.md#next-milestones).

Operational contracts reviewed **December 8, 2026** are specified in [Workflow contracts and operational edge cases](office-workflow-contracts.md). That supplement defines source populations, daily-data provenance, exact baseline matching, approval concurrency, partial collection, worker expiry and rollback. The December 7 verification table below remains the historical launch baseline.

## Workflow registry

The role IDs are shared by the frontend roster and core `OfficeRole`. Workflow versions are persisted with each assignment and select the correct worker computation. The source of truth is `packages/core/officeSpecialistTypes.ts`, with Visibility versions in `packages/core/officeTypes.ts`.

| Desk | Role ID | Specialist | Persisted workflow |
| --- | --- | --- | --- |
| 01 | `visibility` | Visibility Analyst | `visibility_analyst.v1` |
| 02 | `gbp` | GBP Specialist | `gbp_specialist.v1` |
| 03 | `reporting` | Reporting Specialist | `reporting_specialist.v1` |
| 04 | `data-science` | Data Scientist | `data_scientist.v1` |
| 05 | `conversion` | Conversion Optimization Specialist | `conversion_optimization.v1` |
| 06 | `ai-visibility` | AI Visibility Strategist | `ai_visibility_strategist.v1` |
| 07 | `maps-onebox` | Map & OneBox Specialist | `map_onebox.v1` |

Visibility also supports the separately selected `visibility_analyst.ai.v1` workflow. **Add AI interpretation** starts unchecked. Selecting another specialist does not silently enable model inference. The six specialist report workflows are deterministic and use no new phone sessions.

## Implemented today

| Specialist | Selected evidence | Implemented result | Evidence boundary |
| --- | --- | --- | --- |
| Visibility Analyst | Valid completed or partial saved scan with completed points; optional earlier baseline | Verified local/AI observations, coverage, local top-three comparison and pin receipts; optional separately funded AI interpretation | A captured grid is a spatial sample. Missing points and unparsed observations are not negative results. An incompatible owned baseline withholds comparison. |
| GBP Specialist | Exact authorized connected profile/location and its saved listing, reviews, posts and change information | Listing review, source-backed findings, and editable review-reply, standard post and factual description drafts under the builder's captured-fact rules | Preparing a draft does not approve a provider write or establish Google eligibility. Approval rechecks current authority and destination state before and after the action claim. |
| Reporting Specialist | Saved scan or connected listing anchor, date range, and explicitly selected Google properties | Client report with source-specific current/prior measurements, tables, coverage and downloads | Independent systems retain their own definitions, periods and scopes. Missing observations remain unavailable. |
| Data Scientist | The reporting source selection, plus current/prior daily GSC and GA4 reads and native GBP daily records | Comparable-metric changes, bounded query/page/channel tables, daily coverage, descriptive means/ranges and paired GSC/GA4 daily changes; current-period GBP daily analysis | It does not reconcile separate aggregate/daily reads or provide paired GBP daily changes, causal attribution, significance, calibrated forecasts or confidence intervals. |
| Conversion Optimization Specialist | Usable selected GA4 property, client anchor, date range and optional normalized landing-page scope | Page/channel inspection signals, engagement and optional native session key-event rate, event definitions, and a testable experiment backlog | Key-event occurrences per session are event intensity. Missing native rates stay unavailable. Neither event names nor rates verify a qualified lead or sale. Recommendations do not modify the website. |
| AI Visibility Strategist | Eligible saved Google Search scan with the AI capture setting or recorded AI observations, or AI Mode scan; optional compatible baseline | Independent observed AI populations, business mentions/citations, per-signal baseline changes and associated saved receipts | A positive AI answer is not required. Coverage is limited to the selected Google captures; it does not establish visibility on uncaptured platforms. |
| Map & OneBox Specialist | Eligible saved Google Maps/Search scan, including any explicit recorded local-result format; optional compatible baseline | Local visibility and result-format review with pin-level evidence, including OneBox only where explicitly recorded | Rank 1 alone is not OneBox evidence. Unknown formats remain unknown; no missing historical format is invented. |

### Data Scientist detail

Reporting, Data Scientist and Conversion share `collectOfficeReportingSnapshot`. Period totals are separate native aggregate reads; they are not sums or means of displayed daily or top-row tables. Different assignments freeze independently collected manifests. There is no aggregate-to-daily reconciliation or promise that two desks' reads at different times match. Reporting already includes GBP daily records; Data Scientist adds daily GSC and GA4 requests.

Source sections remain separate. Current/prior metrics are compared only when their own observations exist. Relative growth from a recorded zero baseline is undefined; rate changes use percentage points, and ranking position retains its unit. Query, page and channel breakdowns overlap and must not be added together. Bounded top rows do not establish exhaustive attribution.

Daily series record expected days, observed days, paired days, mean, minimum, maximum and mean paired change where corresponding observations exist. Pairing uses the preceding equal-length calendar window. Missing dates are unavailable rather than zero. The collector sends the same ISO calendar dates to providers without cross-provider timezone normalization; GSC uses Pacific Time, GA4 its property timezone, and retained GBP rows do not establish a common timezone. Non-week-aligned windows can pair different weekdays. These are descriptive observations suitable for investigation, not independent randomized samples.

GBP daily observations come from the connected location's native Postproxy `daily_stats`, not fabricated days from rolling historical snapshots. Missing keys and lagging days remain unknown. GBP prior period totals require complete per-metric coverage in both windows; the retained daily table is current-period only. A three-day default buffer is not a provider freshness SLA. Full provenance and failure rules are in [source contracts](office-workflow-contracts.md#1-reporting-data-scientist-and-conversion).

### Conversion detail

The collector requests GA4's native `sessionKeyEventRate` in optional bounded reads and displays it as a percentage only with a matching base row and positive matching session denominator. An optional failure preserves base GA4 measurements and leaves the rate unavailable; there is no fallback to `userKeyEventRate`, key-event occurrences divided by sessions, or a different cohort. There is no live `checkCompatibility` preflight. Provider restrictions, missing denominators, absent event definitions and incomplete page coverage remain visible.

The page field uses normalized host/path scope. GA4 filters session landing pages and hostname; its page table retains query-string variants. GSC matches normalized HTTP/HTTPS, bare/`www` and trailing-slash variants without query strings. These populations are not asserted to be identical. The UI previews this scope before confirmation. The experiment backlog proposes a scope, hypothesis, treatment, primary measurement, guardrails and review rule; a person must review and implement a treatment before any outcome can be measured.

### Scan eligibility matrix

All cells assume account-owned, valid `COMPLETED` or `PARTIAL` saved evidence with at least one completed point. Local Pack, organic results and AI Overview are observed components of a Search capture, not independent Office surface IDs.

| Saved scan surface | Visibility | AI Visibility | Map & OneBox |
| --- | --- | --- | --- |
| Google Search: mobile web or Google app | Yes | Yes when AI capture was enabled or AI observations were recorded | Yes |
| Google Maps app | Yes | No | Yes |
| Google desktop AI Mode | Yes | Yes | No |
| Historical Apple Maps | Yes, saved-evidence review | No | No |

A multi-surface Google Search capture can serve all three desks. Start with Visibility for the overall captured baseline, AI Visibility for separate AI signal populations/citations, or Map & OneBox for local ranks and result formats. The assignments are independent and still share the two-active-assignment account limit. Unchecked AI interpretation does not disable deterministic AI observations. Map & OneBox excludes explicit OneBox from ordinary rank denominators; Visibility's known-rank top-three metric can include it.

The five frozen AI fields are overview presence, named, featured, listing-cited and website-cited. Featured is a card/inline recommendation, not a distinct call-button or call-action flag. Independent AI call-action analysis remains outside this version.

**Compatible baseline** means the same account, normalized keyword/business identity, captured identifiers, exact surface/network/device/ISP/AI settings, exact grid size/spacing/center/count, matching per-pin row/column/coordinate anchors, and a strictly earlier completion timestamp. Grid comparisons have no coordinate tolerance. AI Visibility and Map & OneBox additionally require the same canonical client binding and reject an incompatible baseline before admission; Visibility preserves its current brief and withholds an incompatible comparison. The [complete baseline contract](office-workflow-contracts.md#exact-baseline-compatibility) specifies normalization, missing outcomes, client-mapping limitations and picker differences.

## Assignment and execution

```mermaid
flowchart TB
  UI["Office forms and saved reports"] --> API["Authenticated Office routes"]
  UI --> Scene["Seven selectable stations"]
  API --> Sources["Authorize exact source IDs"]
  Sources --> Frozen["Freeze bounded source manifest"]
  Frozen --> Ledger["OfficeWorkOrder and steps"]
  Ledger --> Worker["Claim, validate and compute"]
  Worker --> Result["Saved report and receipts"]
  Result --> API
  Result --> Approval["Explicit GBP draft approval"]
  Approval --> Action["OfficeActionExecution"]
```

`StakeoutOffice.tsx` coordinates the workflow strip, docked source form and saved work. The client selector filters the view. Submission still carries exact identifiers, and the server checks account ownership and eligibility before collecting or freezing evidence. A displayed business name cannot authorize a listing, GSC property or GA4 property.

Performance workflows use `collectOfficeReportingSnapshot`; Data Scientist requests the additional daily series, and Conversion requests optional native conversion-rate fields. Source collection happens during the initial authenticated POST, before creating the durable order; the worker's `SNAPSHOT` step validates that frozen manifest without fetching providers again. `collectOfficeAdvancedSnapshot` validates the four new role inputs and binds them to one authorized account and specialist. Its manifest includes a canonical SHA-256 hash over the credential-free frozen content. Saved scan inputs preserve artifact locators privately; public reports expose receipt projections and retrieve protected evidence through the existing evidence endpoint.

The worker uses the existing durable `SNAPSHOT → COMPUTE → PUBLISH` steps, claim fencing, bounded retries and recovery. Here, `PUBLISH` saves the report. A GBP provider action is a separate explicit action, never an automatic consequence of report completion. The Visibility AI variant inserts the existing bounded `ENRICH` step. Cancellation, terminal states, evidence access and source-gap handling remain part of the same runtime.

Ordinary `ENRICH` failure preserves verified deterministic results and can publish `COMPLETED_WITH_GAPS`; an ambiguous paid request is not automatically repeated. Evidence corruption, missing measured checkpoints, cancellation or loss of authority still prevents trustworthy publication. See [the failure policy](office-workflow-contracts.md#7-optional-visibility-ai-failure-policy).

`OfficeSpecialistReport` carries metrics, findings, supporting tables, drafts, sources, limitations and `hasGaps`, with optional saved evidence. Every metric/table/finding retains source references; receipt-backed findings can also retain evidence IDs. The four new analysis workflows deliberately produce no external-action drafts. Reports can complete with gaps without fabricating missing values.

## Live status and deployment admission

`LIVE` means a role is implemented. `Ready`, `Queued`, `Running`, attention, offline, access-required and connecting states come from its real scoped presentation. Loaded assignment counts are not lifetime totals. The scene beacons pulse only for actual running state, when motion is permitted and the scene is visible.

| Capability | Required worker evidence | Worker capability advertisement |
| --- | --- | --- |
| Visibility | Fresh generic worker heartbeat; optional model capability for AI interpretation | Existing Office/model controls |
| GBP and Reporting | Fresh `worker` and `worker-specialists-v1` heartbeats | `OFFICE_SPECIALISTS_ENABLED=true` |
| Data Scientist, Conversion, AI Visibility, Map & OneBox | Fresh `worker` and `worker-specialists-v2` heartbeats | `OFFICE_ADVANCED_SPECIALISTS_ENABLED=true` |

The worker upgrade precedes opening admission. Older queue consumers must be retired before enabling a new workflow gate. The web application does not treat a deployed desk label as proof of worker compatibility. Saved work stays readable when current capability is unavailable.

**Heartbeat TTL is 90 seconds:** every required heartbeat must be strictly younger than 90 seconds; a stale generic heartbeat produces unavailable status, while a fresh generic heartbeat without specialist capability produces connecting status on the next UI refresh. **Partial collection is source-specific:** a later GSC/GA4/GBP query failure can preserve successful sections and publish a report with `hasGaps = true`, but invalid/unauthorized selections fail before admission, Data Scientist still needs an observed metric, and Conversion still needs usable GA4 sessions; the queued `SNAPSHOT` step does not retry provider collection.

Steps use a fixed 120-second lease and at most three claims, with PostgreSQL fencing and recovery. Disabling an advertisement flag is an eventual admission gate, not cancellation: compatible workers continue existing jobs. A rollback must allow the last heartbeat and in-flight source requests to settle, then drain or cancel unsupported work before removing the compatible consumer. See [worker recovery and rollback](office-workflow-contracts.md#6-worker-freshness-recovery-and-rollback).

## Durable observation and outcome read models

`docs/office-telemetry.sql` creates two SQL views over the existing durable records. They are projections of recorded facts, not an additional event-writing pipeline. The views retain `userId`; any server consumer must still apply account authorization and an account predicate. A view name does not create an authorization boundary by itself.

| View | Existing durable records | Meaning |
| --- | --- | --- |
| `ScanObservationSnapshot` | `OfficeScanEvent`, frozen current/baseline/specialist input manifests in `OfficeWorkOrder`, and existing resource bindings | Traceable captured or assignment-frozen evidence with account/client context, snapshot hash, origin and timestamps. Freeze time is not automatically a verified per-pin capture time. |
| `ActionOutcomeRecord` | Findings with `nextStep`/`recommendedAction` in any completed `OfficeWorkOrder`, plus completed GBP drafts left-joined to `OfficeActionExecution` | Non-GBP actionable findings have null action identity and `RECOMMENDED`; GBP drafts have `DRAFT` or their action's recorded status. Business outcome remains `NOT_MEASURED` with `observedOutcome = null`. |

An action's provider-confirmed submission does not prove moderation, current publication or commercial impact. The saved draft is the prepared baseline; an approved edited payload has its own action hash. No attributed call, lead, sale, or ranking lift is inferred from the action status. Future outcome measurement can build on these identities after explicit treatment timing and measurement contracts are implemented.

The outcome view does not create one record per arbitrary report-table row; individual CRO experiment-backlog entries are not yet separately tracked treatments. GBP approvals use an account transaction lock plus unique request and work-order/draft identities, so concurrent tabs cannot independently submit the same saved draft. Changed approved payloads conflict; uncertain action outcomes never automatically reopen for resubmission. [Action contracts](office-workflow-contracts.md#3-gbp-drafts-approvals-and-concurrent-requests) define revocation and concurrency precisely.

## Release verification

Verification recorded **December 7, 2026 (America/New_York)**. [PR #25](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/pull/25) merged as `8b0ab0cc8e3f6b4ea630353f4f15515a270ccc7c`. Its application tree, `cb0a83a263c7f781bf23cd1b680110a4ce9a5ea2`, matches the reviewed tree. CI evidence includes [review run 47987349583](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/actions/runs/47987349583) and the completed, successful [merged-commit run 47988350826](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/actions/runs/47988350826).

| Verification | Recorded result | Scope |
| --- | --- | --- |
| Unit tests | 1,160 passed | Automated repository suite for the reviewed application tree. |
| Static checks | Web and worker TypeScript checks passed | Both application targets. |
| Rendered browser workflows | 77 checks passed; zero runtime errors | Isolated synthetic component harness, including the seven-role UI and assignment/report flows. This is not a signed-in production customer session. |
| New workflow acceptance | All four additional roles passed | Isolated database acceptance for Data Scientist, Conversion Optimization, AI Visibility and Map & OneBox. |
| Production telemetry views | Applied and independently verified | `ScanObservationSnapshot` and `ActionOutcomeRecord` over the existing durable records. Outcomes remain `NOT_MEASURED`. |
| Production web deployment | Vercel `dpl_49kEbt1uqvpq8myM9MojHW4x9FWK` is `READY` at the exact merged commit | Production aliases `www.stakeoutsearch.com` and `stakeoutsearch.com` point to this deployment. |
| Production worker handover | Railway `be7f04fb-cb2f-45c6-a179-5b6cc76e6cf0` is `SUCCESS` at the exact merged commit | The older incompatible deployment `2a5353f5-c306-4875-8889-7dd9acd95945` was `REMOVED` before advanced admission was enabled. |
| Advanced activation order | Old consumer removed at 23:45:50.626 EST; `OFFICE_ADVANCED_SPECIALISTS_ENABLED=true` applied at 23:46:04 EST on December 7, 2026 | The incompatible consumer was removed before the four new workflows were enabled. |
| Verified worker activation | Railway `6c6ed6f4-8aba-4031-bece-8fc4eaaebe2d` reached `SUCCESS` at 23:51:43.615 EST at exact commit `8b0ab0cc8e3f6b4ea630353f4f15515a270ccc7c` | This was the verified active deployment at 11:51 p.m. EST on December 7, 2026. |
| Production capability heartbeats | At 23:51:50 EST, `worker-specialists-v2` was updated at 23:51:41.932 EST, approximately eight seconds earlier | Generic worker, original specialist, automation, AI, Google and Claude Workspace heartbeats were also fresh, approximately one second old. |
| Read-only production HTTP smoke | `/` returned 200; `/office` returned 307 to `/login`; `/api/office` returned 401 JSON | Unauthenticated requests confirmed the expected public and protected route boundaries. |

The browser and database checks establish behavior with controlled fixtures. They do not establish access to a customer's live Google properties, provider publication success, attributed business outcomes or production worker availability. The 3D checks additionally cover mobile label packing, projection and resource cleanup; their construction measurements are documented in [Office 3D](office-3d.md#verification-status).

The seven-specialist Office is live in production. The release evidence above is a point-in-time verification at 11:51 p.m. EST on December 7, 2026; runtime status continues to use fresh scoped records and capability heartbeats. It does not certify customer Google access, external publication or business outcomes. Longer-term product work is tracked separately in [Office roadmap](office-roadmap.md).
