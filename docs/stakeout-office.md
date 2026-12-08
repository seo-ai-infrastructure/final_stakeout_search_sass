# Stakeout Office: seven specialist workflows

Office is an authenticated product at `/office` inside the existing Stakeout Search account. It reuses account ownership, shared client/location bindings, connected source permissions, and session rules. Seven specialists work from authorized saved evidence: Visibility Analyst, GBP Specialist, Reporting Specialist, Data Scientist, Conversion Optimization Specialist, AI Visibility Strategist, and Map & OneBox Specialist. The Visibility Analyst retains explicitly optional model interpretation and opt-in automatic reviews of future scans. The other six workflows compute deterministic reports from selected frozen sources.

All seven desks have assignment and saved-result views. A LIVE label identifies an implemented workflow; the separate desk status reports actual account access, worker capability, and saved work. Selecting a desk only opens its controls. Assignment buttons, downloads, and approved external changes remain separate actions.

## Available

- Choose an existing completed or partial scan, optionally with an earlier comparison scan.
- Assign an authorized connected Google listing to the GBP Specialist for a sourced audit, recent activity, and editable review-reply, description, and post drafts.
- Assign a saved scan or connected listing to the Reporting Specialist, choose a reporting period, and optionally add explicitly selected Search Console and GA4 properties.
- Save a bounded, account-scoped work order with frozen input hashes and capture-specific artifact paths.
- Execute SNAPSHOT → COMPUTE → PUBLISH on the independent `stakeout-office-steps` BullMQ queue. PostgreSQL owns state, checkpoints, dispatch intent, claims and recovery.
- View real progress, coverage, supported observations, recommendations, comparisons and saved evidence. Cancel outstanding work.
- Open original recording links only when the frozen capture-specific path and metadata match. Legacy or unavailable recordings have an explicit gap; current scan links are labelled as current.
- Reuse platform client/location/resource-binding IDs from the Search API. Source identity is a Google Place/entity ID, an exact connected profile/location pair, or an explicit campaign relationship, never a display-name authorization join. A sampling center is a search area, not a verified business address.
- Enable analysis for admins, explicit Office grants, and verified accounts with paid Test Lab enrollment. Entitlement and account status are checked again by the worker.

One phone session remains one phone session. Verified briefs, automatic reviews, GBP audits, and client reports use **zero new phone sessions and zero model tokens**. Specialist admission reads the selected connected sources and freezes the result before queuing deterministic work. Optional Visibility Analyst interpretation records provider usage separately. Creating a report or audit does not publish drafts, send messages, create public sharing links, or launch scans. GBP publication uses the distinct approval flow below.

## Specialist workflows and source scope

| Specialist | Workflow | Required anchor | Saved result |
| --- | --- | --- | --- |
| Visibility Analyst | `visibility_analyst.v1` (optional `visibility_analyst.ai.v1`) | Account-owned completed/partial scan | Verified visibility brief, matching-point comparisons and pin receipts |
| GBP Specialist | `gbp_specialist.v1` | Authorized Google profile ID and exact provider location path | Listing audit, source ledger, bounded activity tables, and editable drafts |
| Reporting Specialist | `reporting_specialist.v1` | An account-owned completed/partial scan with completed points, or an authorized connected listing | Period scorecard, supporting tables, findings, source ledger, and coverage notes |
| Data Scientist | `data_scientist.v1` | Owned scan/listing anchor and explicit performance source selection | Measurement quality, separate source changes, bounded segment contributions, daily variation and missingness |
| Conversion Optimization Specialist | `conversion_optimization.v1` | Owned scan/listing anchor plus authorized GA4 session data | Engagement, native session key-event rates, page/channel opportunities, event-definition review and experiment backlog |
| AI Visibility Strategist | `ai_visibility_strategist.v1` | Eligible saved Google search/AI Mode capture with AI tracking or saved AI evidence | Independent answer-presence, naming, featuring, listing/domain-citation measures and pin receipts |
| Map & OneBox Specialist | `map_onebox.v1` | Eligible saved Google Maps/search capture | Local rank coverage, spatial gaps, explicit result-format/OneBox observations and matched-point receipts |

The six specialist workflows use SNAPSHOT → COMPUTE → PUBLISH. Their snapshots contain sanitized source values, source identifiers, collection times, selected periods, and limitations. No credential or raw provider response is included. The worker verifies account scope and the saved input hash, computes the report without network/model inference, and verifies the deterministic report again before publication. `PUBLISH` here saves a private Office result; it does not publish a Google change or deliver a client message.

`OfficeWorkOrder.scanId` is nullable for these workflows. A GBP-backed assignment binds the exact `profileId|locationId` resource even when no scan exists. A verified Google place ID can reuse an existing account-owned location binding; a missing place ID does not authorize a name-based join. When an API request supplies both a scan and a listing, their known place IDs and saved client mappings must agree. The assignment UI asks for one client anchor.

Listing selection reuses existing GBP access and management-plan rules. Each read verifies the selected profile, exact location path, and returned listing identity. A client-view label filters presentation; it does not authorize source reads or mutations. GSC and GA4 selections are checked against properties accessible through the requesting account's Google connection. Selecting a property also requires the user's confirmation that its exact scope belongs in this client's report. A saved scan or matching business name never silently selects an Analytics property.

### GBP Specialist

The audit reads listing fields, returned attributes, listed services and category suggestions, action links, recent reviews, Google post records, existing open watchdog changes, and daily performance. Each section reports its own failures and collection limits. Category suggestions require business confirmation. An unanswered attribute is not a false attribute, an empty watchdog list is not a new Google comparison, and post status is not post engagement data.

The audit includes at most 100 recent reviews and inspects at most 300 recent connected-account posts, retaining the selected listing's Google records. These are bounded source reads, not lifetime totals. Performance uses 28 days ending three UTC days before collection and the preceding 28 days. Missing metrics and missing days remain unknown. Call-button clicks, website clicks, and direction requests do not establish answered calls, unique customers, leads, or sales.

Up to five review-reply drafts prioritize unanswered low-rated or unrated reviews. Description and informational-post drafts use captured listing facts and currently listed services. Drafts do not invent availability, discounts, credentials, customer relationships, or promised results. The user reviews the text before choosing a publication action.

### Reporting Specialist

The default report covers 28 days ending three UTC days before collection. A custom inclusive period may contain 1–92 days; the equal-length preceding period must also fit within the supported 480-day selection window. Every source receives the same requested dates, while source-specific timezone, freshness, and coverage limits remain visible.

| Source | Scope and comparison rules |
| --- | --- |
| GBP performance | Exact connected listing. Current totals sum supplied daily values; a previous-period comparison is withheld unless both periods contain every expected day for that metric. |
| Reviews | Exact listing and review posting dates, collected from up to 200 recent reviews. Incomplete coverage produces observed lower-bound counts and withholds prior comparisons. Reply status is observed when collected, not reconstructed at the historical period end. |
| Search Console | Explicit accessible property, using Web Search aggregates. Optional page scope preserves the page restriction across aggregate, query, and page requests. Query privacy omissions and bounded breakdowns are disclosed; rows are not substituted for aggregate totals. |
| GA4 | Explicit accessible `properties/...` ID. Optional page scope combines the selected hostname with the landing-page path. Whole-property reports may include other locations; the confirmation names that scope. Key events use the property's configuration and are not independently verified lead outcomes. |
| Saved scans | Account-owned captures matched by verified place/entity identity or the selected scan's campaign. The latest current/prior captures are chosen within each exact keyword/entity/grid/surface/network series. Comparisons use eligible points present on both sides. |

Page scope ignores tracking query strings and fragments and treats HTTP/HTTPS, optional `www`, and a trailing slash as page variants where the source permits them. The report records that scope; it is not a cross-client domain-name guess. GA4 adds an explicit hostname restriction so a shared property's identically named path does not select another site's traffic.

The scan section considers at most 500 matching records and 20 current-period series, with explicit bounds and unreadable-source notes. Scan dates describe saved runs, not verified per-pin capture timestamps. Overall scan prior values are withheld because the mix of scanned keywords/points can differ; matched comparisons are in the supporting table. Scan rates are discrete saved observations, not continuous ranking averages.

Each source is marked `available`, `partial`, `not_connected`, `not_selected`, or `unavailable`. Missing sources are not converted to zero. Missing prior rows and zero baselines do not become invented percentage changes. Findings describe observed differences and next checks without claiming causes or predicting performance. GBP interactions, GSC clicks, GA4 sessions/key events, and scan rates remain distinct measurements.

### Data Scientist and Conversion Optimization

Data Scientist uses the same authorized period and property choices as Reporting, adding bounded daily GSC/GA4 series. It identifies missing dates, compares only known current/prior values, and describes source quality, separate metric changes and bounded page/channel contributions. Daily means and paired changes use observed days; missing days are not zero. Aggregate association, geography and adjacent dates do not establish causation, independent experimental samples or statistical significance. No calibrated probability, forecast, or attributed call outcome is produced by this version.

Conversion requires a selected, authorized GA4 property with usable sessions. The source confirmation starts unchecked, and changing scope clears it. The specialist reviews engagement, configured key events, landing pages and channels and produces measurable experiment candidates. Where available, session key-event rate is Google's native session metric; repeated event occurrences divided by sessions are never substituted for it. Configured events are not independently verified leads or answered calls. The workflow does not fetch a live landing-page DOM, change a website, execute an experiment or claim conversion lift.

### AI Visibility and Map & OneBox

AI Visibility accepts supported saved Google search and AI Mode captures with AI tracking or saved AI evidence. It keeps answer triggering, business naming, featuring, listing citation and verified domain citation separate, with each rate's own eligible denominator. Unparsed or absent capture evidence remains unknown. Domain/source summaries and review priorities refer to frozen receipts. This version does not initiate conversational fan-out, Gemini app capture or voice/Assistant transcription.

Map & OneBox accepts supported Google Maps/search captures. It describes local rank coverage, spatial gaps, rank bands and explicit result-format markers. A rank of one alone is never a OneBox observation. A single-business/OneBox result requires the saved explicit format marker; unknown or malformed metadata stays unknown. A captured single-business result is not generalized into a complete Brand Knowledge Panel audit, a call-button audit or brand-entity causation.

Both roles may compare an earlier compatible saved scan. The web collector checks ownership, Google surface, subject, keyword, target IDs, grid, network and saved point anchors; admission also checks the baseline's client mapping. Current and baseline evidence is frozen inside the assignment, with its own snapshot hashes and an enclosing manifest hash. Public report evidence contains receipt projections only. The existing authenticated drawer retrieves capture locators server-side after ownership and integrity checks.

### Saved reports and exports

Completed specialist reports remain private, account-scoped saved work. The report view includes metrics, supported findings, next steps, tables, source citations, collection times, selected scopes, and coverage limitations. Refreshing source inventory or opening a provider page does not rewrite the saved report; create a new assignment for new evidence.

The authenticated export route `/api/office/[id]/export?format=html` or `?format=markdown` downloads the complete saved specialist report. HTML is a self-contained, print-friendly document with escaped source text and no scripts or remote assets. Markdown escapes untrusted source text. Both include the source ledger and limitations. Export does not create a public URL or send anything to a client. Source links open authorized current records and may reflect changes since the frozen report was collected.

## GBP approval and execution

The GBP report's drafts follow this sequence:

1. Open a saved draft and inspect its exact Google profile, listing, and review destination when applicable.
2. Edit and review the text. Editing clears any previous approval selection.
3. Select the initially unchecked approval box for that exact text and destination.
4. Press the explicit publish/update button. A desk selection, assignment, saved report, or download is not publication approval.

The action API loads the saved draft from the account-owned completed report. It accepts edited text but never trusts a browser-supplied destination. Before execution it rechecks Office access, listing permission, listing identity, and the current description/review reply against the captured original. A stale destination or changed existing text requires review before a new assignment. Validated changes use the existing GBP update, review, or post routes, including their provider rules and history.

`OfficeActionExecution` records an input hash and owns a durable, once-per-draft claim. Unique keys on `(userId, requestKey)` and `(workOrderId, draftId)` prevent concurrent or repeated submissions from creating another provider request. Action states are `RUNNING`, `SUCCEEDED`, `FAILED`, and `UNKNOWN`. A successful action means the provider route confirmed submission; the Google destination remains the authority on moderation and live publication.

An ambiguous provider/network outcome is recorded as `UNKNOWN` when it can be saved. A process interruption can leave `RUNNING` pending. Check the saved action status and the actual Google listing, review, or post manually before taking another action. There is no automatic provider retry, and refreshing Office does not resend. The ledger also retains failed claims; resolving a problem does not reopen the same draft for publication. A later action requires a fresh, reviewed assignment after the provider outcome has been checked. These action semantics are separate from retries of read-only/deterministic Office workflow steps.

## Optional AI interpretation

The unchecked **Add AI interpretation** option uses a separate versioned workflow: SNAPSHOT → COMPUTE → ENRICH → PUBLISH. It preserves verified measurements and adds labelled hypotheses and proposed review steps from at most four current-scan receipts. Every finding must cite a loaded observation and an inspected pin. Structured output is validated again before publication; the model cannot change verified numbers or execute its proposals. Earlier comparison receipt text is not supplied to the model.

An account owner can save an OpenAI, Claude, or Google Cloud API key through Model settings. Connection and model selection are separate; the server permits only tested model profiles with defined transport, output schema, usage accounting, and limits. Keys use a dedicated AES-256-GCM vault with account/provider/version authenticated context; browser responses contain masked metadata only. A saved key is configuration, not proof that provider access or credit is valid. Owners can revoke credentials even after Office access ends. Managed funding is available only when its explicitly named provider key is configured. BYOK never silently switches to platform funding.

Initial limits are $0.10 in estimated provider usage per assignment, $3 per account per UTC day, and three physical provider requests total. OpenAI and Claude profiles allow 1,600 output tokens per request; the supported Google profiles allow 4,096 combined thinking/output tokens. A repair shares those same request and cost ceilings. Cost units are millionths of a US dollar (1,000,000 micros per dollar). Prices are frozen with the provider profile; displayed estimates are not provider invoices. The daily limit can be reduced through configuration.

Admission reserves allowance atomically before a request. Provider hosts are fixed, request sizes/timeouts are bounded, and no hidden SDK retry loop exists. Unknown accepted outcomes retain reservations across days and are not automatically resent. Aggregate usage includes retries and late responses after cancellation. Provider, credential, budget, or output failures preserve the verified brief with an explicit AI gap.

### Google Cloud connections and Model Garden

The Google Cloud API-key adapter supports two explicit scopes, both on the fixed `aiplatform.googleapis.com` host:

| Connection | Request scope | Supported Office model profiles |
| --- | --- | --- |
| Express mode | Global publisher path without a project in the URL | `gemini-3.8-flash` |
| Google Cloud project | Explicit project ID, fixed `global` location | `gemini-3.8-flash`, `gemini-3.5-flash-lite` |

Keys are sent in the `x-goog-api-key` header, never a URL. The connection mode/project is saved with each immutable credential version and frozen into the work order. Changing mode or project requires a replacement key; changing an allowed model within the same connection does not. Queued work keeps its original model and credential scope. Requests use strict JSON output and low thinking, with no search grounding, tools, or agent launch. Google thinking tokens count as output, and cached prompt tokens are not double-counted. Missing or inconsistent usage remains reserved and unresolved. An incomplete or safety-blocked response cannot publish interpretation, but known usage is settled and the verified brief remains available.

Model Garden contains more than this adapter's current allowlist. Hosted Claude/OpenAI partner APIs require Google IAM/OAuth and model-specific enablement; self-deployed models additionally require a deployed endpoint. Those transports, ADC/workload identity, and Agent Garden agent deployment are not enabled by saving a Gemini API key. Agent Garden samples can be integrated as later workflows under Office's evidence, budget, and action contracts. A listing in a catalog is not a claim that a customer's project has access.

The 3.8 Flash profile reserves usage at the undiscounted global list rates of $1.50/$7.50 per million input/output tokens; promotional credits are excluded. Flash-Lite uses $0.30/$2.50. Model support, credentials, and pricing must be reverified when adding or changing profiles. Official references: [Cloud API authentication](https://docs.cloud.google.com/gemini/platform/models/start/api-keys), [Model Garden model access](https://docs.cloud.google.com/gemini/platform/models/model-garden/use-models), [Google model pricing](https://cloud.google.com/model-garden/pricing), [Claude authentication](https://docs.cloud.google.com/gemini/platform/models/partner-models/claude/anthropic-managed), [OpenAI partner authentication](https://docs.cloud.google.com/gemini/platform/models/partner-models/openai/responses), and [Agent Garden](https://docs.cloud.google.com/gemini-enterprise-agent-platform/build/agent-garden).

### Later scheduled reporting integration

The current Reporting Specialist is an on-demand, deterministic workflow. Scheduling, deferred model interpretation, and client delivery are not enabled by assigning a report. Office keeps Neon/BullMQ as the authoritative workflow runtime; optional Visibility Analyst interpretation uses standard synchronous model calls. Google ADK graphs, managed agents, and deferred/batch execution are optional later integrations, not prerequisites for the specialist workflows.

A scheduled Reporting Specialist can freeze its client, reporting window, source snapshots, and model profile; compute verified metrics; reserve its budget; submit an eligible deferred interpretation; checkpoint the external interaction ID; release the worker lease while waiting; retrieve and validate the result; then publish the brief and stage any delivery action. Recovery must retrieve a known submission instead of creating another paid request. Submission ambiguity keeps an unresolved reservation, cancellation reconciles any started usage, and no deferred job silently falls back to higher-priced standard service.

Google documents a 50% token discount for eligible deferred Gemini calls on the global Interactions API, a target of 95% of turns finishing within 24 hours, and seven-day state retention. These properties affect scheduling and evidence retention; they are not an immediate-response guarantee or a discount on all Office infrastructure. The async adapter needs its own capability, authentication, cancellation, and usage tests before activation. See [Deferred tier](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier) and [ADK autonomous scheduling](https://docs.cloud.google.com/gemini-enterprise-agent-platform/scale/efficiency/autonomous-scheduling).

## Automatic future reviews

An owner explicitly enables **Automatically review future scans in this campaign** for a selected existing scan. Rules use exact account/campaign IDs and shared client/location bindings. Automatic reviews always use the verified three-step workflow: no new phone scans or model calls.

Scan finalization saves an immutable source snapshot, monotonic result revision, and matching dispatch intents in the same transaction as terminal metrics. Completion time identifies a result generation; it is never substituted for device capture time. Duplicate finalization deduplicates, reruns get new revisions, and the matcher creates at most one work order per rule/event pair. Later edits to the source cannot rewrite the frozen input.

Rules are initially off and future-only. Pausing prevents queued work from advancing; resuming creates a new rule version and does not backfill old completions. The worker rechecks entitlement and rule validity. Two active assignments and twenty automatic briefs per account per UTC day bound admission; excess eligible events wait instead of being dropped. Failed or unsupported evidence remains an explicit gap.

## Observation and outcome discipline

`ScanObservationSnapshot` and `ActionOutcomeRecord` are named SQL read models over the original durable records, defined in `docs/office-telemetry.sql`. They introduce no second write stream. The same transaction that records a scan finalization, assignment, completed recommendation or GBP action makes it visible in the corresponding view.

`OfficeScanEvent` remains the immutable revisioned scan-finalization ledger while the existing `OFFICE_AUTOMATION_ENABLED` worker flag is enabled. This recording does not require a user's standing assignment. Replayed finalizations deduplicate; unsupported/failed captures preserve their gap reason. New frozen pin projections also retain explicit result-format and OneBox observations. Historical snapshots without those optional fields remain valid and unknown for those measurements.

Assignment observations retain current/baseline scans and specialist source manifests linked to the private work order. They are separate observation origins, not extra independent experiments; consumers must not add an assignment copy and its finalization event as two samples. Completion time remains a result-generation timestamp, not a fabricated device capture time. The finalization view's client/location binding is resolved from the current account-owned resource mapping; the assignment's binding is the saved binding.

Recommendation outcome records include stable finding IDs, source/evidence references, the original input hash, saved baseline metrics, period and limitations. They begin as `RECOMMENDED`, with outcome status `NOT_MEASURED` and a null observed outcome. GBP draft records preserve the prepared baseline and, once an approved action exists, its payload hash and actual `DRAFT`/`RUNNING`/`SUCCEEDED`/`FAILED`/`UNKNOWN` execution disposition. A provider-confirmed submission never fills in lead, call, revenue or ranking attribution. Later measurement ingestion and calibrated outcome modeling remain separate work.

The TypeScript readers require account scope and optionally exact client scope, cap reads at 100 records and return private server-side manifests. They are not public API endpoints; snapshot locators must not be returned as browser DTOs.

## Deployment

Apply the additive migrations in this order before deploying the web and worker code:

1. `docs/platform-clients.sql`
2. `docs/office-runtime.sql`
3. `docs/office-model.sql`
4. `docs/office-runtime-ai-upgrade.sql`
5. `docs/office-automation.sql`
6. `docs/office-google.sql`
7. `docs/office-specialists.sql`
8. `docs/office-telemetry.sql`

The existing Railway worker starts the Office queue separately from its phone queues, within the same service. API reads and normal worker startup do not run schema migrations. A 15-second recovery tick admits saved events, drains durable dispatch intent, and records a heartbeat; the UI shows unavailable state after ninety seconds without a fresh heartbeat.

Use the same dedicated random 32-byte base64 `OFFICE_VAULT_KEY` on web and worker. It is server-only and must never be committed or silently rotated. Optional managed keys are `OFFICE_OPENAI_API_KEY`, `OFFICE_ANTHROPIC_API_KEY`, and `OFFICE_GOOGLE_API_KEY`. Managed Google scope uses `OFFICE_GOOGLE_MODE` (`express` by default, or `project`) and, for project mode, `OFFICE_GOOGLE_PROJECT`. Google location is fixed to `global`. `OFFICE_MODEL_DAILY_LIMIT_MICROS` can lower the built-in daily ceiling.

Deploy the upgraded worker with `OFFICE_MODEL_ENABLED` and `OFFICE_AUTOMATION_ENABLED` disabled first. Confirm its `worker-ai-v1` capability heartbeat and retirement of the old worker. Enable both flags on the worker and redeploy; confirm its `worker-automation-v1` heartbeat, which appears only while automation is enabled. Then enable the corresponding web flags and redeploy. API admission also checks the corresponding capability heartbeat. Do not admit four-step work while an older three-step-only worker can consume the queue.

For the additive Google upgrade, preserve existing model/automation flags and vault keys. Apply `office-google.sql`, then deploy both applications with `OFFICE_GOOGLE_ENABLED` absent or false. Confirm the upgraded worker's `worker-google-v1` heartbeat and retirement of old workers before enabling `OFFICE_GOOGLE_ENABLED=true` on worker and web. Google admission checks the feature flag and fresh capability heartbeat; existing providers keep their previous operation.

### Activating GBP and Reporting

Apply `docs/office-specialists.sql` before deploying the specialist web routes or activating specialist work on the worker. The compatibility migration makes `OfficeWorkOrder.scanId` nullable and creates `OfficeActionExecution` with its two deduplication constraints. It does not rewrite existing work orders, scan evidence, model settings, or provider records. Neither an API read nor normal worker startup applies it automatically.

Use this rollout order:

1. Apply the migration to the database shared by web and worker. Verify the nullable column and action-ledger table/constraints.
2. Deploy the upgraded worker with `OFFICE_SPECIALISTS_ENABLED` absent or `false`. Preserve existing model, automation, Google, database, Redis, and vault settings. Verify the upgraded release and normal worker heartbeat.
3. Confirm that every older worker capable of consuming `stakeout-office-steps` has retired. The shared generic heartbeat alone does not establish that all queue consumers understand specialist inputs or nullable scan anchors.
4. Set `OFFICE_SPECIALISTS_ENABLED=true` on the upgraded worker and redeploy it. This exact value enables publication of the `worker-specialists-v1` capability heartbeat. The disabled first deployment does not advertise that capability.
5. Deploy/verify the upgraded web application against the same database and queue. Both specialist admission paths require a fresh generic `worker` heartbeat and a fresh `worker-specialists-v1` heartbeat, each less than 90 seconds old. Until both are present, new specialist assignments show a connecting/unavailable state while saved work remains readable.

The specialist flag controls capability advertisement on the worker; the web gate reads that capability rather than assuming that its own deployed code makes the worker ready. Connected Google/Postproxy reads occur on the web side using the existing server-side integrations. The worker receives sanitized snapshots and needs no new provider credential for these deterministic workflows.

Disabling the flag stops refreshing the specialist capability; an existing heartbeat remains fresh only while younger than 90 seconds. It does not erase or resend saved work or reconcile a Google action. Source-collection requests admitted before expiry can still finish creating their durable orders afterward. Before rolling back to an older worker, close new admission, let already-started collectors settle, and finish or cancel specialist work that the older code cannot interpret. Do not activate specialist admission while an old queue consumer remains running.

### Activating all seven specialists

Preserve the existing GBP/reporting, automation, model and provider settings. Apply `docs/office-telemetry.sql` after the automation and specialist schemas. It creates the two read models over existing records without rewriting historical facts or changing existing API contracts.

Deploy the compatible worker first with `OFFICE_ADVANCED_SPECIALISTS_ENABLED` absent or `false`. Verify the release and retire every older queue consumer. Then set `OFFICE_ADVANCED_SPECIALISTS_ENABLED=true` on the worker and redeploy. The four new admission paths require both `worker` and `worker-specialists-v2` heartbeats less than 90 seconds old. GBP and Reporting retain their independent `worker-specialists-v1` gate. The web application reads worker capability; a LIVE label alone never authorizes an assignment.

As with the earlier specialist flag, disabling the advanced flag stops capability advertisement. A heartbeat is stale at exactly 90 seconds; a fresh generic worker without the required specialist capability produces **Connecting specialist** on the next UI refresh. Compatible code continues claiming, dispatching and recovering already admitted jobs while the flag is false. No new Google credential or hosted model is required by the four deterministic workers; source reads use the existing authorized web integrations.

For rollback, stop capability advertisement on every compatible instance, verify the last heartbeat has expired, and allow already-started collection requests to settle. Keep the compatible consumer running until unsupported-version jobs finish or are explicitly cancelled through the fenced cancellation path. Verify no queued/running advanced work remains before installing an older consumer. The 120-second specialist route duration is an admission-request bound, not proof that a fixed wait drains the queue. Flag changes do not cancel orders or reverse uncertain model/provider effects. Older consumers cannot execute newer saved workflow versions and do not inherit fixes in a newer image. See the [complete rollback and recovery contract](office-workflow-contracts.md#6-worker-freshness-recovery-and-rollback).

Admissions permit two active assignments per account. Inputs/outputs are capped at 2 MB, scans at 225 pins, and step claims at three. Each step gets a fixed two-minute lease, without periodic renewal, and an increasing fencing token. Supported workflow versions are filtered before the 40-row recovery limit, preventing unsupported older rows from blocking supported work. If every compatible worker is down, queued/expired work remains saved until compatible recovery resumes. BullMQ has no independent business retry loop.

Independent report sources are collected during the authenticated POST before durable admission. The worker `SNAPSHOT` validates the frozen manifest; it does not repeat provider queries. Later query failures can become unavailable/partial sections and `hasGaps = true`, subject to the desk's minimum evidence: Data Scientist needs an observed metric, Conversion needs usable GA4 sessions. Invalid selections or authorization failures during source preflight can reject the request entirely. [Source contracts](office-workflow-contracts.md#2-collection-freezing-and-partial-failure) define the boundaries.

## Verification

```sh
node --import tsx --test tests/office*.test.ts tests/navigation.test.ts
npm run build
```

The specialist-specific tests include `tests/officeGbp.test.ts`, `tests/officeReporting.test.ts`, and `tests/officeSpecialistUi.test.ts`, alongside the runtime, presentation, and client-selection suites. They cover deterministic source semantics, missing values, comparison coverage, export escaping, exact source selection, and explicit approval interactions. Fixture tests are not evidence that a live Google connection has permission or that a provider write succeeded. Release verification should also confirm capability gating, GBP-only assignments with a null scan ID, account isolation, saved exports, and action-ledger deduplication without making an unapproved Google change.

The explicit release check at `scripts/verify-office.ts` requires an existing admin account in `OFFICE_VERIFY_ACCOUNT`, its completed scan in `OFFICE_VERIFY_SCAN`, and normal database configuration:

```sh
node --import tsx scripts/verify-office.ts --confirm-office-check
```

It creates one completed Office brief and one cancelled recovery-check assignment for that account. It checks duplicate admission, owner isolation, racing claims, fencing, successor dispatch, publication, receipt scope, expired-lease recovery, cancellation, unchanged phone balance and unchanged scan count. It never invokes phone capture or a model. Do not run it against another customer's account.

`scripts/verify-office-model.ts --isolated-branch` and `scripts/verify-office-automation.ts --isolated-branch` require an explicitly identified isolated database through `OFFICE_TEST_BRANCH_ID`, `OFFICE_TEST_BRANCH_HOST`, and its `DATABASE_URL`, plus the chosen admin/source variables above. Never run these isolated-data mutation scripts against production. The model test intercepts provider calls with synthetic responses while exercising the real vault, budget ledger, and runtime. The automation test simulates completion metadata on the isolated copy and checks event deduplication, immutable evidence, racing matchers, pause/resume, deferred capacity, and failed-source gaps. Neither launches phones or makes a paid provider request.

`scripts/verify-office-google.ts --isolated-branch` uses the same isolation guards and requires a completed or partial source scan. It exercises encrypted credentials, an express Flash assignment, a project Flash-Lite assignment, exact model/project freezing, replacement-key requirements, thought-token billing, cross-account isolation, and revoked-key preservation of the verified brief. Provider responses are intercepted synthetic fixtures. It creates no scans and consumes no phone sessions or paid model requests; a real project credential still needs a separate live connection check.

`scripts/verify-office-seven-specialists.ts --isolated-branch` creates its own synthetic accounts and two completed scan fixtures in an explicitly identified nonproduction database branch. It exercises all four new workflow versions, real durable dispatch, idempotency, claims, report tamper checks, publication, current/baseline receipt ownership, cancellation, telemetry views and unchanged phone balance. It makes no provider requests. The paired unit and browser suites cover source admission, unknown values, explicit OneBox parsing, native GA4 rates, exports, seven-role interaction and responsive layouts.

`scripts/verify-office-recovery.sql` is a read-only PostgreSQL selection regression using CTE fixtures that shadow the real table names. It demonstrates that 40 older unsupported rows no longer exclude the later supported expired step from a recovery batch. It asserts the pre-fix and corrected selections without reading or changing existing orders. It omits `FOR UPDATE ... SKIP LOCKED`, which cannot lock synthetic CTE rows, and therefore proves selection/batching rather than transaction-lock behavior.

## Boundaries of this release

All seven desks have active workflows when their worker capability and account access are available. GBP publication is limited to the separately reviewed saved draft's reply, standard Google post, or description change. Listing attributes, services, hours, watchdog accept/revert actions, scheduled client reporting, public sharing, email delivery, model-assisted automatic sweeps, and additional device surfaces are not added by this release. Existing provider connections remain intact. An MCP connection alone does not configure or fund hosted inference. Paid scans remain separate actions.

Shared client bindings are created from verified selected scans or authorized connected profile/location pairs. Historical multi-location client consolidation remains separate work; names alone are insufficient to infer it. GSC/GA4 properties are explicit per-assignment selections, not permanent client mappings, and no historical clients or provider properties are silently merged.

Snapshots preserve observations used in the brief. Capture timestamps not established by trusted capture metadata remain unknown. Capture-specific paths avoid following a rerun to a new artifact; this release does not claim storage-level object locking. Visibility accepts an incompatible owned baseline with its comparison withheld; AI Visibility and Map & OneBox reject incompatible baselines before admission and additionally require the same canonical client binding. The [workflow contracts](office-workflow-contracts.md) define exact matching, source timezones, approval revocation/concurrency, outcome-view scope and optional AI failure behavior.
