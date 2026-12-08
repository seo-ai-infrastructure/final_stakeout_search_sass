# Office workflow contracts and operational edge cases

Contract review: **December 8, 2026**. This document supplements the [seven-specialist architecture](office-seven-specialists-architecture.md). It distinguishes implemented behavior, deliberate limits, and operational requirements. A saved report describes its frozen evidence; it does not establish current provider permission, statistical causality, or a measured business outcome.

## 1. Reporting, Data Scientist and Conversion

All three use `collectOfficeReportingSnapshot`. A selected, authorized saved scan or connected GBP listing anchors the client. The explicitly selected GSC and GA4 properties are independently authorized; matching a business name does not authorize a property.

| Role | Collection and output | Minimum evidence for admission |
| --- | --- | --- |
| Reporting | Native source-specific period measurements; bounded query, page, channel and event breakdowns; GBP daily observations; saved-scan comparisons; client scorecard and downloads. | A valid authorized anchor. Individual source sections may be unavailable. |
| Data Scientist | The same inputs, plus separate current/prior daily GSC and GA4 requests; observed-day and paired-day counts; descriptive means/ranges and paired changes; source-quality and bounded segment analysis. | At least one non-null measurement from an available or partial source. An explicit returned zero is an observation; unavailable data is not. |
| Conversion Optimization | The same base collection, with separate optional requests for native GA4 session key-event rates; measurement review and a proposed experiment backlog. | A selected GA4 property, an available or partial GA4 section, and a non-null current sessions measurement. A failed optional rate does not invalidate otherwise usable sessions. |

### Aggregate and daily measurements

GSC and GA4 period totals come from their own aggregate API requests. They are not calculated by adding the displayed daily or segment tables. Data Scientist requests daily data separately; running two desks on the same dates creates two independently collected and frozen manifests, not a shared provider transaction or a reused snapshot.

There is **no aggregate-to-daily reconciliation check or guaranteed equality** in this version. The validator checks structure, source identity, bounds, dates and hashes, not whether separate provider responses reconcile. Identical property/filter/date selections are necessary for comparison but do not freeze the provider's underlying data across requests. Processing changes, restrictions, incomplete coverage and aggregation differences can affect results.

Additive counts may be compared with complete, equivalently scoped daily totals as an investigation. Unique users are not additive across days. Period rates are not simple means of daily rates, and average positions require their proper weighting. The retained query/page/channel rows are bounded views and must not be added together as an exhaustive or disjoint attribution model. GSC itself does not guarantee all rows and omits dates without data in date-grouped queries. See [Google Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query).

### GBP daily provenance and sparse coverage

Both Reporting and Data Scientist read the selected connected profile/location's `/api/profiles/:id/daily_stats` through Postproxy, with the exact `placement_id` and requested current/prior dates. These are the provider's native calendar-day performance records. The collector does not convert the separate `/stats` trailing 30-day snapshots into invented daily data. Postproxy documents this distinction in its [Google Business reference](https://postproxy.dev/reference/platforms/google-business/).

The reducer deduplicates dates, accepts explicit finite nonnegative values including zero, and leaves absent metric keys unknown. Where views must be derived from impression components, all required components must be present. It sums observed current days and exposes a prior total for an individual metric only when that metric has complete coverage in both requested windows. Metric notes show observed versus expected days; incomplete coverage makes the section partial. Missing or lagging days are not filled with zeros.

The current `gbp-daily` table retains only current-period daily values. Data Scientist can calculate their current-period descriptive statistics, but **does not currently provide paired daily GBP changes**. GSC and GA4 daily tables retain current/prior date pairs when observed. Complete GBP period totals may still be compared independently.

There is no promised two-, three- or five-day freshness SLA. The three-day default reporting buffer is a product default, not proof that Google has finalized all observations. `capturedAt` is the collection-start timestamp, not Google's data-refresh timestamp. The GBP collector currently retains daily records but does not freeze all Postproxy `data_timezone`, coverage-start, provisional-date or per-metric provenance metadata. Missing such metadata must not be read as proof that a value is final. See [Postproxy daily-stat metadata](https://postproxy.dev/reference/profiles/#daily-stats).

### Calendar boundaries and pairing

- Date ranges are inclusive ISO `YYYY-MM-DD` strings, from 1 to 92 days. The preceding equal-length period is the baseline; both windows must be within the supported 480-day lookback.
- The default is 28 days ending three UTC calendar days before collection. Future-date validation also uses the current UTC date.
- The collector passes the same selected calendar strings to each provider. It does **not** convert all providers to a common timezone or an identical set of elapsed hours.
- GSC interprets dates in Pacific Time. GA4 uses the property's reporting timezone. The selected GBP daily series follows its provider's daily buckets; Office does not establish or normalize that timezone from the retained GBP records.
- GSC/GA4 daily pairing uses corresponding calendar offsets in the preceding equal-length window. It is not weekday matching, timezone conversion or a causal treatment/control pairing. Missing current or prior days remain null.
- Saved scans used in period reporting are grouped by UTC `createdAt` date, not their completion time or a verified per-pin capture timestamp.

The same date label across systems therefore does not prove the same observation interval. The sources keep independent denominators, measurement definitions and reporting periods. Explicit GA4 timezone conflicts between an optional rate and its matching base report withhold that rate. Conflicting current/prior daily zones, or conflicts with their corresponding aggregate zones, withhold daily prior values while retaining current daily readings and base totals. Notes identify the separate declared zones. Missing timezone metadata marks uncertainty/partial coverage without itself discarding otherwise valid readings. This is conflict detection, not timezone normalization. See [GSC date semantics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) and [GA4 response metadata](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/ResponseMetaData).

### Page scope and native GA4 session rates

Office's optional page scope is a **normalized path scope**, not byte-for-byte URL equality. Normalization removes the query string and fragment. The UI shows that scope before source confirmation.

| Source | Actual filter behavior |
| --- | --- |
| GA4 | Case-sensitive `landingPage` path matching, with a trailing-slash variant, plus a case-insensitive bare/`www` hostname match. Page breakdowns use `landingPagePlusQueryString`, so query-string variants can appear separately. This is a landing-page cohort, not an arbitrary visited-`pagePath` cohort. |
| GSC | An anchored page-URL expression matching the normalized path across HTTP/HTTPS, bare/`www`, and trailing-slash variants. Returned page URLs retaining a query string do not match that expression. |
| No selected page | The selected property's traffic. GA4 has no added `platform=web` filter, so an app/web property is not described as exclusively website traffic. |

These source populations are not asserted to be identical. A query-specific URL contract would require a deliberate selection/filter enhancement.

Conversion uses Google's native `sessionKeyEventRate`. It never substitutes `userKeyEventRate`, `keyEvents / sessions`, or a `pagePath` cohort. The native rate is collected separately from base GA4 measurements for the same property, dates and filters. It must match the base dimension row and its positive session denominator; a changed denominator does not establish the same population. Failed, missing or restricted optional rates remain null with explicit gap notes; successful base measurements are retained. The collector does not retry a permission error or timeout to invent an alternative metric.

There is no `checkCompatibility` preflight in this version, and mocked request tests do not establish acceptance by every real property. Google's [compatibility method](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/checkCompatibility) describes checking the actual metrics, dimensions and filters. The failure boundary preserves base measurements when the optional rate cannot be read. Explicitly returned numeric zeros remain zeros; restricted or explicitly unavailable empty results are not observations of zero.

## 2. Collection, freezing and partial failure

The initial specialist POST validates its account, source selections, reporting window and worker capability, then performs authorized source collection **before creating the durable work order**. The persisted worker `SNAPSHOT` step validates/checkpoints the already frozen input. It does not fetch GSC, GA4 or GBP again.

| Failure point | Result |
| --- | --- |
| Account access, invalid property/source selection, invalid dates, unauthorized anchor, or incompatible mandatory binding | Request fails before admission. There is no queued worker manifest to retry. |
| An individual GSC, GA4, GBP performance, review or saved-scan section fails after preflight | That source becomes unavailable, while successful independent sections can be frozen. No automatic whole-manifest retry is performed by the worker. |
| A main GSC query/page/total subrequest fails, or a base GA4 batch fails | The affected source section is unavailable; this version does not preserve every successful subreport within that principal section. |
| Optional daily GSC/GA4 reads fail | Aggregate and bounded breakdown data survive; daily coverage is unavailable and the source is partial. |
| Optional native GA4 session-rate reads fail | Base GA4 measurements survive. The missing rate remains null and is identified as a gap. |
| Reporting has partial sources | It can publish `COMPLETED_WITH_GAPS`. |
| Data Scientist has partial sources | It can publish with gaps if at least one relevant measurement remains. Otherwise admission fails. |
| Conversion loses its usable base GA4 sessions measurement | Admission fails; a successful GSC read alone does not satisfy the Conversion contract. Missing only the optional native rate can publish with gaps. |

Thus a GSC success and a GA4 query failure can yield a partial Reporting or Data Scientist brief. It does not imply that every specialist accepts every partial manifest. A connection failure during property-inventory authorization may fail earlier than a later report-query failure.

Frozen hashes establish the recorded input, not its continuing freshness. Saved work remains account-owned and readable when worker capability or a provider connection later becomes unavailable. A new assignment is required to collect refreshed evidence; a saved report is not silently rewritten after a reconnect.

## 3. GBP drafts, approvals and concurrent requests

### Supported draft types and authority

The GBP builder creates up to five reply drafts for loaded reviews needing a reply, one factual description draft when its required captured category facts exist, and one standard informational post draft. These are the implemented artifact types. Attributes, services, hours, scheduling, and other profile changes are not Office draft actions.

Preparing a draft does not establish that Google will permit its publication. Office checks authenticated account access, owned connected profile/location and the applicable listing plan. The existing provider routes retain their own validation. This release does not precompute a complete Google verification/suspension/vertical/post-eligibility matrix, and no per-draft capability flag grants Google permission. Google remains authoritative at the operation. For example, Google's [review-reply API](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews/updateReply) requires a verified location, and Postproxy documents local-post restrictions for some verticals.

GBP access goes through the connected Postproxy profile. GSC/GA4 use the separate Google reporting connection. Disconnecting one is not assumed to revoke or preserve the other; the connection used by the requested operation must still be valid.

### Access revoked or content changed after freezing

Approval is an authenticated Office API request; it is not a background Office outbox job with automatic retry. The server reloads the saved account-owned GBP report/draft, ignores any browser-supplied replacement destination, requires explicit confirmation, and hashes the reviewed text, frozen destination, work order, draft and snapshot identity.

Before claiming the action it checks current app/listing authorization and rereads the listing through the GBP provider. A description must still match its captured original text; a review must still belong to the exact listing, remain available, need a reply, and retain its original reply state. A changed listing name also blocks submission. After claiming the action, execution repeats the signed-in-account check and preparation/fingerprint check before invoking the existing mutation route, which checks access again.

If a disconnect or revoked access is detected before the claim, the request fails without reserving an action. If authorization changes later or the provider rejects the operation after reservation, the saved action is conservatively `UNKNOWN` and is not resubmitted. The application does not independently prove Google's live manager membership from a frozen profile or a cached provider object; the actual provider operation remains authoritative. Provider acceptance is distinct from Google's moderation and current publication state.

### Two tabs approving or editing the same draft

Draft edits are local to each browser until approval; there is no shared live text editor or last-writer-wins draft-save endpoint. The prepared report stays immutable.

`claimOfficeAction` takes an account-scoped transaction advisory lock, locks the saved eligible work order, and checks the action identity and input hash. Database uniqueness constraints cover both `(userId, requestKey)` and `(workOrderId, draftId)`. Only the first claim can invoke the provider route. Another request for the same draft/payload returns the existing action; a changed payload conflicts with HTTP 409, even if the second tab uses a different request key. Approval is therefore one submission per saved draft, not one submission per tab.

This is an Office single-submission guarantee, not a claim of distributed exactly-once Google publication. `UNKNOWN` and `RUNNING` actions prevent automatic resubmission, including after a lost response. There is no action-claim lease that reopens an uncertain draft. A process interruption can leave the action `RUNNING`; inspect the provider destination before deciding on a new assignment. The provider may have its own processing lifecycle.

## 4. ActionOutcomeRecord scope

`ActionOutcomeRecord` is a SQL read model over completed saved reports and the action ledger; it is not a GBP-only table and it is not a measured-outcome write stream.

| Row kind | Inclusion | Action and outcome fields |
| --- | --- | --- |
| `recommendation` | A finding in any `COMPLETED` or `COMPLETED_WITH_GAPS` work order with nonempty `nextStep` or `recommendedAction`. This includes eligible non-GBP findings from Reporting and the advanced desks. | `actionId = null`, `actionPayloadHash = null`, `executionStatus = RECOMMENDED`, `outcomeStatus = NOT_MEASURED`, `observedOutcome = null`. |
| `gbp_draft` | Every saved GBP draft in a completed GBP specialist report, left-joined to the same account/work-order/draft's action if one exists. | Before approval: null action fields and `DRAFT`. After an action: its ID, approved-payload hash and recorded execution status. Business outcome remains `NOT_MEASURED`. |

The view retains the frozen input hash, report metrics/period and original finding or draft. It does **not** create one row for every arbitrary table row. In particular, individual CRO experiment-backlog rows are not separate outcome records in this version; actionable CRO findings enter the recommendation branch. Per-experiment treatment identity, execution tracking and linked outcome measurement are future contracts.

An edited approved GBP payload is identified by the action hash; the draft JSON in this view is still the prepared baseline. The view must not be described as an exact mirror of the provider's current edited text. Account filtering is mandatory; client filtering additionally applies to a client-specific view. See [the view definitions](office-telemetry.sql) and [the scoped readers](../packages/core/officeTelemetry.ts).

## 5. Scan eligibility and ownership between desks

Visibility, AI Visibility and Map & OneBox scan-analysis assignments require account-owned, valid frozen evidence from a `COMPLETED` or `PARTIAL` scan, with at least one actually completed point. The selectable inventory is bounded to the newest 200 qualifying records. A declared completion counter alone does not validate the saved pin evidence. A scan manifest supports at most 225 pins, valid coordinates and distinct point identities/anchors. Malformed current or baseline evidence is an input-selection error, not a provider outage. Reporting, Data Scientist and Conversion can instead use an eligible metadata-only scan as a client anchor and obtain their usable measurements from other authorized sources; they do not all require a complete scan-analysis manifest.

| Saved capture surface | Visibility Analyst | AI Visibility Strategist | Map & OneBox |
| --- | --- | --- | --- |
| Google mobile web Search (`mobile_chrome`) | Eligible | Eligible with the AI condition below | Eligible |
| Google app Search (`mobile_google`) | Eligible | Eligible with the AI condition below | Eligible |
| Google Maps app (`mobile_maps`) | Eligible | Ineligible | Eligible |
| Google desktop AI Mode (`desktop_aimode`) | Eligible | Eligible by the recorded surface | Ineligible |
| Historical Apple Maps (`mobile_apple`) | Eligible for saved-evidence review | Ineligible | Ineligible |

For an eligible Google Search surface, AI eligibility requires at least one of: `trackAiOverviews = true`, a recorded parsed/legacy AI state, or a recorded `aiOverview = true`. AI Mode itself satisfies the AI condition. A positive AI answer, business mention or citation is **not** required. A capture that confirms an absent AI answer can be useful evidence. Local Pack, Local Finder, organic results and AI Overview are observations within a saved Search surface, not separately selectable Office scan types. Reviewing a historical Apple Maps record does not enable a new Apple capture.

A Google Search scan containing both local and AI capture evidence can therefore qualify for all three desks. These are independent assignments; none must finish before another begins. The account's two-active-assignment limit still applies.

| User's question | First desk and distinctive output |
| --- | --- |
| What did this scan establish overall? | Visibility Analyst: capture coverage, local top-three presence, independent AI observation flags and receipts. Its baseline change calculation currently compares local top-three presence on paired eligible pins. Leaving **Add AI interpretation** unchecked still computes these deterministic AI observations. |
| Where was the business named, featured or cited in the captured AI results? | AI Visibility Strategist: separate observed AI populations, citation-domain evidence, per-pin audit/priorities and baseline changes for each supported AI signal. It analyzes saved captures without launching a new model conversation. |
| How did local ranks, geographic coverage and explicit result formats change? | Map & OneBox: local rank distribution, geographic groupings, pack/finder/OneBox evidence and paired rank changes. It does not invent uncaptured brand-entity triggers or treat every first-place result as OneBox. |

The desks intentionally do not have identical local-ranking denominators. Visibility's known-rank top-three metric can include a recorded rank in an explicit OneBox result. Map & OneBox excludes explicit OneBox from ordinary multi-result rank metrics and reports its ownership separately. A count difference between those metrics is not automatically a collection defect. Positive OneBox evidence requires a completed pin with explicit `finderShown = false` and `rankFrom = single_business`; rank 1, one returned name or a short result list alone is insufficient. Missing historical result-format fields stay unknown.

The frozen AI flags are overview presence, named, featured, listing-cited and website-cited. Featured means a captured card or inline recommendation; it is not an independent call-button/call-action flag. A distinct AI call-action audit is not implemented by these five fields.

### Exact baseline compatibility

The shared frozen-scan comparator requires all of the following; matching the keyword and grid size alone is insufficient.

| Dimension | Required match |
| --- | --- |
| Ownership and identity | Same account and different frozen snapshot IDs; assignment admission separately rejects using the same source scan as both current and baseline. Keyword and business name match after NFKC normalization, lowercasing and whitespace normalization. The captured Place ID, KGMID and domain match exactly after trimming/null normalization; absent identities must also match. |
| Capture settings | Exact saved surface, network, phone model, ISP selection mode and AI-capture setting. ISP choices are trimmed, deduplicated, bounded to the first 25 choices and sorted before equality; ordering within the retained normalized set is ignored. Reordering more than 25 distinct raw choices can change which choices are retained. |
| Grid geometry | Exact grid size, spacing in kilometres, center latitude/longitude and declared point count. There is no coordinate or distance tolerance. A different radius/spacing, a 3×3 versus 7×7 grid, or a shifted center is incompatible. |
| Point anchors | Exact ordered `(row, column, latitude, longitude)` anchors after snapshot sorting. Missing, shifted or differently indexed anchors are incompatible. Matching only the center is insufficient. |
| Chronology | Both snapshots have valid completion timestamps, and the baseline completed strictly earlier. Equal completion times are incompatible. |

Comparable change uses only the corresponding points where the metric is actually observed in both snapshots. Partial scans need not have every point completed, but unknown outcomes never become zeros. With no usable pairs, there is no change metric. The comparator imposes no same-weekday/hour rule, maximum baseline age or minimum elapsed interval.

The shared comparator does not compare campaign IDs, client/location IDs, city/state/ZIP display fields, device-instance identity, per-pin actual ISP, browser state or an uncaptured locale. Its contract is the frozen fields above, not proof of identical real-world conditions.

**Admission differs by desk and is preserved:** Visibility can accept an incompatible owned baseline and publish the current-scan brief with the comparison withheld and explicit limitations. AI Visibility and Map & OneBox reject an incompatible baseline with HTTP 409 before creating a work order. Their route also requires the same canonical client binding and their runtime rechecks it. Visibility retains its current-source binding and account/evidence checks without that additional baseline-client equality requirement. Neither path adds a requirement that the two saved location-binding IDs be identical.

Canonical client mappings can be derived from a Place ID, then a KGMID, or a campaign fallback. Two campaigns without shared Google identifiers can receive different client bindings even when their frozen scan fields match. Advanced admission does not silently merge those bindings by name. A differing binding is not by itself proof of two independently verified businesses.

The advanced picker previews normalized metadata compatibility; the server additionally checks the full frozen anchors. The Visibility picker uses its existing raw name/keyword/surface and earlier-creation-time filter, so it is not a complete expression of the server's frozen compatibility contract. The server's result is authoritative. This review fixes ISP-order handling in the advanced picker without changing Visibility admission or the evidence drawer.

## 6. Worker freshness, recovery and rollback

### Exact status threshold

Every required heartbeat is fresh only while its server-calculated age is **strictly less than 90 seconds**. At 90 seconds or older, it is stale. GBP/Reporting require both `worker` and `worker-specialists-v1`; the four advanced desks require both `worker` and `worker-specialists-v2`. An implementation's `LIVE` label is independent of these availability checks.

The worker attempts its maintenance tick every 15 seconds, without overlapping ticks. It refreshes heartbeats only after recovery, automation and dispatch processing succeed and its queue connection is ready. This interval is not a guarantee during a database or queue failure. The workspace refreshes API state every 10 seconds and recomputes presentation time every 15 seconds, so the visible transition occurs on a subsequent refresh/render rather than at an exact browser timer deadline.

With a stale or absent generic heartbeat the presentation is **Worker unavailable**. With a fresh generic heartbeat but missing/stale specialist capability it is **Connecting specialist**. Recorded queued/running rows remain saved and visible; they are not changed to failed just because the health badge becomes unavailable. Access and refresh errors have their own presentation states. A saved work order's last recorded `RUNNING` state does not prove a currently executing process.

### Interrupted steps and durable recovery

- A claim has a fixed **120-second step lease**, at most **three claimed attempts**, and a monotonically increasing fencing token. There is no periodic renewal of that step lease.
- A compatible live worker's maintenance tick selects expired running leases and eligible ready/retry rows that have been untouched for more than 60 seconds. It inspects at most 40 rows per transaction. Supported workflow versions are filtered **before** that limit, so unsupported older work cannot fill every recovery batch.
- Recovery invalidates the previous fence, creates a new dispatch generation and resumes from the last committed checkpoint. A current unexpired fence is required to checkpoint or publish; checkpoint, successor readiness and dispatch intent are committed atomically.
- A non-model step whose third running attempt expires fails with `RECOVERY_LIMIT`. BullMQ uses one delivery attempt and no independent stalled-job business retry; PostgreSQL owns step recovery.
- If no compatible worker is alive, queued or interrupted work waits durably. No separate service advances leases simply because time passes. Recovery resumes when a compatible worker returns; the 90-second status threshold is not a guaranteed job-recovery latency.

The 15-minute deadline applies to optional model interpretation, not to every deterministic assignment. Recovery of an uncertain running `ENRICH` step follows the special no-resubmission policy below.

### Disabling the advanced gate or rolling back

`OFFICE_ADVANCED_SPECIALISTS_ENABLED=false` stops refreshing `worker-specialists-v2`. It does **not** cancel assignments, disable the compatible runtime's claims, or rewrite frozen workflow versions. Already admitted advanced work continues to claim, dispatch, recover and finish on the compatible worker. New admission may remain open until the last advertised heartbeat ages out; a source-collection request admitted before expiry can still be in flight afterward.

For an incident rollback:

1. Disable capability advertisement on **every** advanced-capable worker instance. Keep compatible workers available to process existing durable work.
2. Wait until the last capability heartbeat is at least 90 seconds old, verify admission is closed, and account for already-started collection requests. The specialist POST has a 120-second route duration setting; verify actual requests and queue state rather than treating a fixed sleep as proof of a closed queue.
3. Drain unsupported-version assignments to terminal states on the compatible worker, or explicitly cancel them through the existing fenced cancellation path. Inspect any started external/model action separately; flag changes do not reverse those effects.
4. Verify no queued or running work requires a workflow absent from the rollback image, then retire the compatible worker and switch consumers. Do not drop durable rows or mutate their workflow versions to force compatibility.

An older-only consumer set cannot complete newer workflow versions. It may acknowledge an unsupported queue delivery without claiming it, leaving the durable row waiting for compatible recovery. The current recovery fix prevents unsupported rows from starving supported recovery; it does not retroactively patch an older deployed image or make old code understand new work. Do not mix incompatible queue consumers while new-version admission is open.

## 7. Optional Visibility AI failure policy

`visibility_analyst.ai.v1` uses `SNAPSHOT → COMPUTE → ENRICH → PUBLISH`. The deterministic `COMPUTE` checkpoint is verified independently and remains the basis of the report. Ordinary model unavailability, missing/revoked credentials, allowance exhaustion, deadline/timeout, or an invalid generated interpretation yields a blocked/failed/unknown enrichment with a limitation; it can still publish the deterministic brief as `COMPLETED_WITH_GAPS`.

Each physical model HTTP request has a 60-second abort bound, with authorization/cancellation checked before calling and monitored every two seconds. The surrounding enrichment deadline is bounded by the step lease minus two seconds and the frozen 15-minute model deadline; queue waiting consumes that model deadline. These timers do not guarantee every surrounding database operation completes within 60 seconds. Only an explicitly retryable, confirmed-safe provider outcome can enter the bounded attempt loop. An ambiguous transport response or provider acceptance is not speculative permission for another paid call; unresolved usage reservations remain unresolved.

If a worker disappears during `ENRICH`, expired-lease recovery marks that interpretation unknown and advances to `PUBLISH` without a second model call. If deterministic evidence or its checkpoint fails integrity/scope validation, the report is not published as trustworthy: missing measured results, corrupt evidence/report, or a missing frozen model configuration can fail the assignment. Cancellation still takes precedence. Graceful degradation preserves verified measurements; it does not bypass their checks.

## Review verification

The December 8 contract review added regressions for unavailable-versus-zero measurements, independent optional-rate failure, matching rate denominators, timezone conflicts, exact source-filter behavior, usable-source counts, malformed saved evidence and normalized scope/ISP selection. The combined repository suite passed **1,178 tests**, with zero failures or skips. Web and worker TypeScript checks and `git diff --check` also passed.

The read-only [PostgreSQL recovery-selection regression](../scripts/verify-office-recovery.sql) passed on an isolated database branch: before the fix, 40 selected unsupported rows yielded zero supported work; afterward, the later supported step was selected. Its synthetic CTEs neither read nor mutate saved orders. It excludes row locking, so it proves selection/batching rather than concurrent claims or full recovery execution. A new full-function database run from the local executor was unavailable because the database hostname did not resolve; the previously recorded launch acceptance is not relabeled as a new run.

Provider behavior is exercised with controlled fixtures in this review. No customer scans, paid model requests or GBP publications were performed. These checks establish the documented application behavior, not a customer's live provider permission or a measured commercial outcome.

## Implementation references

- [Source collector](../apps/nextjs/src/lib/officeReportingSources.ts), [advanced admission](../apps/nextjs/src/lib/officeAdvancedSources.ts), and [specialist API](../apps/nextjs/src/app/api/office/specialists/route.ts).
- [Reporting reducers](../packages/core/officeReporting.ts) and [Data Scientist / Conversion builders](../packages/core/officeAdvancedPerformance.ts).
- [GBP action preparation and execution](../apps/nextjs/src/lib/officeGbpActions.ts), [approval endpoint](../apps/nextjs/src/app/api/office/[id]/actions/route.ts), [claim ledger](../packages/core/officeActions.ts), and [uniqueness constraints](office-specialists.sql).
- [Runtime](../packages/core/officeRuntime.ts), [frozen scan analysis](../packages/core/officeAnalysis.ts), and [advanced eligibility](../packages/core/officeAdvancedSpecialists.ts).
