-- Stakeout Office GEO Control Loop Schema
-- Postgres / Neon compatible

-- Arms library
CREATE TABLE IF NOT EXISTS geo_strategy_arms (
    arm_key             TEXT PRIMARY KEY,
    level               INTEGER NOT NULL,
    name                TEXT NOT NULL,
    description         TEXT,
    target_surface      TEXT,
    is_active           BOOLEAN DEFAULT true,
    safety_veto_risk    TEXT DEFAULT 'low',
    is_bundle           BOOLEAN NOT NULL DEFAULT FALSE,
    component_arms      TEXT[]
);

INSERT INTO geo_strategy_arms (arm_key, level, name, description, target_surface, safety_veto_risk) VALUES
('l1_gbp_service_sync', 1, 'GBP service descriptions + Q&A', 'Inject missing query-matched service descriptions and seed canonical Q&As on GBP', 'gbp', 'low'),
('l1_review_resp_seed', 1, 'GBP review responses', 'Deploy service + neighborhood-anchored owner responses on recent reviews', 'gbp', 'low'),
('l1_local_schema_price', 1, 'Local schema + pricing blocks', 'Add Service + OfferCatalog schema with localized price ranges', 'page', 'low'),
('l2_proof_of_presence', 2, 'Local proof-of-presence', 'Inject hyper-local proof: city landmarks, permits, case logs, technician bios', 'page', 'low'),
('l2_direct_answer_blocks', 2, 'Direct-answer blocks', 'Restructure into question-led summary blocks for clean LLM extraction', 'page', 'low'),
('l2_stats_quote_inject', 2, 'Stats + quotes injection', 'Add verifiable local statistics, licensing numbers, and attributed quotes', 'page', 'medium'),
('l2_comparison_matrix', 2, 'Comparison matrix', 'Insert structured pricing/repair-vs-replace tables', 'page', 'medium'),
('l2_authoritative', 2, 'Authoritative rewrite', 'Strengthen expertise and authoritativeness tone', 'page', 'medium'),
('l3_citation_alignment', 3, 'Citation alignment', 'Sync service descriptions and NAP across top directories', 'citations', 'low'),
('l3_review_topic_prompt', 3, 'Review topic prompts', 'Trigger review requests mentioning specific service + city', 'reviews', 'low')
ON CONFLICT (arm_key) DO NOTHING;

-- Context snapshot at decision time
CREATE TABLE IF NOT EXISTS geo_intervention_contexts (
    context_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

    org_id              UUID,
    gbp_place_id        TEXT,
    target_url          TEXT NOT NULL,
    target_query        TEXT NOT NULL,
    geo_grid_id         UUID,

    vertical_slug       TEXT NOT NULL,
    intent_class        TEXT NOT NULL,
    market_tier         TEXT DEFAULT 'suburban',

    -- Baseline visibility (pre-window)
    base_aio_presence   NUMERIC(5,4),
    base_aio_cite_rate  NUMERIC(5,4),
    base_aio_prominence NUMERIC(5,4),
    base_turn2_retain   NUMERIC(5,4),
    base_map_solv       NUMERIC(5,4),
    base_organic_pos    NUMERIC(6,2),

    -- EEAT-R diagnostics
    eeatr_experience    NUMERIC(4,3),
    eeatr_expertise     NUMERIC(4,3),
    eeatr_authority     NUMERIC(4,3),
    eeatr_trust         NUMERIC(4,3),
    eeatr_readability   NUMERIC(4,3),

    -- Entity signals
    gbp_review_count    INTEGER,
    gbp_rating          NUMERIC(3,2),
    gbp_review_vel_14d  NUMERIC(6,2),
    gbp_service_match   NUMERIC(4,3),
    review_kw_support   NUMERIC(4,3),
    local_schema_score  NUMERIC(4,3),

    feature_vector      DOUBLE PRECISION[],
    window_days         INTEGER NOT NULL DEFAULT 14,
    pre_window_start    TIMESTAMPTZ,
    pre_window_end      TIMESTAMPTZ,
    pre_scan_ids        TEXT[],
    raw_pre_telemetry_json JSONB,

    status              TEXT DEFAULT 'open',  -- open | locked | completed
    locked_until        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_contexts_vertical_intent ON geo_intervention_contexts(vertical_slug, intent_class);
CREATE INDEX IF NOT EXISTS idx_contexts_status ON geo_intervention_contexts(status);
CREATE INDEX IF NOT EXISTS idx_contexts_url_lock ON geo_intervention_contexts(target_url, status, locked_until);
CREATE INDEX IF NOT EXISTS idx_contexts_gbp_lock ON geo_intervention_contexts(gbp_place_id, status, locked_until);

-- Fast Loop evaluations
CREATE TABLE IF NOT EXISTS geo_fast_loop_evals (
    eval_id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    context_id              UUID NOT NULL REFERENCES geo_intervention_contexts(context_id),
    arm_key                 TEXT NOT NULL REFERENCES geo_strategy_arms(arm_key),
    candidate_diff_hash     TEXT,

    bge_m3_maxsim_pre       NUMERIC(6,4),
    bge_m3_maxsim_post      NUMERIC(6,4),
    bge_reranker_pre        NUMERIC(6,4),
    bge_reranker_post       NUMERIC(6,4),
    eeatr_delta             NUMERIC(6,4),
    fidelity_pre            NUMERIC(6,4),
    fidelity_post           NUMERIC(6,4),
    attribution_delta       NUMERIC(6,4),
    unverified_claim_count  INTEGER NOT NULL DEFAULT 0,
    nap_preserved           BOOLEAN NOT NULL DEFAULT TRUE,
    schema_preserved        BOOLEAN NOT NULL DEFAULT TRUE,
    edit_ops_json           JSONB,

    safety_veto             BOOLEAN NOT NULL DEFAULT FALSE,
    veto_reason             TEXT,

    gate_phase              TEXT NOT NULL DEFAULT 'phase1_kill_gate', -- phase1_kill_gate | phase2_calibrated
    calibrator_id           UUID,
    calibrated_lift_pred    NUMERIC(6,4),
    passed_gate             BOOLEAN NOT NULL DEFAULT FALSE,
    evaluated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Slow Loop ground-truth rewards
CREATE TABLE IF NOT EXISTS geo_slow_loop_rewards (
    reward_id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    context_id              UUID NOT NULL REFERENCES geo_intervention_contexts(context_id),
    eval_id                 UUID REFERENCES geo_fast_loop_evals(eval_id),
    arm_key                 TEXT NOT NULL REFERENCES geo_strategy_arms(arm_key),
    deployed_at             TIMESTAMPTZ,
    window_days             INTEGER NOT NULL DEFAULT 14,
    post_window_start       TIMESTAMPTZ,
    post_window_end         TIMESTAMPTZ,
    post_scan_ids           TEXT[],

    post_aio_cite_rate      NUMERIC(5,4),
    post_aio_prominence     NUMERIC(5,4),
    post_turn2_retain       NUMERIC(5,4),
    post_map_solv           NUMERIC(5,4),
    post_organic_pos        NUMERIC(6,2),

    comp_page_change_flag   BOOLEAN DEFAULT FALSE,
    comp_aio_cite_delta     NUMERIC(6,4),
    comp_review_vel_delta   NUMERIC(6,2),
    client_review_vel_delta NUMERIC(6,2),
    seasonality_index       NUMERIC(5,3) DEFAULT 1.000,

    did_aio_cite_lift       NUMERIC(6,4),
    did_prominence_lift     NUMERIC(6,4),
    did_map_solv_lift       NUMERIC(6,4),
    did_turn2_lift          NUMERIC(6,4),
    organic_guardrail_breach BOOLEAN DEFAULT FALSE,
    composite_reward        NUMERIC(6,4),
    raw_post_telemetry_json JSONB,
    competitor_controls_json JSONB,

    finalized_at            TIMESTAMPTZ DEFAULT now()
);

-- Bandit policy state (LinUCB-style)
CREATE TABLE IF NOT EXISTS geo_bandit_policy_state (
    policy_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical_slug       TEXT NOT NULL,
    intent_class        TEXT NOT NULL,
    arm_key             TEXT NOT NULL REFERENCES geo_strategy_arms(arm_key),

    observation_count   INTEGER NOT NULL DEFAULT 0,
    matrix_a_json       JSONB,          -- d x d covariance (or null for simple mean)
    vector_b_json       JSONB,          -- d x 1
    theta_hat_json      JSONB,

    prior_mean          NUMERIC(6,4) DEFAULT 0.0000,
    prior_weight_kappa  NUMERIC(5,3) DEFAULT 5.000,
    explore_alpha       NUMERIC(5,3) DEFAULT 0.350,
    mean_empirical_rew  NUMERIC(6,4) DEFAULT 0.0000,
    safety_breach_rate  NUMERIC(5,4) DEFAULT 0.0000,
    updated_at          TIMESTAMPTZ DEFAULT now(),

    UNIQUE (vertical_slug, intent_class, arm_key)
);

CREATE INDEX IF NOT EXISTS idx_policy_vertical_intent ON geo_bandit_policy_state(vertical_slug, intent_class);

-- Empirical AIO Preference Profiles (derived from real 5G device captures per vertical x intent)
CREATE TABLE IF NOT EXISTS geo_preference_profiles (
    profile_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical_slug           TEXT NOT NULL,
    intent_class            TEXT NOT NULL,
    engine_id               TEXT NOT NULL DEFAULT 'google_aio_mobile',
    sample_pins             INTEGER NOT NULL DEFAULT 0,
    format_preferences      JSONB NOT NULL DEFAULT '[]'::jsonb,
    content_preferences     JSONB NOT NULL DEFAULT '[]'::jsonb,
    risk_constraints        JSONB NOT NULL DEFAULT '[]'::jsonb,
    style_preferences       JSONB NOT NULL DEFAULT '[]'::jsonb,
    citation_stats_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    summary                 TEXT,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (vertical_slug, intent_class, engine_id)
);

-- Hierarchical Reusable Strategy Memory (promoted ONLY from verified 14-day 5G Slow Loop wins)
CREATE TABLE IF NOT EXISTS geo_strategy_memory (
    memory_id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical_slug           TEXT NOT NULL,
    intent_class            TEXT NOT NULL,
    arm_key                 TEXT NOT NULL REFERENCES geo_strategy_arms(arm_key),
    edit_type               TEXT NOT NULL,          -- Structure | Evidence | Safety | Style | Entity
    target_span             TEXT NOT NULL,          -- e.g. intro_h2, pricing_table, gbp_services
    op_pattern              TEXT NOT NULL,          -- reusable atomic edit pattern slug/description
    rationale               TEXT,

    win_count               INTEGER NOT NULL DEFAULT 0,
    attempt_count           INTEGER NOT NULL DEFAULT 0,
    avg_composite_reward    NUMERIC(6,4) NOT NULL DEFAULT 0.0000,
    avg_did_cite_lift       NUMERIC(6,4) NOT NULL DEFAULT 0.0000,
    last_context_id         UUID REFERENCES geo_intervention_contexts(context_id),
    promoted_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (vertical_slug, intent_class, arm_key, edit_type, target_span, op_pattern)
);

CREATE INDEX IF NOT EXISTS idx_strategy_memory_lookup
    ON geo_strategy_memory(vertical_slug, intent_class, avg_composite_reward DESC);

-- Phase 2 Calibrated Fast-Loop Head (fitted on paired simulator_features -> slow_loop_citation_delta once n >= 30)
CREATE TABLE IF NOT EXISTS geo_fast_loop_calibrators (
    calibrator_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical_slug           TEXT NOT NULL,
    intent_class            TEXT NOT NULL,
    model_type              TEXT NOT NULL DEFAULT 'ridge', -- ridge | logistic | isotonic
    feature_names           TEXT[] NOT NULL,
    weights_json            JSONB NOT NULL,
    intercept               NUMERIC(8,5) NOT NULL DEFAULT 0.00000,
    n_paired_samples        INTEGER NOT NULL DEFAULT 0,
    validation_metric       NUMERIC(6,4),                  -- R^2 or Brier score on held-out pairs
    is_active               BOOLEAN NOT NULL DEFAULT FALSE,
    fitted_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calibrators_active
    ON geo_fast_loop_calibrators(vertical_slug, intent_class, is_active);

-- Analytical DiD Panel View (Postgres & DuckDB-ready without re-scraping history)
CREATE OR REPLACE VIEW geo_did_panel_v AS
SELECT
    c.context_id,
    c.org_id,
    c.gbp_place_id,
    c.target_url,
    c.target_query,
    c.vertical_slug,
    c.intent_class,
    c.market_tier,
    c.window_days,
    c.pre_window_start,
    c.pre_window_end,
    c.feature_vector,
    a.level AS arm_level,
    r.arm_key,
    a.is_bundle,
    e.eval_id,
    e.gate_phase,
    (e.bge_m3_maxsim_post - e.bge_m3_maxsim_pre) AS maxsim_delta,
    (e.bge_reranker_post - e.bge_reranker_pre) AS reranker_delta,
    e.eeatr_delta,
    e.fidelity_post,
    e.attribution_delta,
    e.calibrated_lift_pred,
    c.base_aio_cite_rate,
    r.post_aio_cite_rate,
    c.base_aio_prominence,
    r.post_aio_prominence,
    c.base_map_solv,
    r.post_map_solv,
    c.base_turn2_retain,
    r.post_turn2_retain,
    c.base_organic_pos,
    r.post_organic_pos,
    r.comp_page_change_flag,
    r.comp_aio_cite_delta,
    r.comp_review_vel_delta,
    r.client_review_vel_delta,
    r.seasonality_index,
    r.did_aio_cite_lift,
    r.did_prominence_lift,
    r.did_map_solv_lift,
    r.did_turn2_lift,
    r.organic_guardrail_breach,
    r.composite_reward,
    c.raw_pre_telemetry_json,
    r.raw_post_telemetry_json,
    r.competitor_controls_json,
    r.deployed_at,
    r.finalized_at
FROM geo_slow_loop_rewards r
JOIN geo_intervention_contexts c ON c.context_id = r.context_id
JOIN geo_strategy_arms a ON a.arm_key = r.arm_key
LEFT JOIN geo_fast_loop_evals e ON e.eval_id = r.eval_id;
