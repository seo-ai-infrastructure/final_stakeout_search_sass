# Stakeout Office 3D

## Live in Production (7-Specialist Office)

The authenticated Office UI provides an original architectural room with seven selectable specialists: Visibility Analyst, GBP Specialist, Reporting Specialist, Data Scientist, Conversion Optimization Specialist, AI Visibility Strategist, and Map & OneBox Specialist. All seven use implemented workflows and a `LIVE` availability label. Each desk's readiness, running work, and attention state still come from its actual account-scoped records and worker capability.

The three-step strip stays above the workspace. On a wide screen the room and the docked assignment panel share approximately 65%/35% of the workspace; compact screens stack them. The source-selection and review wording follows the selected specialist. `StakeoutOffice.tsx` owns account-scoped inventory, client selection, assignments, and saved results. `OfficeSpecialistWorkspace.tsx` supplies specialist forms, reports, downloads, and the separate GBP approval controls. The scene selects a role; account authorization and worker execution remain server responsibilities.

All six non-Visibility specialists freeze selected source reads and compute deterministic saved reports without new phone sessions or model inference. Visibility retains its optional, initially unchecked **Add AI interpretation** control. A connected listing can anchor applicable work without a scan, so saved-order views support `scanId: null`. The exact registry and evidence boundaries are in [Seven-specialist architecture](office-seven-specialists-architecture.md). See [Stakeout Office](stakeout-office.md) for execution, approval, and deployment contracts.

## Ownership and asset provenance

`OfficeScene3D.tsx` owns one Three.js renderer, one canvas, one camera, and its complete scene lifecycle. `officeSceneGeometry.ts` creates warm plaster walls, floor-to-ceiling window mullions, a continuous stone floor, walnut desks, grounded contact shadows, restrained frosted dividers, interior plants, and seven neutral human figures from procedural primitives and local canvas textures. Six workstations form two staggered banks; the seventh colleague stands at a map briefing wall beside storage. Four figures are seated and three are standing. There is no raised display plinth or oversized exterior tree.

No downloaded character, office model, reference-image layer, or third-party office application is included. Abstract monitor surfaces and the wall's street-block illustration contain no customer information, status text, or fabricated numerical results. Operational text stays in the DOM.

Three.js and its `RoomEnvironment`, `RoundedBoxGeometry`, and `BufferGeometryUtils` helpers are pinned to `0.187.0` and distributed under the MIT license. The original notice is in `node_modules/three/LICENSE` and must be retained with redistribution. Instrument Serif (`@fontsource/instrument-serif` `5.3.0`) is self-hosted and uses SIL Open Font License 1.1. The existing self-hosted Inter and JetBrains Mono packages (`5.2.8`) also use OFL-1.1. Each font package includes its copyright and full `LICENSE`; retain those notices with redistributed font files. These licenses are dependency licenses, not a relicensing of the application.

`OfficeCharacterAdapter` is an unused extension point for an independently owned, preloaded, licensed character. It starts no download or animation. A future adapter must supply the appropriate neutral seated or standing pose for its station, facing local -Z, in meters with Y up, and transfer disposal ownership of its resources to the scene.

## Coordinates and camera states

The scene uses meters, Y up, and an X/Z floor. The 36 × 30 meter floor continues beyond the camera framing; the visible room has a 9.9 meter left wall and a window elevation at Z = -5.55. Station transforms are explicit in `OFFICE_DESKS`. Seven invisible station-sized meshes are the only raycast targets. Visible geometry, pick targets, selection outlines, camera centers, and projected labels share those transforms.

| State | Behavior |
| --- | --- |
| Overview | Orthographic camera targets `(-0.2, 1.45, -0.2)` with a fixed `(12.3, 9.5, 16)` offset and zoom 1.15. |
| Selected desk | Camera targets the desk center at Y = 0.95 and zoom 1.52; its floor outline shows selection. |
| Manual adjustment | Desktop dragging makes a bounded pan. Zoom buttons and optional Alt-scroll adjust zoom between 0.85 and 1.8. Ordinary scrolling remains page scrolling. |
| Reset | Clears desk selection and returns to the overview. |

The camera has no free orbit. Responsive framing widens the orthographic extent on narrow stages so the room remains recognizable. Theme changes modify local materials and lighting without changing client data or work state.

`OfficeDeskLabels.tsx` uses a local React `<Html>` adapter over the existing Three.js renderer. Every label is a native button, projected from its station anchor, with a desk number, role, `LIVE` label, and actual status. Measured cards stay within the stage and avoid each other; a leader line connects a displaced card to its station. Desktop placement also reserves projected person bounds when space permits, keeping all seven colleagues visible in the overview. At stage widths of 600 pixels or less, seven 56-pixel cards use two compact columns. Short visible names retain the full role in the accessible name and tooltip. The layout measures fractional CSS dimensions, so narrow or split layouts do not lose a card through integer rounding. Keyboard order follows the shared `OFFICE_ROSTER`.

## Data and interaction contract

`officePresentation.ts` derives presentation from the authorized, client-scoped recent assignment list. Each desk receives only its own workflow's orders; overview counts cover the loaded scoped team. Counts describe loaded unique records, not lifetime totals. An initial load or failed refresh hides current counts. A recorded running order is shown as working only while the worker reports available with a heartbeat fresher than 90 seconds. GBP and Reporting require the original specialist capability; the four additional specialists require the advanced capability. A `LIVE` badge describes an implemented role, while `Ready`, `Running`, `1 Needs Attention`, `Connecting`, and other states report current availability. The worker heartbeat does not claim that an individual job has its own heartbeat.

| Scene cue | Meaning |
| --- | --- |
| Desk status | Loading, ready, queued, working, needs attention, unavailable, or access required, derived from that desk's actual records, account access, and worker capability. |
| Desk beacon pulse | A recorded running assignment for that specialist with a fresh available worker, while motion is permitted and the scene is visible. |
| Red floor outline | The user selected a desk; a weaker outline indicates pointer hover. It is not a ranking or success metric. |
| Connecting specialist | The specialized worker capability is unavailable. Saved work remains readable, while new specialist assignments are disabled. |
| Specialist needs attention | A failed assignment or a completed report with source gaps requires inspection; the saved report can still be available. |
| Screens, room lighting, and figures | Scenery only. No invented live analytics or simulated employee activity. |

Selecting any desk opens details and changes the camera. It never starts an assignment. Separate DOM actions handle source loading, assignment submission, saved briefs, evidence, model settings, future-review controls, report downloads, and explicitly approved GBP changes. The scene itself has no fetch, socket, scan launch, model request, credential handling, or publication action. Browser storage contains only optional theme and view preferences.

### Source selection and saved reports

The client selector is a view filter. A listing choice is keyed by its exact connected profile/location pair; canonical client IDs preserve distinct businesses with the same displayed name. Legacy scan-name URL filters remain presentation conveniences and do not authorize a listing or property. All submissions carry exact source IDs and are checked again on the server.

The GBP form requires an eligible connected listing. Reporting and Data Scientist use a saved scan or connected listing plus an inclusive date range and selected performance sources. Conversion Optimization also requires a usable GA4 property. Search Console and GA4 choices come from the account's actual Google inventory. Adding them requires an initially unchecked confirmation that the chosen properties and whole-property or page scope belong to the selected client. Editing the anchor, dates, property, or page clears that confirmation. No property is selected by a business-name substring.

AI Visibility requires a completed eligible Google Search or AI Mode scan with saved AI capture evidence. Map & OneBox accepts eligible completed Google Maps or Google Search scans. An optional earlier scan must be compatible with the current business identity, search, surface, network, device, and grid. These roles inspect saved receipts; selecting them does not launch a new scan. Unknown AI observations or unknown result formats remain unknown.

The saved report view shows the frozen period, source-backed metrics, findings, supporting tables, source citations, collection times, scopes, and coverage limitations. Missing values display as unavailable. A missing source, a source's zero observations, and incomplete daily coverage are distinct states. Download controls retrieve the account-owned saved report as HTML or Markdown; they do not email a client or create a public share link. Existing provider/scan links can show current data that has changed since the saved snapshot.

GBP drafts remain editable until a publication action is claimed. Each draft shows its exact profile, listing, and review destination when applicable. The approval checkbox starts unchecked and editing clears it. The user reviews the text, checks approval, and then presses the explicit publish/update button. No selection, camera action, report assignment, or report download grants publication approval.

The durable action ledger permits one provider submission per saved draft. `UNKNOWN` outcomes require manual inspection of the Google destination; pending `RUNNING` actions also block another submission. Refreshing the status does not retry publication. `SUCCEEDED` records provider-confirmed submission, while Google remains the authority on moderation and current publication. Failed claims remain recorded, and a new assignment is required for a later action after the outcome has been reviewed. The text shown in a completed draft is the prepared draft, not a claim that the current provider text exactly matches it after edits or later changes.

## Fallback and accessibility

`OfficeExperience.tsx` owns all text, status announcements, client selection, theme/view controls, camera controls, and desk actions in the DOM. The canvas is hidden from assistive technology. Both projected labels and the team roster provide keyboard access to all seven desks. Selection moves focus to the selected heading, and closing details restores focus. The details panel is nonmodal; Escape closes it.

List view uses the same presentation and action callbacks and unmounts the renderer. Initialization failures, shader errors, and WebGL context loss switch to the DOM team list with a retry control. Only one renderer owns the focal scene; there is no duplicate image or second canvas behind it. Portrait layouts retain the client selector, team controls, and saved-work actions. Native page pinch zoom and vertical scrolling remain available over the canvas.

## Rendering and resource budget

- Three.js is loaded dynamically on the client. One Office scene may be mounted at a time.
- The renderer requests low-power graphics, caps device pixel ratio at 1.5, and does not preserve its drawing buffer.
- A single 2048 × 2048 directional shadow map is updated on initialization/theme change rather than continuously. Glass uses low-opacity materials without a transmission render pass.
- Static geometry is merged by material, shadow behavior, and render order. Picking meshes, selection outlines, and future supplied characters retain independent identity. Geometry buffers are not rebuilt per frame.
- The scene normally renders on demand. Camera transitions use the `requestAnimationFrame` clock with a bounded delta; any active specialist beacon requests another frame after 50 ms. These are scheduling limits, not a measured device frame-rate guarantee.
- Reduced motion applies camera states immediately and disables the beacon pulse. Hidden documents and offscreen scenes stop pending frames and timers and resume on visibility changes.
- Unmount cancels clocks, removes listeners, disconnects observers, disposes geometry/materials/textures, environment and shadow targets, and releases the renderer/context. List/3D switching must not accumulate GPU contexts.

The canvas exposes first-frame draw-call and triangle counts through `data-office-draw-calls` and `data-office-triangles` for rendered QA. GPU memory and mobile thermal behavior have not been benchmarked; the caps above are implementation controls rather than performance certification.

## Verification status

The seven-role projected-label suite passes nine focused tests covering role inventory, actual counts, stale/loading capability states, projection during camera changes, all seven focused selections, desktop and portrait packing, person occlusion in the desktop overview, clipped depth, and leader edges. Narrow-stage cases include 288 pixels and fractional widths. A separate scene construction check counted seven people, seven pick targets and seven camera centers; exercised every role's state/selection and both themes; and verified disposal of all 120 tracked live geometry, material, and texture resources. Static scene batching produced 59 mesh objects and 243,978 triangles before renderer-specific shadow passes. These are construction measurements, not device performance benchmarks.

The reviewed release passed **1,160 unit tests**, the web and worker TypeScript checks, and **77 rendered-browser checks with zero runtime errors**. The browser run used an isolated synthetic component harness; its results cover fixture-driven UI behavior and do not represent a signed-in production customer session. Isolated database acceptance also passed for all four additional workflows. Selection, theme, camera and view controls retain their presentation-only behavior; source selection, assignment/report flows and evidence remain separate DOM actions.

Verification was recorded **December 7, 2026 (America/New_York)** for [PR #25](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/pull/25), merged as `8b0ab0cc8e3f6b4ea630353f4f15515a270ccc7c`, with reviewed application tree `cb0a83a263c7f781bf23cd1b680110a4ce9a5ea2`, [review CI run 47987349583](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/actions/runs/47987349583) and successful [merged-commit CI run 47988350826](https://github.com/seo-ai-infrastructure/final_stakeout_search_sass/actions/runs/47988350826).

Production Vercel deployment `dpl_49kEbt1uqvpq8myM9MojHW4x9FWK` is `READY` at that exact merged commit and serves both production domains. Read-only unauthenticated smoke checks returned `/` 200, `/office` 307 to `/login`, and `/api/office` 401 JSON as expected. The older incompatible worker was removed before `OFFICE_ADVANCED_SPECIALISTS_ENABLED=true` was applied.

At **11:51 p.m. EST on December 7, 2026**, the verified active Railway worker was `6c6ed6f4-8aba-4031-bece-8fc4eaaebe2d`, which reached `SUCCESS` at 23:51:43.615 EST at the exact merged commit. The 23:51:50 EST health check observed `worker-specialists-v2` approximately eight seconds old, with generic worker, original specialist, automation, AI, Google and Claude Workspace heartbeats approximately one second old. All seven implemented workflows are live; each desk still derives current status from scoped work and fresh capability. See [Release verification](office-seven-specialists-architecture.md#release-verification) for the complete evidence and its scope.

## Specialist release configuration

Apply `docs/office-specialists.sql` to the shared database before activating the new worker workflows or deploying specialist routes that use the action ledger. First deploy the upgraded worker with `OFFICE_SPECIALISTS_ENABLED` absent or `false`; verify its release and retire all older consumers of the Office queue. Only then set `OFFICE_SPECIALISTS_ENABLED=true` on the upgraded worker. It advertises `worker-specialists-v1` only while that flag is enabled.

The four additional workflows use a separate `OFFICE_ADVANCED_SPECIALISTS_ENABLED` gate and `worker-specialists-v2` heartbeat. Deploy a compatible worker with this gate closed, retire older queue consumers, verify the reviewed worker release, and then enable the gate. The web application requires both a fresh generic worker heartbeat and the corresponding specialized capability before admitting an assignment. With unavailable capability, desks show a connecting state and saved work remains accessible. Deploying the room does not open worker admission by itself.

`docs/office-telemetry.sql` adds read-only views over existing durable scan events, frozen assignments, saved reports, and GBP action records. It does not add a second write stream or claim measured business outcomes. Both views were applied and independently verified in production on December 7, 2026 (America/New_York), along with the reviewed web/worker release identities, fresh capability heartbeats and read-only HTTP smoke checks. For another environment, apply the prerequisite migrations first and use the full rollout/rollback procedure in [Stakeout Office](stakeout-office.md).

The existing `/office` authentication and `/office-demo` invitation boundary remain unchanged. Subsequent releases use the existing application repository and Vercel project and must identify the reviewed commit before they are recorded as production-ready.
