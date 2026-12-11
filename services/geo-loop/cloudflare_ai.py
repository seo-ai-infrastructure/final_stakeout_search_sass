"""
Stakeout GEO - Cloudflare Workers AI client for Fast Loop
Runs chunked late-interaction MaxSim (BGE-M3) + cross-encoder BGE Reranker via Workers AI.
"""
from __future__ import annotations

import logging
import os
import re
from typing import List, Tuple

import httpx

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

logger = logging.getLogger(__name__)

MAX_DOC_CHUNKS = 12
MAX_QUERY_CLAUSES = 6


def _credentials() -> Tuple[str, str]:
    account_id = os.getenv("CF_ACCOUNT_ID", "").strip() or os.getenv("R2_ACCOUNT_ID", "").strip()
    api_token = os.getenv("CF_API_TOKEN", "").strip()
    return account_id, api_token


def _ai_base(account_id: str) -> str:
    return f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run"


def _headers(api_token: str) -> dict:
    return {
        "Authorization": f"Bearer {api_token}",
        "Content-Type": "application/json",
    }


def _strict_mode() -> bool:
    return os.getenv("STAKEOUT_STRICT_AI", "").strip().lower() in ("1", "true", "yes")


def ai_credentials_configured() -> bool:
    account_id, api_token = _credentials()
    return bool(account_id and api_token)


def chunk_text(text: str, max_words: int = 45, overlap: int = 10, max_chunks: int = MAX_DOC_CHUNKS) -> List[str]:
    """
    Split a page or GBP rewrite into overlapping passage chunks so late-interaction
    MaxSim matches specific local proof blocks instead of averaging an entire page
    into a single dense vector.
    """
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return [""]

    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", cleaned) if s.strip()]
    chunks: List[str] = []
    current_words: List[str] = []

    for sent in sentences:
        words = sent.split()
        if len(current_words) + len(words) <= max_words:
            current_words.extend(words)
        else:
            if current_words:
                chunks.append(" ".join(current_words))
                tail = current_words[-overlap:] if overlap > 0 else []
            else:
                tail = []
            # If a single sentence exceeds max_words, slice it with overlap
            if len(words) > max_words:
                step = max(max_words - overlap, 1)
                for idx in range(0, len(words), step):
                    piece = words[idx : idx + max_words]
                    if piece:
                        chunks.append(" ".join(piece))
                current_words = []
            else:
                current_words = tail + words

    if current_words:
        chunks.append(" ".join(current_words))

    return chunks[:max_chunks] or [cleaned]


def split_query_clauses(query: str, max_clauses: int = MAX_QUERY_CLAUSES) -> List[str]:
    """
    Build query-side units for ColBERT-style late interaction: the full query plus
    meaningful bigrams / non-stopword terms so both exact intent and local modifiers
    contribute to MaxSim.
    """
    cleaned = re.sub(r"\s+", " ", (query or "").strip())
    if not cleaned:
        return [""]

    clauses = [cleaned]
    words = [w for w in re.findall(r"[A-Za-z0-9#$-]+", cleaned) if len(w) > 1]
    if len(words) >= 3:
        for i in range(len(words) - 1):
            bigram = f"{words[i]} {words[i + 1]}"
            if bigram.lower() != cleaned.lower() and bigram not in clauses:
                clauses.append(bigram)
                if len(clauses) >= max_clauses:
                    break
    return clauses[:max_clauses]


def embed_bge_m3(texts: List[str]) -> List[List[float]]:
    """Get BGE-M3 embeddings from Workers AI."""
    if not texts:
        return []

    account_id, api_token = _credentials()
    if not account_id or not api_token:
        if _strict_mode():
            raise RuntimeError(
                "CF_ACCOUNT_ID and CF_API_TOKEN are required when STAKEOUT_STRICT_AI is enabled."
            )
        logger.warning(
            "CF_ACCOUNT_ID/CF_API_TOKEN not set; returning stub BGE-M3 embeddings (not safe for production)."
        )
        return [[0.1] * 1024 for _ in texts]

    payload = {"text": texts}
    with httpx.Client(timeout=30) as client:
        r = client.post(
            f"{_ai_base(account_id)}/@cf/baai/bge-m3",
            headers=_headers(api_token),
            json=payload,
        )
        r.raise_for_status()
        data = r.json()
        return data["result"]["data"]


def maxsim_score(query_emb: List[float], doc_emb: List[float]) -> float:
    """Cosine similarity between two dense vectors."""
    if not query_emb or not doc_emb:
        return 0.0
    denom = (
        (sum(a * a for a in query_emb) ** 0.5)
        * (sum(b * b for b in doc_emb) ** 0.5)
        + 1e-8
    )
    return sum(a * b for a, b in zip(query_emb, doc_emb)) / denom


def late_interaction_maxsim(
    query_embs: List[List[float]],
    doc_embs: List[List[float]],
) -> float:
    """
    ColBERT-style late-interaction MaxSim over multi-vector chunk embeddings:
        MaxSim(Q, D) = (1 / |Q|) * sum_{q in Q} max_{d in D} cos(q, d)
    """
    if not query_embs or not doc_embs:
        return 0.0
    total = 0.0
    for q_vec in query_embs:
        best = max(maxsim_score(q_vec, d_vec) for d_vec in doc_embs)
        total += best
    return total / len(query_embs)


def _parse_rerank_scores(data: dict, num_docs: int) -> List[float]:
    """
    Parse Workers AI @cf/baai/bge-reranker-base response back into input document order.
    Cloudflare returns result.response sorted descending by score with an `id` field
    corresponding to the original context index.
    """
    scores = data.get("result", {}).get("response", [])
    if isinstance(scores, list) and scores and isinstance(scores[0], dict):
        if all("id" in item for item in scores):
            ordered = [0.0] * num_docs
            for item in scores:
                idx = item["id"]
                if isinstance(idx, int) and 0 <= idx < num_docs:
                    ordered[idx] = float(item.get("score", 0.0))
            return ordered
        return [float(item.get("score", 0.0)) for item in scores]
    return [0.5] * num_docs


def rerank_bge(query: str, documents: List[str]) -> List[float]:
    """BGE Reranker scores via Workers AI, aligned to input `documents` order."""
    if not documents:
        return []

    account_id, api_token = _credentials()
    if not account_id or not api_token:
        if _strict_mode():
            raise RuntimeError(
                "CF_ACCOUNT_ID and CF_API_TOKEN are required when STAKEOUT_STRICT_AI is enabled."
            )
        logger.warning(
            "CF_ACCOUNT_ID/CF_API_TOKEN not set; returning stub BGE reranker scores (not safe for production)."
        )
        return [0.5 for _ in documents]

    payload = {
        "query": query,
        "contexts": [{"text": d} for d in documents],
    }
    with httpx.Client(timeout=30) as client:
        r = client.post(
            f"{_ai_base(account_id)}/@cf/baai/bge-reranker-base",
            headers=_headers(api_token),
            json=payload,
        )
        r.raise_for_status()
        return _parse_rerank_scores(r.json(), len(documents))


def score_candidates(
    query: str,
    pre_text: str,
    post_texts: List[str],
) -> List[Tuple[float, float, float, float]]:
    """
    Batch-score multiple candidate rewrites against a single query and pre_text
    using chunked late-interaction MaxSim (BGE-M3) + cross-encoder BGE Reranker.
    Returns a list of (pre_maxsim, post_maxsim, pre_reranker, post_reranker) tuples.
    """
    if not post_texts:
        return []

    q_clauses = split_query_clauses(query)
    pre_chunks = chunk_text(pre_text)
    post_chunk_lists = [chunk_text(t) for t in post_texts]

    flat_texts: List[str] = [*q_clauses, *pre_chunks]
    for chunks in post_chunk_lists:
        flat_texts.extend(chunks)

    embs = embed_bge_m3(flat_texts)

    cursor = 0
    q_embs = embs[cursor : cursor + len(q_clauses)]
    cursor += len(q_clauses)

    pre_embs = embs[cursor : cursor + len(pre_chunks)]
    cursor += len(pre_chunks)

    pre_maxsim = late_interaction_maxsim(q_embs, pre_embs)

    rerank_scores = rerank_bge(query, [pre_text, *post_texts])
    pre_reranker = rerank_scores[0] if rerank_scores else 0.5

    results: List[Tuple[float, float, float, float]] = []
    for idx, chunks in enumerate(post_chunk_lists):
        post_embs = embs[cursor : cursor + len(chunks)]
        cursor += len(chunks)
        post_maxsim = late_interaction_maxsim(q_embs, post_embs)
        post_reranker = rerank_scores[1 + idx] if len(rerank_scores) > 1 + idx else 0.5
        results.append((pre_maxsim, post_maxsim, pre_reranker, post_reranker))
    return results


def score_pair(
    query: str,
    pre_text: str,
    post_text: str,
) -> Tuple[float, float, float, float]:
    """
    Returns (pre_maxsim, post_maxsim, pre_reranker, post_reranker).
    """
    return score_candidates(query, pre_text, [post_text])[0]
