"""
Local embeddings with all-MiniLM-L6-v2, run through ONNX Runtime.

Why not sentence-transformers: it pulls in PyTorch, which is far larger than
the 500 MB a Vercel function may hold. This is the same model and the same three
steps (tokenize, mean-pool, normalize) without that dependency.
"""

from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_DIR = Path(__file__).resolve().parent.parent / "ml" / "all-MiniLM-L6-v2"
MAX_TOKENS = 256  # the model's own limit; longer text is truncated
BATCH_SIZE = 16


@lru_cache(maxsize=1)
def get_embedding_model() -> tuple[Tokenizer, ort.InferenceSession]:
    """Loads the tokenizer and model once per process, then reuses them."""
    tokenizer = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=MAX_TOKENS)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
    session = ort.InferenceSession(
        str(MODEL_DIR / "model.onnx"), providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def embed_texts(texts: list[str]) -> list[list[float]]:
    """
    Generates one 384-dim vector per text (matches Chunk.embedding).

    Texts are embedded in small batches: faster than one at a time, without
    holding a whole document's worth of activations in memory.
    """
    tokenizer, session = get_embedding_model()
    vectors: list[list[float]] = []

    for start in range(0, len(texts), BATCH_SIZE):
        encoded = tokenizer.encode_batch(texts[start:start + BATCH_SIZE])
        ids = np.array([e.ids for e in encoded], dtype=np.int64)
        mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)

        hidden = session.run(
            None,
            {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)},
        )[0]

        # Mean of the real tokens only, ignoring padding, then unit length.
        weights = mask[..., None].astype(np.float32)
        pooled = (hidden * weights).sum(axis=1) / weights.sum(axis=1)
        pooled /= np.linalg.norm(pooled, axis=1, keepdims=True)
        vectors.extend(pooled.tolist())

    return vectors


def embed_text(text: str) -> list[float]:
    """Generates a single embedding vector for one piece of text."""
    return embed_texts([text])[0]
