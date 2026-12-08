# Release candidate — seven-specialist office

The Office has seven functional specialist roles sharing one authenticated workspace, one durable assignment runtime, and one source-backed report contract. The 3D room is a selectable presentation of those roles. It does not authorize a source, start work, run a model, or publish a change.

This document describes the release candidate in the repository. Production readiness additionally requires the compatible worker, its capability gates, the reviewed web deployment, and release verification. The operational runbook is [Stakeout Office](stakeout-office.md); the rendering contract is [Office 3D](office-3d.md).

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

## What each role computes

| Specialist | Selected evidence | Implemented result | Evidence boundary |
| --- | --- | --- | --- |
| Visibility Analyst | Completed saved scan, with an optional compatible earlier scan | Verified local/AI observations, coverage, comparisons and pin receipts; optional separately funded AI interpretation | A captured grid is a spatial sample. Missing points and unparsed observations are not negative results. |
| GBP Specialist | Exact authorized connected profile/location and its saved listing, reviews, posts and change information | Listing review, source-backed findings, and editable reply/post/description drafts where supported | Preparing a draft does not approve a provider write. Publication has a separate destination, approval and action ledger. |
| Reporting Specialist | Saved scan or connected listing anchor, date range, and explicitly selected Google properties | Client report with source-specific current/prior measurements, tables, coverage and downloads | Independent systems retain their own definitions, periods and scopes. Missing observations remain unavailable. |
| Data Scientist | The reporting source selection, including requested current/prior daily GSC and GA4 observations and available GBP daily records | Comparable-metric changes, bounded query/page/channel driver tables, daily coverage, descriptive means/ranges and paired daily changes | It does not claim causal attribution, significance, a trained predictive model, calibrated forecasts or confidence intervals. |
| Conversion Optimization Specialist | Usable selected GA4 property, client anchor, date range and optional exact page scope | Page/channel inspection signals, engagement and native session key-event rate, event definitions, and a testable experiment backlog | Key-event occurrences per session are event intensity. Neither event names nor rates verify a qualified lead or sale. Recommendations do not modify the website. |
| AI Visibility Strategist | Eligible saved Google Search/AI Mode scan with recorded AI capture evidence; optional compatible baseline | Observed AI coverage, business mentions/citations and associated saved receipts | Coverage is limited to the selected Google captures. It does not establish ChatGPT, Claude, Perplexity or other uncaptured platform visibility. |
| Map & OneBox Specialist | Eligible saved Google Maps/Search scan, including any explicit recorded local-result format; optional compatible baseline | Local visibility and result-format review with pin-level evidence, including OneBox only where explicitly recorded | Rank 1 alone is not OneBox evidence. Unknown formats remain unknown; no missing historical format is invented. |

### Data Scientist detail

Source sections remain separate. Current/prior metrics are compared only when their own observations exist. Relative growth from a recorded zero baseline is undefined; rate changes use percentage points, and ranking position retains its unit. Query, page and channel breakdowns overlap and must not be added together. Bounded top rows do not establish exhaustive attribution.

Daily series record expected days, observed days, paired days, mean, minimum, maximum and mean paired change. Pairing uses the preceding equal-length calendar window. Missing dates are unavailable rather than zero. Different providers can use different reporting timezones, and a non-week-aligned window can pair different weekdays. These are descriptive observations suitable for investigation, not independent randomized samples.

### Conversion detail

The collector requests GA4's native `sessionKeyEventRate` where available and displays it as a percentage. It keeps this rate distinct from key-event occurrences divided by sessions. Provider restrictions, missing denominators, absent event definitions and incomplete page coverage remain visible. The experiment backlog proposes a scope, hypothesis, treatment, primary measurement, guardrails and review rule; a person must review and implement a treatment before any outcome can be measured.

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

Performance workflows use `collectOfficeReportingSnapshot`; Data Scientist requests the additional daily series, and Conversion requests the native conversion-rate fields. `collectOfficeAdvancedSnapshot` validates the four new role inputs and binds them to one authorized account and specialist. Its manifest includes a canonical SHA-256 hash over the credential-free frozen content. Saved scan inputs preserve artifact locators privately; public reports expose receipt projections and retrieve protected evidence through the existing evidence endpoint.

The worker uses the existing durable `SNAPSHOT → COMPUTE → PUBLISH` steps, claim fencing, bounded retries and recovery. Here, `PUBLISH` saves the report. A GBP provider action is a separate explicit action, never an automatic consequence of report completion. The Visibility AI variant inserts the existing bounded `ENRICH` step. Cancellation, terminal states, evidence access and source-gap handling remain part of the same runtime.

`OfficeSpecialistReport` carries metrics, findings, supporting tables, drafts, sources, limitations and `hasGaps`, with optional saved evidence. Every metric/table/finding retains source references; receipt-backed findings can also retain evidence IDs. The four new analysis workflows deliberately produce no external-action drafts. Reports can complete with gaps without fabricating missing values.

## Live status and deployment admission

`LIVE` means a role is implemented. `Ready`, `Queued`, `Running`, attention, offline, access-required and connecting states come from its real scoped presentation. Loaded assignment counts are not lifetime totals. The scene beacons pulse only for actual running state, when motion is permitted and the scene is visible.

| Capability | Required worker evidence | Admission gate |
| --- | --- | --- |
| Visibility | Fresh generic worker heartbeat; optional model capability for AI interpretation | Existing Office/model controls |
| GBP and Reporting | Fresh `worker` and `worker-specialists-v1` heartbeats | `OFFICE_SPECIALISTS_ENABLED=true` |
| Data Scientist, Conversion, AI Visibility, Map & OneBox | Fresh `worker` and `worker-specialists-v2` heartbeats | `OFFICE_ADVANCED_SPECIALISTS_ENABLED=true` |

The worker upgrade precedes opening admission. Older queue consumers must be retired before enabling a new workflow gate. The web application does not treat a deployed desk label as proof of worker compatibility. Saved work stays readable when current capability is unavailable.

## Durable observation and outcome read models

`docs/office-telemetry.sql` creates two SQL views over the existing durable records. They are projections of recorded facts, not an additional event-writing pipeline. The views retain `userId`; any server consumer must still apply account authorization and an account predicate. A view name does not create an authorization boundary by itself.

| View | Existing durable records | Meaning |
| --- | --- | --- |
| `ScanObservationSnapshot` | `OfficeScanEvent`, frozen current/baseline/specialist input manifests in `OfficeWorkOrder`, and existing resource bindings | Traceable captured or assignment-frozen evidence with account/client context, snapshot hash, origin and timestamps. Freeze time is not automatically a verified per-pin capture time. |
| `ActionOutcomeRecord` | Recommendations and drafts in saved `OfficeWorkOrder` reports, joined to `OfficeActionExecution` where a GBP action exists | Recommendation or prepared draft, baseline snapshot hash/metrics/period, and recorded execution status. Business outcome remains `NOT_MEASURED` with `observedOutcome = null`. |

An action's provider-confirmed submission does not prove moderation, current publication or commercial impact. The saved draft is the prepared baseline; an approved edited payload has its own action hash. No attributed call, lead, sale, or ranking lift is inferred from the action status. Future outcome measurement can build on these identities after explicit treatment timing and measurement contracts are implemented.

## Release verification

The release candidate must pass deterministic report/source tests, exact-ID authorization tests, worker and web typechecks, the production build and browser workflows. UI checks cover seven role selections, actual state labels, empty and partial sources, unchecked AI interpretation, account-scoped evidence, downloads and separate GBP approval. The 3D tests cover mobile packing, projection and resource cleanup. Fixture tests must not create customer scans or provider writes.

Production completion is recorded only after the reviewed worker and web commits, enabled capability heartbeats, required migrations and smoke checks are confirmed. Longer-term product work is tracked in [Office roadmap](office-roadmap.md).
