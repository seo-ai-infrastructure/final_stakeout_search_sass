# Search blueprint in Stakeout Office

Open `/office` with an account that can analyze in Office. The Search blueprint view uses the same workspace, client filter, model settings and billing permissions as the other desks. **Specialist desks** reopens the existing workspace.

## Start a blueprint

1. Select the business and one location. Choose any connected Business Profile, Search Console property, GA4 property, saved Google grid or four-turn Conversation Loop scan. For a manual brief, enter the business and primary query. Other fields can be left blank for source-derived details.
2. Check the reporting dates and the optional page filter. The default 28-day period ends three days before the current UTC date. A previous equal period is included when reported. A selected scan remains a separate observation at its original date.
3. For web evidence, select **Inspect public web pages**. Supply the competitor, source and location URLs that matter. This reads up to eight public HTTPS pages total, including the main site, up to seven additional pages and, if space permits, up to four links on the main site. Static HTML can omit JavaScript content. No external backlink index or general web search is connected.
4. Confirm ownership of the selected sources. **Save & review evidence** reads the chosen sources and saves a private snapshot. Open **Evidence snapshot** to check source status, listing details, current and previous metrics, query-to-page pairs, events, visibility and limitations. A blank measurement is unknown. A recorded zero is preserved.
5. Choose a section or **Run all 34**. The confirmation identifies the chosen model, funding and cost ceilings. The app sends bounded, section-specific excerpts of the brief, saved data, inspected pages and earlier drafts. Do not enter secrets or private customer information.
6. Keep the view open for a sequence. Pause takes effect after the active section. Leaving the view stops further requests. Reopen a saved blueprint to run missing sections. A section run out of order uses only the drafts available at that time. Completed sections remain fixed. Create a new blueprint for fresh data or a different model connection.
7. Review the readiness index alongside its evidence coverage. The rubric is for planning. Work orders are drafts. Confirm the changes, factual claims and public credentials before implementing any recommendation. The workflow never posts edits, sends outreach, buys links or starts phone sessions.
8. **Prompt** downloads the full instructions and filled evidence. **JSON** includes all output keys and the saved input. Missing sections are marked pending. Both downloads can include private business analytics. Handle them as client files.

## Data boundaries

- Business Profile uses the existing authorized Office listing integration through Postproxy. Inventory, services, attributes, public action links, supported daily metrics and review summaries depend on the selected connection. Reviewer names and review text are excluded.
- Search Console and GA4 use the existing Google authorization. Select properties explicitly. Shared accounts can cover several locations. No per-person joins are performed.
- A grid and listing selected together need the same verified Google place ID. Conflicting saved client or location bindings stop collection. A conversation with weaker identity evidence is identified for review.
- Provider and page failures stay visible. Missing evidence limits what a draft can claim. References, assertions and plans require human review.

## Deployment and verification

The initial explicit save creates `OfficeBlueprint` and `OfficeBlueprintAttempt` with additive, transaction-locked DDL. Check that the database application role can create these tables and indexes. Reading an empty workspace requires no schema mutation. No worker deployment or background job is required for generation. The existing Office model catalog and enablement settings apply.

Provider attempts reserve against the existing shared daily Office limit. Confirmed costs are reconciled at each step, including invalid paid responses. A provider outcome with unknown cost holds the allowance and prevents automatic duplicate charges. An operator must reconcile ambiguous usage before releasing any hold. Changing a credential version requires a new blueprint.

Run `node --import tsx --test tests/officeBlueprint*.test.ts` and the standard repository checks. Before customer rollout, use an authorized test account to compare one listing, Search Console page and GA4 property with their source reports. Check the first save and reload, one confirmed provider request, reopening a paused run, and an export. Keep client data out of public previews.
