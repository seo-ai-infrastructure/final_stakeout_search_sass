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

An account owner can save an OpenAI or Claude API key through Model settings. Keys use a dedicated AES-256-GCM vault with account/provider/version authenticated context; browser responses contain masked metadata only. A saved key is configuration, not proof that provider access or credit is valid. Owners can revoke credentials even after Office access ends. Managed funding is available only when its explicitly named provider key is configured. BYOK never silently switches to platform funding.

Initial limits are $0.10 in estimated provider usage per assignment, $3 per account per UTC day, 1,600 output tokens per request, and three physical provider requests total. A repair shares those same ceilings. Cost units are millionths of a US dollar (1,000,000 micros per dollar). Prices are frozen with the provider profile; displayed estimates are not provider invoices. The daily limit can be reduced through configuration.

Admission reserves allowance atomically before a request. Provider hosts are fixed, request sizes/timeouts are bounded, and no hidden SDK retry loop exists. Unknown accepted outcomes retain reservations across days and are not automatically resent. Aggregate usage includes retries and late responses after cancellation. Provider, credential, budget, or output failures preserve the verified brief with an explicit AI gap.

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

The existing Railway worker starts the Office queue separately from its phone queues, within the same service. API reads and normal worker startup do not run schema migrations. A 15-second recovery tick admits saved events, drains durable dispatch intent, and records a heartbeat; the UI shows unavailable state after ninety seconds without a fresh heartbeat.

Use the same dedicated random 32-byte base64 `OFFICE_VAULT_KEY` on web and worker. It is server-only and must never be committed or silently rotated. Optional managed keys are `OFFICE_OPENAI_API_KEY` and `OFFICE_ANTHROPIC_API_KEY`. `OFFICE_MODEL_DAILY_LIMIT_MICROS` can lower the built-in daily ceiling.

Deploy the upgraded worker with `OFFICE_MODEL_ENABLED` and `OFFICE_AUTOMATION_ENABLED` disabled first. Confirm its `worker-ai-v1` capability heartbeat and retirement of the old worker. Enable both flags on the worker and redeploy; confirm its `worker-automation-v1` heartbeat, which appears only while automation is enabled. Then enable the corresponding web flags and redeploy. API admission also checks the corresponding capability heartbeat. Do not admit four-step work while an older three-step-only worker can consume the queue.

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

## Boundaries of this release

GBP and Reporting Specialist desks are labelled upcoming. Connected GBP/GSC/GA4 snapshot reporting, approved client dossiers, external action approvals, model-assisted automatic sweeps, and additional device surfaces remain subsequent workflows. Existing provider connections remain intact. An MCP connection alone does not configure or fund hosted inference. Public sharing, email delivery, listing changes, and paid scans remain separate actions.

Shared client bindings are created from verified selected scans. Historical multi-location client consolidation and explicit provider-property mapping remain separate work; names alone are insufficient to infer them. No historical clients or provider properties are silently merged.

Snapshots preserve observations used in the brief. Capture timestamps not established by trusted capture metadata remain unknown. Capture-specific paths avoid following a rerun to a new artifact; this release does not claim storage-level object locking. An incompatible baseline is shown as non-comparable, without a verified gain/decline claim.
