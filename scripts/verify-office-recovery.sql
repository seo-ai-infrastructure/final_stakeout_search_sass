-- Read-only PostgreSQL regression for supported-work recovery batching.
-- Before: officeRuntime.ts at be5dbc4; after: its current recovery SELECT.
-- Bound workflow constants and RECOVERY_AGE_MS are copied from those sources.
-- The CTEs shadow real tables: no existing records are read or changed.
-- Only FOR UPDATE OF w,s SKIP LOCKED is omitted because CTE rows cannot be locked.
-- This proves selection/batching; claim fencing remains covered by runtime tests.
-- Execute as one statement. A regression raises division-by-zero through assertion_guard.
WITH fixture AS (
  SELECT n FROM generate_series(1,41) AS n
),
"OfficeWorkOrder" AS (
  SELECT 'fixture-order-' || n::text AS id, 'RUNNING'::text AS status,
    CASE WHEN n<=40 THEN 'verification_unsupported.v999' ELSE 'visibility_analyst.v1' END AS "workflowVersion",
    '{}'::jsonb AS "inputJson"
  FROM fixture
),
"OfficeWorkOrderStep" AS (
  SELECT 'fixture-step-' || n::text AS id, 'fixture-order-' || n::text AS "workOrderId",
    'COMPUTE'::text AS key, 1 AS position, 'RUNNING'::text AS status,
    1 AS attempts, 1 AS fence, 0 AS "dispatchGeneration",
    NOW()-INTERVAL '2 minutes' AS "leaseUntil", NOW()-INTERVAL '3 minutes' AS "nextAttemptAt",
    NOW()-CASE WHEN n<=40 THEN INTERVAL '2 hours' ELSE INTERVAL '2 minutes' END AS "updatedAt"
  FROM fixture
),
before_selected AS (
SELECT s.*,w."status" AS "workStatus",w."workflowVersion",w."inputJson" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE w."status" IN ('QUEUED','RUNNING') AND (
        (s."status"='RUNNING' AND s."leaseUntil"<NOW()) OR
        (s."status" IN ('READY','RETRY_WAIT') AND s."nextAttemptAt"<=NOW() AND s."updatedAt"<NOW()-(60000*INTERVAL '1 millisecond')))
      ORDER BY s."updatedAt" LIMIT 40
),
after_selected AS (
SELECT s.*,w."status" AS "workStatus",w."workflowVersion",w."inputJson" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE w."status" IN ('QUEUED','RUNNING')
        AND w."workflowVersion" IN ('visibility_analyst.v1','visibility_analyst.ai.v1','gbp_specialist.v1','reporting_specialist.v1','data_scientist.v1','conversion_optimization.v1','ai_visibility_strategist.v1','map_onebox.v1')
        AND (
        (s."status"='RUNNING' AND s."leaseUntil"<NOW()) OR
        (s."status" IN ('READY','RETRY_WAIT') AND s."nextAttemptAt"<=NOW() AND s."updatedAt"<NOW()-(60000*INTERVAL '1 millisecond')))
      ORDER BY s."updatedAt" LIMIT 40
),
counts AS (
  SELECT
    (SELECT COUNT(*) FROM before_selected) AS before_selected_count,
    (SELECT COUNT(*) FROM before_selected WHERE "workflowVersion" IN ('visibility_analyst.v1','visibility_analyst.ai.v1','gbp_specialist.v1','reporting_specialist.v1','data_scientist.v1','conversion_optimization.v1','ai_visibility_strategist.v1','map_onebox.v1')) AS before_supported_count,
    (SELECT COUNT(*) FROM after_selected) AS after_selected_count,
    (SELECT COUNT(*) FROM after_selected WHERE "workflowVersion" IN ('visibility_analyst.v1','visibility_analyst.ai.v1','gbp_specialist.v1','reporting_specialist.v1','data_scientist.v1','conversion_optimization.v1','ai_visibility_strategist.v1','map_onebox.v1')) AS after_supported_count,
    (SELECT array_agg(id ORDER BY id) FROM after_selected) AS selected_steps
),
assertion AS (
  SELECT *, before_selected_count=40 AND before_supported_count=0
    AND after_selected_count=1 AND after_supported_count=1
    AND selected_steps=ARRAY['fixture-step-41']::text[] AS regression_passed
  FROM counts
)
SELECT *, 1 / CASE WHEN regression_passed THEN 1 ELSE 0 END AS assertion_guard FROM assertion;
