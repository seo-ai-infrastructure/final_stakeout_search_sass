# Native conversation evidence v1.6

The conversation surface has a dedicated explicitly configured template:
`DUOPLUS_RPA_TEMPLATE_CONVERSATION`. No name fallback. It requires all four prompt variables, `pin_id`, `evidence_video_mode` and the exact v1.6 template version. The single-turn template selectors never automatically pick it.

The existing account credentials and the actual template identifier remain environment configuration, not source.

Raw evidence protocol: /sdcard/stakeout/<attempt>_conversation/current.txt points to an attempt-specific run directory. Check session.meta, per-turn checkpoints and immutable .ready markers. Candidate text is unverified; missing evidence is unknown, not a loss. No CTA click, phone call or lead is inferred.

This initial change defines the capture contract and template routing, not a completed live-phone or customer launch.
