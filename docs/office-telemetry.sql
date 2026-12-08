-- Account-scoped read models over existing durable scan, assignment and GBP action records.
-- Apply after office-automation.sql and office-specialists.sql. No historical facts are synthesized.
BEGIN;
CREATE OR REPLACE VIEW "ScanObservationSnapshot" AS
    SELECT 'scan-event:' || e.id AS id, e."userId", b.client_id AS "clientId", b.location_id AS "locationId",
      NULL::text AS "workOrderId", e."scanId", 'scan_finalization'::text AS origin, 'scan'::text AS "sourceKind",
      NULL::text AS "workflowVersion", e.revision, e."snapshotHash", e."snapshotJson",
      e.eligibility AS "observationStatus", e.reason, e."sourceCompletedAt", e."createdAt"
    FROM "OfficeScanEvent" e
    LEFT JOIN platform_resource_bindings b ON b.user_id=e."userId" AND b.source_type='scan' AND b.source_id=e."scanId"
    UNION ALL
    SELECT 'assignment:' || w.id || ':' || s.kind AS id, w."userId", w."clientId", w."locationId", w.id,
      s.snapshot->>'scanId', 'assignment'::text, s.kind, w."workflowVersion", NULL::integer,
      COALESCE(s.snapshot->>'hash', w."inputHash"), s.snapshot, 'FROZEN'::text, NULL::text,
      NULL::timestamptz, w."createdAt"
    FROM "OfficeWorkOrder" w
    CROSS JOIN LATERAL (VALUES
      ('current_scan'::text, COALESCE(w."inputJson"->'current', w."inputJson"#>'{snapshot,current}')),
      ('baseline_scan'::text, COALESCE(w."inputJson"->'baseline', w."inputJson"#>'{snapshot,baseline}')),
      ('specialist_sources'::text, w."inputJson"->'snapshot')
    ) AS s(kind,snapshot)
    WHERE jsonb_typeof(s.snapshot)='object';

CREATE OR REPLACE VIEW "ActionOutcomeRecord" AS
    SELECT 'recommendation:' || w.id || ':' || (f.item->>'id') AS id, w."userId", w."clientId", w."locationId",
      w.id AS "workOrderId", w."workflowVersion", 'recommendation'::text AS kind,
      f.item->>'id' AS "recommendationId", f.item AS recommendation,
      w."inputHash" AS "baselineSnapshotHash", COALESCE(w."reportJson"->'metrics','[]'::jsonb) AS "baselineMetrics",
      w."reportJson"->'period' AS period, NULL::text AS "actionId", NULL::text AS "actionPayloadHash",
      'RECOMMENDED'::text AS "executionStatus", 'NOT_MEASURED'::text AS "outcomeStatus", NULL::jsonb AS "observedOutcome",
      '["No executed treatment or attributed business outcome has been recorded."]'::jsonb AS confounders,
      COALESCE(w."completedAt",w."updatedAt") AS "createdAt", COALESCE(w."completedAt",w."updatedAt") AS "updatedAt"
    FROM "OfficeWorkOrder" w
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w."reportJson"->'findings','[]'::jsonb)) AS f(item)
    WHERE w.status IN ('COMPLETED','COMPLETED_WITH_GAPS')
      AND (NULLIF(f.item->>'nextStep','') IS NOT NULL OR NULLIF(f.item->>'recommendedAction','') IS NOT NULL)
    UNION ALL
    SELECT 'draft:' || w.id || ':' || (d.item->>'id'), w."userId", w."clientId", w."locationId", w.id,
      w."workflowVersion", 'gbp_draft'::text, d.item->>'id', d.item, w."inputHash",
      COALESCE(w."reportJson"->'metrics','[]'::jsonb), w."reportJson"->'period', a.id, a."inputHash",
      COALESCE(a.status,'DRAFT'), 'NOT_MEASURED'::text, NULL::jsonb,
      '["Draft content is the prepared baseline, and an approved edited payload is identified by its action hash.","Provider-confirmed submission is not proof of moderation, live publication, or business impact.","No attributed call, lead, sale, or ranking outcome has been measured."]'::jsonb,
      COALESCE(w."completedAt",w."updatedAt"), COALESCE(a."updatedAt",w."completedAt",w."updatedAt")
    FROM "OfficeWorkOrder" w
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w."reportJson"->'drafts','[]'::jsonb)) AS d(item)
    LEFT JOIN "OfficeActionExecution" a ON a."userId"=w."userId" AND a."workOrderId"=w.id AND a."draftId"=d.item->>'id'
    WHERE w.status IN ('COMPLETED','COMPLETED_WITH_GAPS') AND w."workflowVersion"='gbp_specialist.v1';
COMMIT;
