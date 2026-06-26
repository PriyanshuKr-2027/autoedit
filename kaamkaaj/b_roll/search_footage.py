"""search_footage.py

Args:
    indexJsonPath   - path to the index JSON built by build_footage_index.py
    query           - free-text search query (quoted string)
    [--topK N]      - number of results to return (default: 5)

Hybrid scoring
──────────────
  score = α * text_score + (1 - α) * clip_score

  text_score  — TF-IDF–style keyword overlap between query and chunk transcript
                (no external model needed: pure token math)
  clip_score  — cosine similarity between the CLIP text encoding of the query
                and the stored per-chunk image embeddings

  α = 0.5 by default (equal weight)

Output (stdout, JSON)
─────────────────────
{
  "results": [
    {
      "start": float,
      "end":   float,
      "transcript":    str,
      "visualCaption": str,
      "score":         float   // 0–1, higher is more relevant
    },
    ...
  ]
}
"""

import json
import math
import sys


# ── arg parsing ────────────────────────────────────────────────────────────────

def parse_args():
    if len(sys.argv) < 3:
        raise SystemExit(
            "Usage: search_footage.py <indexJsonPath> <query> [--topK N] [--alpha A]"
        )
    args = {
        "index_path": sys.argv[1],
        "query":      sys.argv[2],
        "top_k":      5,
        "alpha":      0.5,
    }
    i = 3
    while i < len(sys.argv):
        if sys.argv[i] == "--topK" and i + 1 < len(sys.argv):
            args["top_k"] = int(sys.argv[i + 1]); i += 2
        elif sys.argv[i] == "--alpha" and i + 1 < len(sys.argv):
            args["alpha"] = float(sys.argv[i + 1]); i += 2
        else:
            i += 1
    return args


# ── text scoring (TF-IDF keyword overlap) ─────────────────────────────────────

_STOPWORDS = {
    "a","an","the","and","or","but","in","on","at","to","of","for","is",
    "was","are","were","be","been","being","have","has","had","do","does",
    "did","will","would","could","should","may","might","shall","it","its",
    "i","me","my","we","our","you","your","he","she","they","them","their",
    "this","that","with","from","by","as","if","so","not","no","up","out",
    "what","how","when","where","who","which",
}

def _tokenize(text):
    """Lowercase, strip punctuation, remove stopwords."""
    import re
    tokens = re.findall(r"[a-z0-9']+", text.lower())
    return [t for t in tokens if t not in _STOPWORDS and len(t) > 1]


def _idf(term, doc_token_sets):
    """Inverse document frequency over the corpus of chunks."""
    n_docs = len(doc_token_sets)
    df = sum(1 for s in doc_token_sets if term in s)
    return math.log((n_docs + 1) / (df + 1)) + 1.0  # smoothed


def compute_text_scores(query, transcripts):
    """Return a list of TF-IDF overlap scores (0–1) for each transcript."""
    q_tokens = _tokenize(query)
    if not q_tokens:
        return [0.0] * len(transcripts)

    doc_tokens = [_tokenize(t) for t in transcripts]
    doc_sets   = [set(d) for d in doc_tokens]

    # IDF over all docs
    idf_map = {t: _idf(t, doc_sets) for t in set(q_tokens)}

    scores = []
    for tokens, token_set in zip(doc_tokens, doc_sets):
        if not tokens:
            scores.append(0.0)
            continue
        # TF for each query term in this doc
        tf_map = {}
        for t in tokens:
            tf_map[t] = tf_map.get(t, 0) + 1
        doc_len = len(tokens)
        score = sum(
            (tf_map.get(qt, 0) / doc_len) * idf_map.get(qt, 0)
            for qt in set(q_tokens)
        )
        scores.append(score)

    # Normalise to [0, 1]
    max_s = max(scores) if scores else 0
    if max_s > 0:
        scores = [s / max_s for s in scores]
    return scores


# ── CLIP text-to-image similarity ─────────────────────────────────────────────

def compute_clip_scores(query, chunks):
    """
    Encode the query with CLIP's text encoder, then compute cosine similarity
    against each chunk's stored (L2-normalised) image embedding.
    Returns a list of similarity scores (0–1); falls back to 0 for missing embeddings.
    """
    # Only import CLIP if at least one chunk has an embedding
    has_embeddings = any(c.get("clipEmbedding") for c in chunks)
    if not has_embeddings:
        return [0.0] * len(chunks)

    import clip
    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model, _ = clip.load("ViT-B/32", device=device)

    with torch.no_grad():
        text_tokens = clip.tokenize([query], truncate=True).to(device)
        text_emb = model.encode_text(text_tokens)
        text_emb = text_emb / text_emb.norm(dim=-1, keepdim=True)  # (1, 512)

    scores = []
    for chunk in chunks:
        emb = chunk.get("clipEmbedding")
        if not emb:
            scores.append(0.0)
            continue
        img_tensor = torch.tensor(emb, dtype=torch.float32, device=device).unsqueeze(0)
        # already L2-normalised at index build time
        cos_sim = (text_emb @ img_tensor.T).item()
        # cos_sim ∈ [-1, 1] → shift to [0, 1]
        scores.append((cos_sim + 1.0) / 2.0)

    return scores


# ── main ───────────────────────────────────────────────────────────────────────

def main():
    args = parse_args()

    with open(args["index_path"], "r", encoding="utf-8") as fh:
        index = json.load(fh)

    chunks = index.get("chunks", [])
    if not chunks:
        print(json.dumps({"results": []}))
        return

    query  = args["query"]
    top_k  = args["top_k"]
    alpha  = args["alpha"]

    transcripts = [c.get("transcript", "") for c in chunks]

    # ── score ──────────────────────────────────────────────────────────────────
    text_scores = compute_text_scores(query, transcripts)
    clip_scores = compute_clip_scores(query, chunks)

    combined = [
        alpha * ts + (1.0 - alpha) * cs
        for ts, cs in zip(text_scores, clip_scores)
    ]

    # ── rank + format ──────────────────────────────────────────────────────────
    ranked = sorted(
        range(len(chunks)),
        key=lambda i: combined[i],
        reverse=True,
    )

    results = []
    for i in ranked[:top_k]:
        c = chunks[i]
        results.append({
            "start":         c.get("start", 0),
            "end":           c.get("end",   0),
            "transcript":    c.get("transcript",    ""),
            "visualCaption": c.get("visualCaption", ""),
            "score":         round(combined[i], 4),
        })

    print(json.dumps({"results": results}))


if __name__ == "__main__":
    main()
