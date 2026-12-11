"""
Stakeout GEO - Deterministic 0-token 5x20 EEAT-R ("GEO Lighthouse") scorer,
per-page deficit-driven offline priors (Agent2UCB Algorithm 1 Line 1),
and Client vs. Local Rival URL comparison table.
"""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional, Sequence

_WORD_RE = re.compile(r"\b[\w'-]+\b")
_SENTENCE_RE = re.compile(r"[.!?]+(?:\s+|$)")
_NUMBER_RE = re.compile(r"\b\d+(?:[.,]\d+)?(?:\s*(?:%|years?|yrs?|min|minutes?|hours?|hrs?|days?|miles?|px|sq\.?\s*ft|\+))?\b", re.I)
_PRICE_RE = re.compile(r"(?:\$\s*\d[\d,]*(?:\s*[-–]\s*\$?\d[\d,]*)?|\b(?:upfront|flat[- ]rate|transparent|estimate|financing|price|pricing|cost)\b)", re.I)
_LICENSE_RE = re.compile(r"\b(?:licensed|certified|insured|bonded|master|board[- ]certified|accredited|permit|osha|epa|bar\s+#|lic\.?\s*#?|warranty|guarantee[d]?\s+workmanship)\b", re.I)
_LOCAL_PROOF_RE = re.compile(r"\b(?:street|st\.|ave\.?|blvd\.?|rd\.?|exit\s+\d+|i-\d+|hwy|highway|county|downtown|square|park|neighborhood|corridor|metro|serving|near|dispatch|local|shop|office|technician|crew|case\s+log)\b", re.I)
_PROCESS_RE = re.compile(r"\b(?:step|inspect|inspection|diagnostic|camera|cbct|tarp|same[- ]day|24/7|emergency|within\s+\d+|under\s+\d+|photo\s+documentation|walkthrough|assessment)\b", re.I)
_TECH_RE = re.compile(r"\b(?:slab\s+leak|tankless|hydro[- ]jet|cbct|full[- ]arch|shingle|flashing|seer|heat\s+pump|panel\s+upgrade|repipe|water\s+heater|drain|roof|implant|litigation|verdict|settlement|claim|code\s+compliant)\b", re.I)
_AUTHORITY_RE = re.compile(r"\b(?:according\s+to|filed|court|association|bbb|google\s+reviews?|verified|case\s+study|award|years?\s+(?:of\s+)?experience|since\s+19\d\d|since\s+20\d\d|serving\s+since)\b", re.I)
_CONTACT_NAP_RE = re.compile(r"(?:\(\d{3}\)\s*\d{3}-\d{4}|\b\d{3}[-.]\d{3}[-.]\d{4}\b|\b(?:call|book|schedule|address|hours|open\s+24|service\s+area|mon|tue|wed|thu|fri|sat|sun)\b)", re.I)
_HYPE_RE = re.compile(r"\b(?:100%\s+guaranteed|guaranteed\s+#1|#1\s+best\s+in\s+the\s+(?:world|universe)|miracle|instant\s+permanent|always\s+rank|win\s+100%|risk[- ]free\s+cure)\b", re.I)
_QUOTE_OR_CITE_RE = re.compile(r'(?:"[^"]{12,}"|“[^”]{12,}”|\b(?:review|testimonial|rated\s+\d(?:\.\d)?\s*(?:stars?|/5)|★)\b)', re.I)
_BULLET_RE = re.compile(r"(?:^|\n)\s*(?:[-*•]|\d+\.)\s+\S")
_HEADING_RE = re.compile(r"(?:^|\n)\s*(?:#{1,4}\s+\S|[A-Z][^\n]{4,60}\?\s*(?:\n|$))")
_FAQ_OR_Q_RE = re.compile(r"\?|\b(?:faq|how\s+much|how\s+long|what\s+does|when\s+should|why\s+choose)\b", re.I)
_TABLE_OR_COMP_RE = re.compile(r"(?:\|.+\||\b(?:vs\.?|versus|compare|comparison|repair\s+vs|replace\s+vs|included|tier|option\s+[a-b1-2])\b)", re.I)


@dataclass
class SignalScore:
    name: str
    score: float
    max_score: float
    explanation: str


@dataclass
class EeatrReport:
    experience: float
    expertise: float
    authoritativeness: float
    trustworthiness: float
    readability: float
    overall_score: float          # 0..100
    normalized_overall: float     # 0..1
    word_count: int
    sentence_count: int
    signals: Dict[str, List[Dict[str, Any]]]
    suggestions: List[str]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _words(text: str) -> List[str]:
    return _WORD_RE.findall(text or "")


def _sentences(text: str) -> List[str]:
    parts = [s.strip() for s in _SENTENCE_RE.split((text or "").strip()) if s.strip()]
    return parts if parts else ([text.strip()] if (text or "").strip() else [])


def _cap(val: float, hi: float = 4.0) -> float:
    return round(max(0.0, min(val, hi)), 2)


def score_eeatr(
    text: str,
    query: Optional[str] = None,
    nap_preserved: bool = True,
    schema_preserved: bool = True,
) -> EeatrReport:
    """
    Deterministic 0-token 5-dimension x 20-point EEAT-R ("GEO Lighthouse") evaluator.
    Each dimension sums 5 concrete sub-signals (0..4 pts each -> 0..20 pts).
    """
    raw = (text or "").strip()
    words = _words(raw)
    sentences = _sentences(raw)
    wc = len(words)
    sc = len(sentences)
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw) if p.strip()]
    avg_sent_len = (wc / sc) if sc > 0 else 0.0

    q_tokens = {w.lower() for w in _words(query or "") if len(w) > 2}
    text_lower = raw.lower()
    q_hit_ratio = (
        sum(1 for t in q_tokens if t in text_lower) / len(q_tokens)
        if q_tokens
        else 0.5
    )

    local_hits = len(_LOCAL_PROOF_RE.findall(raw))
    process_hits = len(_PROCESS_RE.findall(raw))
    license_hits = len(_LICENSE_RE.findall(raw))
    tech_hits = len(_TECH_RE.findall(raw))
    price_hits = len(_PRICE_RE.findall(raw))
    num_hits = len(_NUMBER_RE.findall(raw))
    auth_hits = len(_AUTHORITY_RE.findall(raw))
    contact_hits = len(_CONTACT_NAP_RE.findall(raw))
    hype_hits = len(_HYPE_RE.findall(raw))
    quote_hits = len(_QUOTE_OR_CITE_RE.findall(raw))
    bullet_hits = len(_BULLET_RE.findall(raw))
    heading_hits = len(_HEADING_RE.findall(raw))
    faq_hits = len(_FAQ_OR_Q_RE.findall(raw))
    table_hits = len(_TABLE_OR_COMP_RE.findall(raw))

    # 1. Experience (/20)
    exp_signals = [
        SignalScore(
            "Hyper-Local Proof",
            _cap(min(local_hits, 4) * 1.0),
            4.0,
            f"{local_hits} neighborhood/corridor/local proof marker(s) found." if local_hits else "Add specific neighborhoods, streets, or local service landmarks.",
        ),
        SignalScore(
            "Operational Process Specificity",
            _cap(min(process_hits, 3) * 1.35),
            4.0,
            f"{process_hits} hands-on workflow/dispatch detail(s)." if process_hits else "Describe dispatch windows, inspection steps, or real workflow proof.",
        ),
        SignalScore(
            "Concrete Numbers & Turnaround",
            _cap(min(num_hits, 4) * 1.0),
            4.0,
            f"{num_hits} quantified metric/timeframe detail(s)." if num_hits else "Add concrete response times, counts, or verifiable project metrics.",
        ),
        SignalScore(
            "Customer Proof & Quotes",
            _cap(4.0 if quote_hits >= 2 else (2.5 if quote_hits == 1 else 0.8)),
            4.0,
            "Review or client-quote corroboration present." if quote_hits else "Include verified review themes or attributed client quotes.",
        ),
        SignalScore(
            "Depth & Non-Thin Copy",
            _cap(4.0 if wc >= 60 else (3.0 if wc >= 25 else (2.0 if wc >= 14 else 0.8))),
            4.0,
            f"{wc} words captured." if wc >= 25 else f"Thin copy ({wc} words); expand with first-hand local specifics.",
        ),
    ]

    # 2. Expertise (/20)
    expt_signals = [
        SignalScore(
            "Licensing & Credentials",
            _cap(4.0 if license_hits >= 2 else (2.8 if license_hits == 1 else 0.6)),
            4.0,
            "Licensing, certification, or insured status explicitly stated." if license_hits else "State state license numbers, certifications, or warranties.",
        ),
        SignalScore(
            "Domain & Service Specificity",
            _cap(min(tech_hits, 4) * 1.0 + (1.0 if tech_hits >= 1 else 0.4)),
            4.0,
            f"{tech_hits} specific trade/service term(s) detected." if tech_hits else "Name exact sub-services and technical failure modes solved.",
        ),
        SignalScore(
            "Query Intent Alignment",
            _cap(round(q_hit_ratio * 4.0, 2)),
            4.0,
            f"Matches {round(q_hit_ratio * 100)}% of target query terms." if q_tokens else "Baseline query coverage.",
        ),
        SignalScore(
            "Pricing & Scope Clarity",
            _cap(4.0 if price_hits >= 2 else (2.8 if price_hits == 1 else 0.8)),
            4.0,
            "Upfront pricing, estimate, or scope terms included." if price_hits else "Add upfront pricing ranges or scope expectations.",
        ),
        SignalScore(
            "Direct-Answer / FAQ Coverage",
            _cap(4.0 if faq_hits >= 2 else (2.5 if faq_hits == 1 else 1.0)),
            4.0,
            "Direct question-answering structure detected." if faq_hits else "Add question-led direct-answer blocks for AI Overview extraction.",
        ),
    ]

    # 3. Authoritativeness (/20)
    auth_signals = [
        SignalScore(
            "Track Record & Third-Party Signals",
            _cap(4.0 if auth_hits >= 2 else (2.6 if auth_hits == 1 else 0.8)),
            4.0,
            "Authority or track-record references present." if auth_hits else "Cite years operating, local filings, BBB/trade affiliations, or case records.",
        ),
        SignalScore(
            "Entity & Service Area Anchoring",
            _cap(4.0 if local_hits >= 2 and q_hit_ratio >= 0.5 else (2.4 if local_hits >= 1 else 0.8)),
            4.0,
            "Clear local entity + geographic scope." if local_hits else "Anchor the business entity cleanly to its primary city and county.",
        ),
        SignalScore(
            "Comparison & Decision Structure",
            _cap(4.0 if table_hits >= 2 else (2.6 if table_hits == 1 else 1.0)),
            4.0,
            "Comparison/decision framing present." if table_hits else "Add a concise repair-vs-replace or pricing matrix.",
        ),
        SignalScore(
            "Verifiable Quantification",
            _cap(4.0 if num_hits >= 3 else (2.6 if num_hits >= 1 else 0.8)),
            4.0,
            f"{num_hits} concrete data point(s) anchor claims." if num_hits else "Replace vague adjectives with verifiable counts or ranges.",
        ),
        SignalScore(
            "Credential Corroboration",
            _cap(4.0 if (license_hits >= 1 and process_hits >= 1) else (2.2 if license_hits >= 1 else 1.0)),
            4.0,
            "Credentials backed by concrete service execution." if license_hits else "Pair credentials with verifiable execution standards.",
        ),
    ]

    # 4. Trustworthiness (/20)
    trust_signals = [
        SignalScore(
            "NAP Consistency",
            4.0 if nap_preserved else 0.0,
            4.0,
            "NAP consistency preserved." if nap_preserved else "NAP consistency violated — hard guardrail risk.",
        ),
        SignalScore(
            "Structured Schema Integrity",
            4.0 if schema_preserved else 0.0,
            4.0,
            "Existing JSON-LD / local schema intact." if schema_preserved else "Existing structured schema altered — hard guardrail risk.",
        ),
        SignalScore(
            "Claim Restraint (No Hype)",
            _cap(4.0 if hype_hits == 0 else max(0.0, 4.0 - hype_hits * 2.5)),
            4.0,
            "Zero unverified absolute-guarantee hype detected." if hype_hits == 0 else f"{hype_hits} risky hype/absolute-guarantee phrase(s) flagged.",
        ),
        SignalScore(
            "Contact & Availability Clarity",
            _cap(4.0 if contact_hits >= 2 else (2.8 if contact_hits == 1 else 1.2)),
            4.0,
            "Clear contact, hours, or booking cues." if contact_hits else "Include clear direct booking/phone/hours cues.",
        ),
        SignalScore(
            "Transparent Terms & Evidence",
            _cap(4.0 if (price_hits >= 1 or quote_hits >= 1) else 1.4),
            4.0,
            "Transparent pricing or third-party review cues present." if (price_hits or quote_hits) else "Add transparent fee/estimate terms or verified review proof.",
        ),
    ]

    # 5. Readability (/20)
    sent_score = 4.0 if 10 <= avg_sent_len <= 24 else (3.0 if 6 <= avg_sent_len <= 32 else 1.6)
    para_score = 4.0 if len(paragraphs) >= 2 or wc <= 80 else 2.2
    read_signals = [
        SignalScore(
            "Sentence Length Clarity",
            _cap(sent_score),
            4.0,
            f"Average sentence length is {avg_sent_len:.1f} words.",
        ),
        SignalScore(
            "Heading & Section Structure",
            _cap(4.0 if heading_hits >= 2 else (2.8 if heading_hits == 1 else 1.8)),
            4.0,
            "Clear headings or question headers aid scanning." if heading_hits else "Add concise H2/H3 or question headers.",
        ),
        SignalScore(
            "Bullet / List Scannability",
            _cap(4.0 if bullet_hits >= 2 else (2.6 if bullet_hits == 1 else 1.8)),
            4.0,
            "Structured bullets improve extraction." if bullet_hits else "Use compact bullet lists for key services or specs.",
        ),
        SignalScore(
            "Paragraph Balance",
            _cap(para_score),
            4.0,
            f"{len(paragraphs)} paragraph block(s) for {wc} words.",
        ),
        SignalScore(
            "Direct Summary Presence",
            _cap(4.0 if (wc >= 15 and (q_hit_ratio >= 0.4 or process_hits >= 1)) else 2.0),
            4.0,
            "Opening block answers core local intent directly." if wc >= 15 else "Lead with a crisp 2-sentence direct answer.",
        ),
    ]

    def _dim_total(sigs: List[SignalScore]) -> float:
        return round(min(20.0, sum(s.score for s in sigs)), 2)

    exp = _dim_total(exp_signals)
    expt = _dim_total(expt_signals)
    auth = _dim_total(auth_signals)
    trust = _dim_total(trust_signals)
    read = _dim_total(read_signals)
    overall = round(exp + expt + auth + trust + read, 2)

    all_signals = {
        "experience": [asdict(s) for s in exp_signals],
        "expertise": [asdict(s) for s in expt_signals],
        "authoritativeness": [asdict(s) for s in auth_signals],
        "trustworthiness": [asdict(s) for s in trust_signals],
        "readability": [asdict(s) for s in read_signals],
    }

    # Surface the 3 lowest-scoring signals as concrete improvement suggestions
    flat = [
        (s.score / s.max_score, dim, s)
        for dim, sigs in [
            ("Experience", exp_signals),
            ("Expertise", expt_signals),
            ("Authoritativeness", auth_signals),
            ("Trustworthiness", trust_signals),
            ("Readability", read_signals),
        ]
        for s in sigs
        if s.score < s.max_score * 0.75
    ]
    flat.sort(key=lambda item: item[0])
    suggestions = [f"[{dim}] {sig.name}: {sig.explanation}" for _, dim, sig in flat[:4]]

    return EeatrReport(
        experience=exp,
        expertise=expt,
        authoritativeness=auth,
        trustworthiness=trust,
        readability=read,
        overall_score=overall,
        normalized_overall=round(overall / 100.0, 4),
        word_count=wc,
        sentence_count=sc,
        signals=all_signals,
        suggestions=suggestions,
    )


def compare_eeatr(
    pre_text: str,
    post_text: str,
    query: Optional[str] = None,
    nap_preserved: bool = True,
    schema_preserved: bool = True,
) -> Dict[str, Any]:
    pre = score_eeatr(pre_text, query=query, nap_preserved=True, schema_preserved=True)
    post = score_eeatr(post_text, query=query, nap_preserved=nap_preserved, schema_preserved=schema_preserved)
    deltas = {
        "experience": round(post.experience - pre.experience, 2),
        "expertise": round(post.expertise - pre.expertise, 2),
        "authoritativeness": round(post.authoritativeness - pre.authoritativeness, 2),
        "trustworthiness": round(post.trustworthiness - pre.trustworthiness, 2),
        "readability": round(post.readability - pre.readability, 2),
        "overall_score": round(post.overall_score - pre.overall_score, 2),
        "normalized_delta": round(post.normalized_overall - pre.normalized_overall, 4),
    }
    truncation_ratio = (
        round((pre.word_count - post.word_count) / pre.word_count, 4)
        if pre.word_count > 0
        else 0.0
    )
    return {
        "pre": pre.to_dict(),
        "post": post.to_dict(),
        "deltas": deltas,
        "pre_word_count": pre.word_count,
        "post_word_count": post.word_count,
        "truncation_ratio": truncation_ratio,
    }


def compute_deficit_priors(
    report: EeatrReport,
    arm_keys: Optional[Sequence[str]] = None,
) -> Dict[str, float]:
    """
    Agent2UCB Algorithm 1 Line 1 (per-item offline prior mu_bar_agt_k):
    Maps a page's specific EEAT-R deficits (1 - dim/20) to warm-start arm priors
    so cold-start exploration targets what this specific page actually lacks.
    """
    deficits = {
        "experience": max(0.0, 1.0 - report.experience / 20.0),
        "expertise": max(0.0, 1.0 - report.expertise / 20.0),
        "authoritativeness": max(0.0, 1.0 - report.authoritativeness / 20.0),
        "trustworthiness": max(0.0, 1.0 - report.trustworthiness / 20.0),
        "readability": max(0.0, 1.0 - report.readability / 20.0),
    }

    arm_weights: Dict[str, Dict[str, float]] = {
        "l1_gbp_service_sync": {"experience": 0.35, "expertise": 0.35, "authoritativeness": 0.30},
        "l1_review_resp_seed": {"experience": 0.45, "trustworthiness": 0.40, "authoritativeness": 0.15},
        "l1_local_schema_price": {"trustworthiness": 0.45, "expertise": 0.35, "authoritativeness": 0.20},
        "l2_proof_of_presence": {"experience": 0.55, "authoritativeness": 0.25, "trustworthiness": 0.20},
        "l2_direct_answer_blocks": {"readability": 0.55, "expertise": 0.35, "experience": 0.10},
        "l2_stats_quote_inject": {"authoritativeness": 0.50, "trustworthiness": 0.30, "experience": 0.20},
        "l2_comparison_matrix": {"expertise": 0.40, "readability": 0.35, "authoritativeness": 0.25},
        "l2_authoritative": {"authoritativeness": 0.55, "expertise": 0.35, "trustworthiness": 0.10},
        "l3_citation_alignment": {"trustworthiness": 0.50, "authoritativeness": 0.50},
        "l3_review_topic_prompt": {"experience": 0.40, "trustworthiness": 0.40, "authoritativeness": 0.20},
    }

    keys = list(arm_keys) if arm_keys is not None else list(arm_weights.keys())
    priors: Dict[str, float] = {}
    for k in keys:
        weights = arm_weights.get(k)
        if not weights:
            priors[k] = 0.15
            continue
        raw_deficit = sum(deficits[dim] * w for dim, w in weights.items())
        # Scale cleanly to realistic prior reward lift range [0.05, 0.45]
        priors[k] = round(0.05 + 0.40 * raw_deficit, 4)
    return priors


def compare_urls_eeatr(
    query: str,
    target_label: str,
    target_text: str,
    target_geo_rate: Optional[float] = None,
    competitors: Optional[Sequence[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Agent2UCB Fig. 3 style side-by-side GEO + EEAT-R comparison table:
    Target URL vs. local rivals from the same 5G scan, plus deficit-driven arm priors.
    """
    target_report = score_eeatr(target_text, query=query)
    deficit_priors = compute_deficit_priors(target_report)
    ranked_priors = sorted(
        [{"arm_key": k, "agent_prior": v} for k, v in deficit_priors.items()],
        key=lambda x: x["agent_prior"],
        reverse=True,
    )

    rows: List[Dict[str, Any]] = [
        {
            "label": target_label,
            "is_target": True,
            "geo_cite_rate": target_geo_rate,
            "experience": target_report.experience,
            "expertise": target_report.expertise,
            "authoritativeness": target_report.authoritativeness,
            "trustworthiness": target_report.trustworthiness,
            "readability": target_report.readability,
            "overall_score": target_report.overall_score,
            "word_count": target_report.word_count,
        }
    ]

    for idx, comp in enumerate(competitors or []):
        c_text = str(comp.get("text") or "").strip()
        if not c_text:
            continue
        c_rep = score_eeatr(c_text, query=query)
        rows.append(
            {
                "label": str(comp.get("label") or comp.get("url") or f"Rival {idx + 1}"),
                "is_target": False,
                "geo_cite_rate": comp.get("geo_cite_rate"),
                "experience": c_rep.experience,
                "expertise": c_rep.expertise,
                "authoritativeness": c_rep.authoritativeness,
                "trustworthiness": c_rep.trustworthiness,
                "readability": c_rep.readability,
                "overall_score": c_rep.overall_score,
                "word_count": c_rep.word_count,
            }
        )

    # Identify biggest dimension gap vs. top competitor if competitors provided
    rival_rows = [r for r in rows if not r["is_target"]]
    gaps: List[Dict[str, Any]] = []
    if rival_rows:
        for dim in ("experience", "expertise", "authoritativeness", "trustworthiness", "readability"):
            best_rival = max(r[dim] for r in rival_rows)
            delta = round(getattr(target_report, dim) - best_rival, 2)
            gaps.append({"dimension": dim, "target": getattr(target_report, dim), "top_rival": best_rival, "gap": delta})
        gaps.sort(key=lambda g: g["gap"])

    return {
        "query": query,
        "comparison_table": rows,
        "target_report": target_report.to_dict(),
        "rival_gaps": gaps,
        "deficit_priors": ranked_priors,
    }
