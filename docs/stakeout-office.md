# Stakeout Office: verified briefs, optional AI, and future scan assignments

Office is an authenticated product at `/office` inside the existing Stakeout Search account. It reuses account ownership, the shared client selector, scan evidence and session rules. The Visibility Analyst produces a deterministic **verified evidence brief**, with explicitly optional model interpretation and opt-in automatic reviews of future scans.

## Available

- Choose an existing completed or partial scan, optionally with an earlier comparison scan.
- Save a bounded, account-scoped work order with frozen input hashes and capture-specific artifact paths.
- Execute SNAPSHOT → COMPUTE → PUBLISH on the independent `stakeout-office-steps` BullMQ queue. PostgreSQL owns state, checkpoints, dispatch intent, claims and recovery.
- View real progress, coverage, supported observations, recommendations, comparisons and saved evidence. Cancel outstanding work.
- Open original recording links only when the frozen capture-specific path and metadata match. Legacy or unavailable recordings have an explicit gap; current scan links are labelled as current.
- Reuse platform client/location/resource-binding IDs from the Search API. Source identity is a Google Place/entity ID or explicit campaign relationship, never a display-name authorization join. A sampling center is a search area, not a verified business address.
- Enable analysis for admins, explicit Office grants, and verified accounts with paid Test Lab enrollment. Entitlement and account status are checked again by the worker.

One phone session remains one phone session. Verified briefs and automatic reviews read existing records and use **zero new phone sessions and zero model tokens**. Optional model interpretation records provider usage separately. These workflows do not create public sharing links, send messages, edit listings, or launch scans.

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

The current release keeps Neon/BullMQ as the authoritative workflow runtime and uses standard synchronous model calls. Google ADK graphs, managed agents, and deferred/batch execution are optional later integrations, not prerequisites for adding the Google connection.

A scheduled Reporting Specialist can freeze its client, reporting window, source snapshots, and model profile; compute verified metrics; reserve its budget; submit an eligible deferred interpretation; checkpoint the external interaction ID; release the worker lease while waiting; retrieve and validate the result; then publish the brief and stage any delivery action. Recovery must retrieve a known submission instead of creating another paid request. Submission ambiguity keeps an unresolved reservation, cancellation reconciles any started usage, and no deferred job silently falls back to higher-priced standard service.

Google documents a 50% token discount for eligible deferred Gemini calls on the global Interactions API, a target of 95% of turns finishing within 24 hours, and seven-day state retention. These properties affect scheduling and evidence retention; they are not an immediate-response guarantee or a discount on all Office infrastructure. The async adapter needs its own capability, authentication, cancellation, and usage tests before activation. See [Deferred tier](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier) and [ADK autonomous scheduling](https://docs.cloud.google.com/gemini-enterprise-agent-platform/scale/efficiency/autonomous-scheduling).

## Automatic future reviews

An owner explicitly enables **Automatically review future scans in this campaign** for a selected existing scan. Rules use exact account/campaign IDs and shared client/location bindings. Automatic reviews always use the verified three-step workflow: no new phone scans or model calls.

Scan finalization saves an immutable source snapshot, monotonic result revision, and matching dispatch intents in the same transaction as terminal metrics. Completion time identifies a result generation; it is never substituted for device capture time. Duplicate finalization deduplicates, reruns get new revisions, and the matcher creates at most one work order per rule/event pair. Later edits to the source cannot rewrite the frozen input.

Rules are initially off and future-only. Pausing prevents queued work from advancing; resuming creates a new rule version and does not backfill old completions. The worker rechecks entitlement and rule validity. Two active assignments and twenty automatic briefs per account per UTC day bound admission; excess eligible events wait instead of being dropped. Failed or unsupported evidence remains an explicit gap.

## Deployment

Apply the additive migrations in this order before deploying the web and worker code:

1. `docs/platform-clients.sql`
2. `docs/office-runtime.sql`
3. `docs/office-model.sql`
4. `docs/office-runtime-ai-upgrade.sql`
5. `docs/office-automation.sql`
6. `docs/office-google.sql`

The existing Railway worker starts the Office queue separately from its phone queues, within the same service. API reads and normal worker startup do not run schema migrations. A 15-second recovery tick admits saved events, drains durable dispatch intent, and records a heartbeat; the UI shows unavailable state after ninety seconds without a fresh heartbeat.

Use the same dedicated random 32-byte base64 `OFFICE_VAULT_KEY` on web and worker. It is server-only and must never be committed or silently rotated. Optional managed keys are `OFFICE_OPENAI_API_KEY`, `OFFICE_ANTHROPIC_API_KEY`, and `OFFICE_GOOGLE_API_KEY`. Managed Google scope uses `OFFICE_GOOGLE_MODE` (`express` by default, or `project`) and, for project mode, `OFFICE_GOOGLE_PROJECT`. Google location is fixed to `global`. `OFFICE_MODEL_DAILY_LIMIT_MICROS` can lower the built-in daily ceiling.

Deploy the upgraded worker with `OFFICE_MODEL_ENABLED` and `OFFICE_AUTOMATION_ENABLED` disabled first. Confirm its `worker-ai-v1` capability heartbeat and retirement of the old worker. Enable both flags on the worker and redeploy; confirm its `worker-automation-v1` heartbeat, which appears only while automation is enabled. Then enable the corresponding web flags and redeploy. API admission also checks the corresponding capability heartbeat. Do not admit four-step work while an older three-step-only worker can consume the queue.

For the additive Google upgrade, preserve existing model/automation flags and vault keys. Apply `office-google.sql`, then deploy both applications with `OFFICE_GOOGLE_ENABLED` absent or false. Confirm the upgraded worker's `worker-google-v1` heartbeat and retirement of old workers before enabling `OFFICE_GOOGLE_ENABLED=true` on worker and web. Google admission checks the feature flag and fresh capability heartbeat; existing providers keep their previous operation.

Admissions permit two active assignments per account. Inputs/outputs are capped at 2 MB, scans at 225 pins, and step attempts at three. Each step gets a two-minute lease and an increasing fencing token. BullMQ has no independent business retry loop.

## Verification

```sh
node --import tsx --test tests/office*.test.ts tests/navigation.test.ts
npm run build
```

The explicit release check at `scripts/verify-office.ts` requires an existing admin account in `OFFICE_VERIFY_ACCOUNT`, its completed scan in `OFFICE_VERIFY_SCAN`, and normal database configuration:

```sh
node --import tsx scripts/verify-office.ts --confirm-office-check
```

It creates one completed Office brief and one cancelled recovery-check assignment for that account. It checks duplicate admission, owner isolation, racing claims, fencing, successor dispatch, publication, receipt scope, expired-lease recovery, cancellation, unchanged phone balance and unchanged scan count. It never invokes phone capture or a model. Do not run it against another customer's account.

`scripts/verify-office-model.ts --isolated-branch` and `scripts/verify-office-automation.ts --isolated-branch` require an explicitly identified isolated database through `OFFICE_TEST_BRANCH_ID`, `OFFICE_TEST_BRANCH_HOST`, and its `DATABASE_URL`, plus the chosen admin/source variables above. Never run these isolated-data mutation scripts against production. The model test intercepts provider calls with synthetic responses while exercising the real vault, budget ledger, and runtime. The automation test simulates completion metadata on the isolated copy and checks event deduplication, immutable evidence, racing matchers, pause/resume, deferred capacity, and failed-source gaps. Neither launches phones or makes a paid provider request.

`scripts/verify-office-google.ts --isolated-branch` uses the same isolation guards and requires a completed or partial source scan. It exercises encrypted credentials, an express Flash assignment, a project Flash-Lite assignment, exact model/project freezing, replacement-key requirements, thought-token billing, cross-account isolation, and revoked-key preservation of the verified brief. Provider responses are intercepted synthetic fixtures. It creates no scans and consumes no phone sessions or paid model requests; a real project credential still needs a separate live connection check.

## Boundaries of this release

GBP and Reporting Specialist desks are labelled upcoming. Connected GBP/GSC/GA4 snapshot reporting, approved client dossiers, external action approvals, model-assisted automatic sweeps, and additional device surfaces remain subsequent workflows. Existing provider connections remain intact. An MCP connection alone does not configure or fund hosted inference. Public sharing, email delivery, listing changes, and paid scans remain separate actions.

Shared client bindings are created from verified selected scans. Historical multi-location client consolidation and explicit provider-property mapping remain separate work; names alone are insufficient to infer them. No historical clients or provider properties are silently merged.

Snapshots preserve observations used in the brief. Capture timestamps not established by trusted capture metadata remain unknown. Capture-specific paths avoid following a rerun to a new artifact; this release does not claim storage-level object locking. An incompatible baseline is shown as non-comparable, without a verified gain/decline claim.
