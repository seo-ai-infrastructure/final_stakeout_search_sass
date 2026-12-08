# Stakeout Office 3D

The authenticated Office UI provides an original, selectable three-desk room above the saved-work interface. All three desks are active: Visibility Analyst, GBP Specialist, and Reporting Specialist. `StakeoutOffice.tsx` owns account-scoped source inventory, client selection, assignments, and saved results. `OfficeSpecialistWorkspace.tsx` supplies the GBP/reporting source forms, report view, downloads, and separate GBP approval controls. The room is presentation; account authorization and worker execution remain server responsibilities.

The specialist workflows are `gbp_specialist.v1` and `reporting_specialist.v1`. They freeze selected source reads and compute deterministic saved reports without new phone sessions or model inference. A connected listing can anchor work without a scan, so UI routes and saved-order views must handle `scanId: null`. See [Stakeout Office](stakeout-office.md) for the source, execution, approval, and deployment contracts.

## Ownership and asset provenance

`OfficeScene3D.tsx` owns one Three.js renderer, one canvas, one camera, and its complete scene lifecycle. `officeSceneGeometry.ts` creates the room, furniture, plants, neutral seated figures, glass partitions, and abstract monitor surfaces from procedural primitives and local canvas textures. No downloaded character, office model, reference-image layer, or third-party office application is included. Monitor decoration contains no customer information or fabricated numerical results.

Three.js and its `RoomEnvironment`, `RoundedBoxGeometry`, and `BufferGeometryUtils` helpers are pinned to `0.187.0` and distributed under the MIT license. The original notice is in `node_modules/three/LICENSE` and must be retained with redistribution. Instrument Serif (`@fontsource/instrument-serif` `5.3.0`) is self-hosted and uses SIL Open Font License 1.1. The existing self-hosted Inter and JetBrains Mono packages (`5.2.8`) also use OFL-1.1. Each font package includes its copyright and full `LICENSE`; retain those notices with redistributed font files. These licenses are dependency licenses, not a relicensing of the application.

`OfficeCharacterAdapter` is an unused extension point for an independently owned, preloaded, licensed character. It starts no download or animation. A future adapter must supply a neutral seated pose facing local -Z, in meters with Y up, and transfer disposal ownership of its resources to the scene.

## Coordinates and camera states

The scene uses meters, Y up, and an X/Z floor. The floor is approximately 14 × 11.4 meters; desk transforms and picking centers are explicit in `OFFICE_DESKS`. Three invisible desk-sized meshes are the only raycast targets. Visible geometry and hit targets use the same world transforms.

| State | Behavior |
| --- | --- |
| Overview | Orthographic camera targets `(0.15, 1.0, -0.6)` with a fixed `(12.6, 11.2, 15.5)` offset and zoom 1. |
| Selected desk | Camera targets the desk center at Y = 0.95 and zoom 1.52; its floor outline shows selection. |
| Manual adjustment | Desktop dragging makes a bounded pan. Zoom buttons and optional Alt-scroll adjust zoom between 0.85 and 1.8. Ordinary scrolling remains page scrolling. |
| Reset | Clears desk selection and returns to the overview. |

The camera has no free orbit. Responsive framing widens the orthographic extent on narrow stages so the room remains recognizable. Theme changes modify local materials and lighting without changing client data or work state.

## Data and interaction contract

`officePresentation.ts` derives presentation from the authorized, client-scoped recent assignment list. Each desk receives only its own workflow's orders; overview counts cover the loaded scoped team. Counts describe loaded unique records, not lifetime totals. An initial load or failed refresh hides current counts. A recorded running order is shown as working only while the worker reports available with a heartbeat fresher than 90 seconds. GBP and Reporting additionally require their specialist capability. The worker heartbeat does not claim that an individual job has its own heartbeat.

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

The GBP form requires an eligible connected listing. The Reporting form requires one saved scan or connected listing plus an inclusive date range. Optional Search Console and GA4 properties come from the account's actual Google inventory. Adding them requires an initially unchecked confirmation that the chosen properties and whole-property or page scope belong to the selected client. Editing the anchor, dates, property, or page clears that confirmation. No property is selected by a business-name substring.

The saved report view shows the frozen period, source-backed metrics, findings, supporting tables, source citations, collection times, scopes, and coverage limitations. Missing values display as unavailable. A missing source, a source's zero observations, and incomplete daily coverage are distinct states. Download controls retrieve the account-owned saved report as HTML or Markdown; they do not email a client or create a public share link. Existing provider/scan links can show current data that has changed since the saved snapshot.

GBP drafts remain editable until a publication action is claimed. Each draft shows its exact profile, listing, and review destination when applicable. The approval checkbox starts unchecked and editing clears it. The user reviews the text, checks approval, and then presses the explicit publish/update button. No selection, camera action, report assignment, or report download grants publication approval.

The durable action ledger permits one provider submission per saved draft. `UNKNOWN` outcomes require manual inspection of the Google destination; pending `RUNNING` actions also block another submission. Refreshing the status does not retry publication. `SUCCEEDED` records provider-confirmed submission, while Google remains the authority on moderation and current publication. Failed claims remain recorded, and a new assignment is required for a later action after the outcome has been reviewed. The text shown in a completed draft is the prepared draft, not a claim that the current provider text exactly matches it after edits or later changes.

## Fallback and accessibility

`OfficeExperience.tsx` owns all text, status announcements, client selection, theme/view controls, camera controls, and desk actions in the DOM. The canvas is hidden from assistive technology. The team dock provides keyboard access to all three desks, moves focus to the selected heading, and restores focus when details close. The details panel is nonmodal; Escape closes it.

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

The original three-desk visual release passed 23 focused Office tests, 33 rendered Chromium checks using isolated synthetic fixtures, the web TypeScript check, Prisma client generation, the production web build, and `git diff --check`. Those rendered checks covered desktop, 390px and 320px portrait widths, day/night, the 3D hit target, drag-vs-click, zoom/reset, keyboard focus and restoration, List/3D switching, model-settings and evidence drawers, reduced motion, context loss/retry, a device with WebGL disabled, and explicit assignment/cancellation. Selecting desks, changing themes, and using camera/view controls produced no work-order POST. The sample first frame used 65 draw calls and 293,296 triangles at DPR 1; this is not a cross-device performance guarantee or a substitute for checking the specialist release.

The specialist release adds tests in `tests/officeSpecialistUi.test.ts`, `tests/officeGbp.test.ts`, and `tests/officeReporting.test.ts`, with updated selection/presentation tests. The important UI contracts are exact listing/client separation, role-specific order counts, capability/freshness gating, GBP-only null-scan navigation, explicit property-scope confirmation, source gaps, escaped exports, and an initially unchecked, single-submission approval path. Run the Office suite and web build for the reviewed release; fixture checks do not establish live provider access or successful publication. UI validation must not create real phone scans, model requests, or customer/Google publications as a side effect.

## Specialist release configuration

Apply `docs/office-specialists.sql` to the shared database before activating the new worker workflows or deploying specialist routes that use the action ledger. First deploy the upgraded worker with `OFFICE_SPECIALISTS_ENABLED` absent or `false`; verify its release and retire all older consumers of the Office queue. Only then set `OFFICE_SPECIALISTS_ENABLED=true` on the upgraded worker. It advertises `worker-specialists-v1` only while that flag is enabled.

The web application requires both a fresh generic worker heartbeat and the specialized capability heartbeat before admitting GBP or Reporting assignments. Deploying the new room alone does not make those workflows available. With unavailable capability, desks show a connecting state and saved work remains accessible. Use the full rollout and rollback procedure in [Stakeout Office](stakeout-office.md#activating-gbp-and-reporting).

The existing `/office` authentication and `/office-demo` invitation boundary remain unchanged. Release through the existing application repository and Vercel project. Verify that the deployment is ready and identifies the reviewed commit before reporting the production release as complete.
