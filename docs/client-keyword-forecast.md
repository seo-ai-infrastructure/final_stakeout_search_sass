# Stakeout Search Forecast Intelligence Report

The main scan report keeps two compact outlooks: Local Top-3 visibility and overall AI visibility. Both read the same client/keyword market series as the dedicated `/forecasts` report. Scan measurement cards, map results and receipts remain tied to their original scan.

## Routes

- `GET /api/forecast/client-keyword` lists available client/keyword scopes for the authenticated account.
- `GET /api/forecast/client-keyword?scanId=...&windowDays=0` returns the report. The selected scan identifies the client and exact keyword. Data extends to the latest completed matching scan, including newer scans than the selected source.
- Add `view=summary` to skip scope discovery and omit source/competitor drill-down lists from the main report response.
- `GET /api/forecast/client-keyword/evidence?scanId=...&sourceScanId=...&windowDays=0` reads the selected source's completed observations on demand.
- `/forecasts?scanId=...&windowDays=0` is the authenticated report page. Its client, keyword and history controls update the URL.

Legacy radius parameters are ignored. Supported history windows are all available history (`windowDays=0`), 90, 180 and 365 days. The default is all available history. The all-history setting has no rolling age cutoff; the source-count bounds below still apply. Unknown or unauthorized scans return 404; unauthenticated API requests return 401; malformed scope parameters return 400. Running scans return a pending response and the UI retries. Transient failures are reported without database details and are retried.

## Cohort boundaries

The only cohort boundaries within an authenticated account are the canonical client and exact normalized keyword. All eligible Google Search and Maps captures are pooled across locations, grid sizes, campaigns, schedules and network types. Source surfaces and networks are retained for auditing. AI visibility includes only AIO-capable tracked observations. Changes in the capture mix may affect observed trends; this is not a demonstrated equivalence of surfaces or networks.

Only fully completed scans with complete stored receipt counts enter the series. Each source is checked again after receipt loading. Source discovery and evidence requests enforce account ownership separately; requesting another scan ID cannot expand access. Customer responses contain measurement summaries and receipt references, not device identifiers, infrastructure URLs or raw proxy metadata.

Source admission is bounded to the latest 2,000 scans **after** client, keyword and supported-capture filters. Selector discovery is bounded to 5,000 completed scans. A notice appears when either bound applies.

## Pooling observations

The pure aggregation implementation and exported response types live in `packages/core/clientKeywordForecast.ts`.

1. Include every completed pin with valid geographic coordinates; no radius clipping.
2. Deduplicate repeated scan IDs and pin IDs.
3. Group scans by their completion date in UTC. Multiple grids on a date form one temporal snapshot.
4. Average repeat captures at a coordinate (rounded to five decimal places).
5. Average observed coordinates within fixed global equal-area cells, then give observed cells equal weight. The cells use a spherical cylindrical equal-area projection with a 30-degree standard parallel and 2 km cell edges in that projection. Their partition does not change with the selected scan's grid center or spacing.
6. Track successful captures, distinct coordinates, occupied cells, eligible metric observations, grid sizes and snapshot dates separately.

Five 5×5 grids and nine 3×3 grids can contribute 206 captures, but if captured on one UTC date they still provide one temporal snapshot. Captures at the same location are repeat evidence; they do not receive extra spatial weight or count as extra forecast dates.

The charted actual is the mean for that date's observed footprint, not a claim about unobserved parts of the service area. Added and absent cells are reported alongside the history. Missing cells are never assigned a zero.

## Sparse follow-ups

A metric needs at least three distinct measured locations on a date to establish a market snapshot for forecasting. A one-point refresh remains visible in source evidence and capture totals, but cannot replace a broader market baseline. Each metric displays its own forecast anchor and excluded-snapshot count. A scope consisting only of sparse follow-ups has no market forecast. Dense grids within one geographic cell can qualify if they contain at least three measured locations.

## Measurement definitions

- **Local Top-3:** percentage of eligible local-search observations with a tracked-business rank from 1 through 3. The existing local-rank/OneBox rules are retained. Explicit absence of a local results surface is unmeasured for this metric.
- **Overall AI visibility:** the existing receipt-backed business-presence interpretation. A measured search with no AIO contributes zero; an AIO that was not readable remains unknown. Scans with AI tracking disabled do not contribute AI zeros.
- **Average rank when found:** average measured rank between 1 and 20, conditional on the business being found. Not-found observations are not assigned an invented rank.
- **Competitor footprints:** Top-3 and Top-10 absence requires a complete, unambiguous observed result prefix. Named-AIO footprint is separate from verified citations. First/latest changes use shared observed cells, and the comparison support and dates are shown. Average rank is conditional on being found; rank movement compares observed ranks on shared cells, with positive values indicating improvement. Missing ranks are not assigned rank 20.

Every metric uses its own eligible denominator. A capture count does not imply that every capture contains a parsed AIO or a complete competitor list.

## Projection and uncertainty

The market estimator fits changes within repeatedly observed geographic cells, then pools them into one market trend with equal cell weights. It does not issue or average per-pin forecasts. A direction requires at least three measured dates spanning two days and repeated-cell support covering at least half of the latest forecast footprint. Otherwise the outlook uses persistence. New geographic cells do not determine the slope; sampling different locations inside an existing cell can still affect its mean, which the methodology discloses.

The slope is shrunk and damped over the forward horizon. Forecast steps are 0, 7, 14, 21 and 30 days. All anchor quantiles coincide with the last eligible actual. Percentages are bounded to 0–100 and ranks to 1–20. The rank chart is inverted so better positions appear higher.

Historical replay uses only data available at each origin and non-overlapping forward windows. Empirical interval training and validation require the same observed cell support at both endpoints and the same forecast method. A 20-outcome error history supplies initial interval radii; at least ten later holdouts must meet the outer 80% and inner 50% coverage targets and perform at least as well as persistence. These are retrospective empirical checks, not guarantees of future coverage.

Until those gates pass, future `q10/q25/q75/q90` values remain null. Separate `scenarioLower/scenarioUpper` fields show an explicitly labeled sensitivity assumption of ±5 percentage points per seven days (or ±1 rank position). Additional pin captures do not narrow that scenario or turn it into calibrated confidence. The `q50` field is the model's center estimate; it is not represented as a proven median or a Chronos model.

## Compatibility

The pre-existing `/api/forecast/series` endpoint remains available for strictly comparable scan-grid series. Its stored history is now revalidated against live ownership, identity, configuration, completion and timestamps. The main scan overview uses the new pooled client/keyword endpoint instead. The existing scan receipt API remains the only path to capture metadata.

## Historical market snapshot (Monte Carlo)

The dedicated report includes a separate descriptive distribution of observed outcomes. For each metric, 2,500 deterministic draws resample complete eligible daily spatially weighted rollups with replacement. Dates receive equal weight, not raw pin counts; missing fields are excluded independently per metric. P10/P50/P90 describe variation among observed dates, not an interval for future rankings or uncertainty of the mean. A single eligible date reports its observed value and no between-date spread. Sparse dates remain descriptive evidence. Role-aware AIO metrics retain the existing customer permission gate; ranking positions are used only when explicitly measured. Competitor names and cited domains are reported separately. The overview does not run the Monte Carlo calculation. No stored forecasts or capture data are changed.

## Walk-forward replay telemetry
The dedicated forecast report exposes actual reconstructed folds for each metric and horizon, with expanding training dates, explicit origin, requested target, observed outcome, shared-area support, method, actual, model and persistence estimates, residuals and prior-only candidate intervals. Shared support is selected retrospectively using both endpoint observations, so these comparisons are not issued forecasts or a prospective validation claim. Cumulative signed errors are sums of percentage-point residuals, not summed visibility or call counts. Missing intervals remain null. The summary route omits the fold telemetry and reuses the existing replay computations for forecasts. No Poisson click-count model, exogenous feature inputs or reporting-delay assumptions are added.

## Combined trajectory, regimes, and fold inspector

The dedicated Local Top-3 and AI visibility cards align the historical trajectory, descriptive regime bands, and expanding replay folds with the same date-to-coordinate transform. Historical bands end at or before the metric's forecast origin; the sensitivity or empirical forecast cone begins at that origin. History and outlook retain their separate elapsed-time scales. Selecting a regime or replay fold exposes its actual dates, geographic support, and measured change or replay error in the inspector. Replay residual means **actual minus modeled** on the matched geographic support; it can differ from the charted whole-footprint actual at the same date.

The optional `regimes` response field contains descriptive annotations for `top3_share` and `aio_visibility`. It is omitted from the compact summary response. Classification uses the actual per-metric cell observations:

- **Expansion:** a 7×7 or 9×9 grid larger than the preceding eligible snapshot's largest grid enters, and the measured cell count increases. This identifies coverage change without attributing a ranking effect to the grid.
- **Rank shock:** an absolute change greater than 15 percentage points across the same measured cells. Shared support must cover at least half of both snapshots and contain at least three cells, or all cells when the observed footprint is smaller.
- **Plateau:** at least three observed snapshot dates whose visibility range is at most 2 percentage points on a common set of cells supporting the entire run. Adjacent small changes cannot hide cumulative drift. Sparse or unmeasured snapshot dates break the run.

These annotations describe recorded observations, not causal explanations or estimated future states. Dates with no captured snapshot are not synthesized. Unsupported matched changes and unavailable replay errors remain unmeasured. Source grids and scans count only when they contribute to the selected metric.

Presentation keeps detailed scenario definitions, repeated-cell explanations, and exact values in the forecast accordion. Historical citation roles start collapsed; card headers emphasize the median, with measured dates and capture counts together below the range. Competitor trajectories use the same positive/negative color meaning as their change badges.

## Visibility Report market movement
The separate Local & AI Visibility Report includes Competitor Momentum under its map. A keyword selection reads the same spatially balanced competitor history without calculating forecasts, validation or Monte Carlo. Signed-in reports use the owner-scoped canonical client + keyword pool; public shares use only currently shared, fully completed eligible scans of the report's business and keyword, with share-token links and revocation rechecks. No private history, raw pin payloads or device metadata is returned. A saved HTML copy includes only momentum data loaded before saving. Keyword and organic website tables move below visual intelligence, start collapsed and expand for printing; their existing evidence and export controls remain intact.
