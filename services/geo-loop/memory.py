"""
Stakeout GEO - Hierarchical Strategy Memory & Empirical Preference Profiles
Inspired by MAGEO's EditOp / dual-layer memory, upgraded so strategies are
promoted exclusively from verified 14-day 5G Slow Loop ground-truth wins.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


VALID_EDIT_TYPES = frozenset({"Structure", "Evidence", "Safety", "Style", "Entity"})


@dataclass(frozen=True)
class EditOp:
    """Atomic, reusable edit operation executed inside a single GEO arm."""

    edit_type: str  # Structure | Evidence | Safety | Style | Entity
    target_span: str  # e.g. intro_h2, pricing_block, gbp_services
    op_pattern: str  # e.g. inject_local_license_and_landmark_log
    rationale: str = ""

    def to_dict(self) -> Dict[str, str]:
        return {
            "edit_type": self.edit_type,
            "target_span": self.target_span,
            "op_pattern": self.op_pattern,
            "rationale": self.rationale,
        }

    @classmethod
    def from_dict(cls, raw: Dict[str, Any]) -> "EditOp":
        edit_type = str(raw.get("edit_type", "Evidence")).strip() or "Evidence"
        if edit_type not in VALID_EDIT_TYPES:
            edit_type = "Evidence"
        return cls(
            edit_type=edit_type,
            target_span=str(raw.get("target_span", "page_body")).strip() or "page_body",
            op_pattern=str(raw.get("op_pattern", "")).strip(),
            rationale=str(raw.get("rationale", "")).strip(),
        )


@dataclass
class StrategyMemoryEntry:
    vertical_slug: str
    intent_class: str
    arm_key: str
    edit_type: str
    target_span: str
    op_pattern: str
    rationale: str = ""
    win_count: int = 0
    attempt_count: int = 0
    avg_composite_reward: float = 0.0
    avg_did_cite_lift: float = 0.0
    last_context_id: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "vertical_slug": self.vertical_slug,
            "intent_class": self.intent_class,
            "arm_key": self.arm_key,
            "edit_type": self.edit_type,
            "target_span": self.target_span,
            "op_pattern": self.op_pattern,
            "rationale": self.rationale,
            "win_count": self.win_count,
            "attempt_count": self.attempt_count,
            "win_rate": round(self.win_count / self.attempt_count, 4) if self.attempt_count > 0 else 0.0,
            "avg_composite_reward": round(self.avg_composite_reward, 4),
            "avg_did_cite_lift": round(self.avg_did_cite_lift, 4),
        }


@dataclass
class PreferenceProfile:
    """Empirical Google AIO preference profile built from real 5G GridPin captures."""

    vertical_slug: str
    intent_class: str
    engine_id: str = "google_aio_mobile"
    sample_pins: int = 0
    format_preferences: List[str] = field(default_factory=list)
    content_preferences: List[str] = field(default_factory=list)
    risk_constraints: List[str] = field(default_factory=list)
    style_preferences: List[str] = field(default_factory=list)
    citation_stats: Dict[str, Any] = field(default_factory=dict)
    summary: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "vertical_slug": self.vertical_slug,
            "intent_class": self.intent_class,
            "engine_id": self.engine_id,
            "sample_pins": self.sample_pins,
            "format_preferences": self.format_preferences,
            "content_preferences": self.content_preferences,
            "risk_constraints": self.risk_constraints,
            "style_preferences": self.style_preferences,
            "citation_stats": self.citation_stats,
            "summary": self.summary,
        }


def should_promote_to_memory(
    composite_reward: float,
    organic_guardrail_breach: bool,
    min_reward: float = 0.01,
) -> bool:
    """
    Only promote edit patterns into reusable strategy memory when real 14-day
    5G telemetry proves positive DiD lift without breaching organic rank guardrails.
    """
    if organic_guardrail_breach:
        return False
    return composite_reward >= min_reward


def parse_edit_ops(raw_ops: Optional[List[Dict[str, Any]]]) -> List[EditOp]:
    if not raw_ops:
        return []
    parsed: List[EditOp] = []
    for item in raw_ops:
        if not isinstance(item, dict):
            continue
        op = EditOp.from_dict(item)
        if op.op_pattern:
            parsed.append(op)
    return parsed
