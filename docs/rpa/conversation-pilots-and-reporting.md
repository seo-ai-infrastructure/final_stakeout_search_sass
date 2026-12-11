# Conversation pilots and reporting

## Launch

Active Intelligence Lab members choose **AI Conversation Loop** in **New map scan**
or open the same map from the Lab at `/new-scan?surface=mobile_conversation`.
Members choose 1, 9, or 16 points and enter four prompts. Each point costs the
workspace's standard mobile rate. The launcher displays the total before
submission and admits one active Conversation Loop scan per workspace. Members
track progress and open their private report from the same page.

Administrators launch free pilots from `/demo/ai-conversation` or the setup panel in
`/admin/ai-conversations`. Supported execution sizes are 1, 9, and 16 locations;
24, 36, and 48 remain planning previews.

The nine-point option uses the existing one-mile 3 × 3 grid. The sixteen-point
option executes the chosen Market Balance, Distance Spokes, Hex Spread, or
Multiple Centers layout. Preview and server-side launch share the same pure
placement code. The selected center, layout, radius, business, and exact four
prompts are included in the launch identity. Each point creates one phone session
with four planned turns; sixteen points create sixteen jobs and at most 64 turn
candidates.

The worker must advertise the requested count in a fresh readiness heartbeat.
This keeps the sixteen-point control disabled during a rolling deployment until
the compatible worker is ready. The admin pilot requires a receipt-backed single-point run before a multi-point
pilot. Member scans use the worker’s paid-launch capability and the debit
recorded for their workspace.

Before a manual phone repair, disable the affected phone in `/admin/devices` so
new jobs cannot lease it. Disabling does not interrupt an existing lease. Enable
it after the repair. A point's report identifies the assigned device, including
setup failures recorded after its lease claim.

## Capture compatibility

The deployed v1.8 video-first contract remains unchanged by the sixteen-point
launch: worker-owned segmented video, exact prompt receipts, candidate text, and
bounded UI XML captures. Screenshots are available for older runs that captured
them; new v1.8 runs do not require screenshots. Existing v1.7 evidence stays
readable. Completion still requires the full capture contract; partial evidence
does not make a failed capture successful.

## Report definitions

- **Submitted / candidates:** counts across all requested points and four turns,
  including points with missing evidence in the planned denominator.
- **Literal name presence:** normalized whole-phrase matches in checksum-verified
  candidate files. The text itself remains an unverified clipboard candidate.
  A match is not a recommendation, sentiment score, rank, or conversion.
- **Opening presence:** the same literal match within the first 240 Unicode
  characters. This is a character window, not an inferred sentence boundary.
- **Name continuity:** of locations with all four readable candidates and the
  tracked name in T1, the share with the name in every turn. Incomplete chains are
  excluded and the eligible denominator is displayed.
- **Follow-up discovery:** among complete readable chains without the name in T1,
  the share containing it in at least one later turn.
- **Literal links:** HTTP(S) addresses present in candidate text, deduplicated
  after query strings and fragments are removed. They are not asserted citations
  or verified source relationships.

Unknown and unavailable observations remain distinct from observed absence.
Rate charts use readable-candidate denominators and show unavailable turns as
gaps. Reports retain the last successful observation response if a refresh fails
and display its timestamp and stale state.

Evidence access is scoped to the authenticated owner, scan, selected point,
attempt, and exact receipt key. Multi-point requests must specify the point.
Candidate previews verify both byte length and SHA-256. Switching points remounts
media and invalidates pending candidate reads so another point's recording or
text cannot appear under the selected point.

Matched retests require the same business, exact coordinate set, identical four
prompts on every point, and distinct terminal runs. No semantic improvement or
conversion result is inferred from an evidence-only comparison.
