# Stakeout Office: first live release

Office is an authenticated product at `/office` inside the existing Stakeout Search account. It reuses account ownership, the shared client selector, scan evidence and session rules. This release implements the Visibility Analyst's **verified evidence brief**. Its calculations and prose are deterministic; it does not call an LLM.

## Available

- Choose an existing completed or partial scan, optionally with an earlier comparison scan.
- Save a bounded, account-scoped work order with frozen input hashes and capture-specific artifact paths.
- Execute SNAPSHOT → COMPUTE → PUBLISH on the independent `stakeout-office-steps` BullMQ queue. PostgreSQL owns state, checkpoints, dispatch intent, claims and recovery.
- View real progress, coverage, supported observations, recommendations, comparisons and saved evidence. Cancel outstanding work.
- Open original recording links only when the frozen capture-specific path and metadata match. Legacy or unavailable recordings have an explicit gap; current scan links are labelled as current.
- Reuse platform client/location/resource-binding IDs from the Search API. Source identity is a Google Place/entity ID or explicit campaign relationship, never a display-name authorization join. A sampling center is a search area, not a verified business address.
- Enable analysis for admins, explicit Office grants, and verified accounts with paid Test Lab enrollment. Entitlement and account status are checked again by the worker.

One phone session remains one phone session. This workflow reads existing records and uses **zero new phone sessions and zero model tokens**. It does not create public sharing links, send messages, edit listings, or launch scans.

## Deployment

Apply the additive migrations in this order before deploying the web and worker code:

1. `docs/platform-clients.sql`
2. `docs/office-runtime.sql`

The existing Railway worker starts the Office queue separately from its phone queues. No new provider credentials are required for this workflow. API reads and normal worker startup do not run schema migrations. A 15-second recovery tick drains durable dispatch intent and records a worker heartbeat; the UI shows unavailable state after a stale heartbeat.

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

## Boundaries of this release

GBP and Reporting Specialist desks are labelled upcoming. Hosted model narration, managed inference allowances, BYOK, automatic scan-completion assignments, connected GBP/GSC/GA4 snapshot reporting, external action approvals and additional device surfaces are subsequent workflows. Existing provider connections remain intact. Office does not imply those capabilities are live.

Shared client bindings are created from verified selected scans. Historical multi-location client consolidation and explicit provider-property mapping remain separate work; names alone are insufficient to infer them. No historical clients or provider properties are silently merged.

Snapshots preserve observations used in the brief. Capture timestamps not established by trusted capture metadata remain unknown. Capture-specific paths avoid following a rerun to a new artifact; this release does not claim storage-level object locking. An incompatible baseline is shown as non-comparable, without a verified gain/decline claim.
