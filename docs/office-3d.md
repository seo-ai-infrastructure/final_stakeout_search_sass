# Stakeout Office 3D

The authenticated Office UI adds an original, selectable three-desk room above the existing saved-scan workflow. `StakeoutOffice.tsx` continues to own account-scoped data and work actions. This change does not introduce employee chat, additional active specialists, new worker behavior, or a different authorization path.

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

`officePresentation.ts` derives presentation from the authorized, client-scoped recent assignment list. Counts describe loaded unique records, not lifetime totals. An initial load or failed refresh hides current counts. A recorded running order is shown as working only while the worker reports available with a heartbeat fresher than 90 seconds. The worker heartbeat does not claim that an individual job has its own heartbeat.

| Scene cue | Meaning |
| --- | --- |
| Visibility desk status | Loading, ready, queued, working, needs attention, unavailable, or access required, as derived from existing records and worker health. |
| Visibility beacon pulse | A recorded running assignment with a fresh available worker, while motion is permitted and the scene is visible. |
| Red floor outline | The user selected a desk; a weaker outline indicates pointer hover. It is not a ranking or success metric. |
| GBP and Reporting desks | Coming soon. Their figures and furniture do not imply an active worker. |
| Screens, room lighting, and figures | Scenery only. No invented live analytics or simulated employee activity. |

Selecting any desk opens details and changes the camera. It never starts an assignment. Existing DOM actions still handle assignments, saved briefs, evidence, model settings, and future-review controls. The scene has no fetch, socket, scan launch, model request, credential handling, or external message action. Browser storage contains only optional theme and view preferences.

## Fallback and accessibility

`OfficeExperience.tsx` owns all text, status announcements, client selection, theme/view controls, camera controls, and desk actions in the DOM. The canvas is hidden from assistive technology. The team dock provides keyboard access to all three desks, moves focus to the selected heading, and restores focus when details close. The details panel is nonmodal; Escape closes it.

List view uses the same presentation and action callbacks and unmounts the renderer. Initialization failures, shader errors, and WebGL context loss switch to the DOM team list with a retry control. Only one renderer owns the focal scene; there is no duplicate image or second canvas behind it. Portrait layouts retain the client selector, team controls, and saved-work actions. Native page pinch zoom and vertical scrolling remain available over the canvas.

## Rendering and resource budget

- Three.js is loaded dynamically on the client. One Office scene may be mounted at a time.
- The renderer requests low-power graphics, caps device pixel ratio at 1.5, and does not preserve its drawing buffer.
- A single 2048 × 2048 directional shadow map is updated on initialization/theme change rather than continuously. Glass uses low-opacity materials without a transmission render pass.
- Static geometry is merged by material, shadow behavior, and render order. Picking meshes, selection outlines, and future supplied characters retain independent identity. Geometry buffers are not rebuilt per frame.
- The scene normally renders on demand. Camera transitions use the `requestAnimationFrame` clock with a bounded delta; an active visibility beacon requests another frame after 50 ms. These are scheduling limits, not a measured device frame-rate guarantee.
- Reduced motion applies camera states immediately and disables the beacon pulse. Hidden documents and offscreen scenes stop pending frames and timers and resume on visibility changes.
- Unmount cancels clocks, removes listeners, disconnects observers, disposes geometry/materials/textures, environment and shadow targets, and releases the renderer/context. List/3D switching must not accumulate GPU contexts.

The canvas exposes first-frame draw-call and triangle counts through `data-office-draw-calls` and `data-office-triangles` for rendered QA. GPU memory and mobile thermal behavior have not been benchmarked; the caps above are implementation controls rather than performance certification.

## Verification status

The implementation has passed 23 focused Office tests, 33 rendered Chromium checks using isolated synthetic fixtures, the web TypeScript check, Prisma client generation, the production web build, and `git diff --check`. Unit and interaction tests cover presentation truthfulness, worker freshness, scoped selection/navigation, and existing Office access behavior. Rendered checks cover desktop, 390px and 320px portrait widths, day/night, the 3D hit target, drag-vs-click, zoom/reset, keyboard focus and restoration, List/3D switching, model-settings and evidence drawers, reduced motion, context loss/retry, a device with WebGL disabled, and explicit assignment/cancellation. Selecting desks, changing themes, and using camera/view controls produced no work-order POST. No real scans, model calls, or customer messages were executed for UI validation. The sample first frame used 65 draw calls and 293,296 triangles at DPR 1; this is not a cross-device performance guarantee.

The existing `/office` authentication and `/office-demo` invitation boundary remain unchanged. Release through the existing application repository and Vercel project. Verify that the deployment is ready and identifies the reviewed commit before reporting the production release as complete.
