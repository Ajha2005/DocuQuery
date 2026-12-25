# 📄 DocuQuery

**Ask your PDFs questions in plain English — get grounded answers with page-level citations.**

DocuQuery is a Retrieval-Augmented Generation (RAG) application that lets you upload a PDF and query its contents using natural language. Answers are generated *only* from the document's actual content, never from the model's general knowledge — and every answer comes with a citation pointing back to the exact page it came from.

> Upload a PDF, ask it a question, and watch it answer using only what's actually in the document — with proof.

---

🔗 **Live demo:** [docu-query-blond.vercel.app](https://docu-query-blond.vercel.app)

## Why I built this

This is one half of a two-project portfolio designed to demonstrate end-to-end ML engineering across both structured and unstructured data:

- **[FinSight](https://github.com/Ajha2005/finsight)** — ML on structured data (transaction categorization, anomaly detection)
- **DocuQuery** (this project) — RAG on unstructured data (PDF retrieval + LLM generation)

Together they cover the two dominant data shapes in real-world ML systems, and the engineering discipline needed for each: schema design and feature engineering on one side, embeddings and retrieval pipelines on the other.

---
<img width="1243" height="348" alt="image" src="https://github.com/user-attachments/assets/9930f33e-3a6a-4fc6-9832-024c617d0983" />

---
## Features

✔ Citations open the cited page and mark the closest passage
✔ Optional background processing with Redis + RQ
✔ Semantic search with PostgreSQL + pgvector
✔ Local embeddings with ONNX Runtime (no embedding API cost, no PyTorch)
✔ Grounded LLM responses with page-level citations
✔ Conditional LLM invocation to reduce hallucinations and inference costs
✔ REST API with automatic OpenAPI documentation
✔ Automated unit and integration tests
✔ GitHub Actions CI pipeline
✔ Dockerized deployment

---

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| API | FastAPI | Async-friendly, automatic OpenAPI docs, dependency injection for clean DB sessions |
| Database | PostgreSQL + pgvector | Vector similarity search *inside* SQL — no separate vector DB needed |
| Embeddings | `all-MiniLM-L6-v2` on ONNX Runtime | Runs locally, free, 384-dim vectors, small enough for a serverless function |
| LLM | Groq API (`openai/gpt-oss-20b`) | Free tier, fast inference, swappable via one config variable |
| Testing | pytest | Unit + integration tests, real Postgres service container in CI |
| CI/CD | GitHub Actions | Lint → test (against real pgvector) → build, on every push |
| Deployment | Vercel + Neon | The API runs as one function, the page is served from the CDN, Neon hosts Postgres + pgvector |
| Frontend | Plain HTML/CSS/JS + pdf.js | No build step — shows the PDF beside the answers |
| Job Queue (optional) | RQ + Redis | For hosts with long-running processes: uploads return instantly and a worker does the rest |


---
## How it works

1. **Upload** — text is extracted page by page (PyMuPDF), split into overlapping word-based chunks, embedded locally, and stored in Postgres. On Vercel this happens inside the upload request; with `REDIS_URL` set, the upload is queued and a worker does it. Vercel rejects requests over 4.5 MB, so for larger PDFs the browser extracts the text and sends only that.
2. **Query** — your question is embedded the same way, and pgvector finds the most semantically similar chunks *within that specific document* using cosine distance, computed directly in SQL.
3. **Generate** — the retrieved chunks are inserted into a prompt that explicitly instructs the model not to use outside knowledge, then sent to Groq at low temperature for a grounded, low-hallucination answer.
4. **Cite** — the model cites a page after each claim. Choosing a citation opens that page and marks the sentence that shares the most distinctive words with the claim. The PDF itself is kept only in your browser.

---
## Engineering Decisions

- **Chunking uses overlapping windows, not hard cuts.** If a sentence carrying key information gets split exactly at a chunk boundary, its embedding can lose meaning. Overlap lets context bleed across the boundary.
- **Documents and chunks are separate tables (one-to-many)**, not one denormalized blob — this keeps page-level citation accurate and lets each chunk carry its own embedding independently.
- **Queries are scoped to a single `document_id`.** Without this, a question about Document A could retrieve and answer using chunks from Document B — technically grounded, but grounded in the wrong document.
- **If retrieval finds nothing relevant, the LLM is never called.** This is both a cost optimization and a hallucination guard — an honest "I don't have enough information" beats a confident, made-up answer.
- **The embedding model is cached in memory (`lru_cache`)**, loaded once per process rather than per request — loading from disk takes real time and shouldn't happen on every query.
- **The LLM provider/model name lives in one config variable.** This paid off directly: midway through building, Groq deprecated the original model (`llama3-8b-8192`) entirely. Swapping to the new recommended model (`openai/gpt-oss-20b`) took one line, not a refactor.
- **PDF processing can run in the request or in a worker.** The first version always used RQ + Redis, which needs a process that never stops. Serverless hosts don't have one, so the same pipeline now also runs inside the request, which may take up to 300 seconds on Vercel. Setting `REDIS_URL` brings the queue back.
- **ONNX Runtime instead of PyTorch.** sentence-transformers pulls in PyTorch, which is too large for a standard Vercel function. The quantized ONNX build of the same model is 23 MB and is included in `app/ml/`.
- **CI runs tests against a real Postgres + pgvector service container**, not a mock — catching real SQL/vector issues, not just Python logic errors.

---

## Known simplifications (and what I'd change for "real" production)

- No authentication — anyone with the URL can upload, query, and list the names of uploaded documents through the API. Would add auth before any real multi-user use.
- Token counts are approximated by word count, not a real tokenizer — good enough for a portfolio project, not for cost-accurate production billing.
- CORS is wide open (`allow_origins=["*"]`) so the API can be called from any origin — the web app itself no longer needs this.

---

## Deploying on Vercel

1. [Import the repository](https://vercel.com/new) into Vercel. It detects FastAPI; leave the build settings alone.
2. Add the environment variable `GROQ_API_KEY`, from [console.groq.com/keys](https://console.groq.com/keys).
3. In the project's **Storage** tab, add a **Neon** Postgres database and connect it. This sets `DATABASE_URL`. The tables and the pgvector extension are created on first use.
4. Redeploy, so the new variables take effect. `/health` lists any setting that is still missing.

---
## Running it locally

```bash
git clone https://github.com/Ajha2005/DocuQuery
cd DocuQuery

cp .env.example .env
# then fill in your own GROQ_API_KEY in .env

docker compose up -d db    # starts Postgres + pgvector on port 5433
python -m venv venv
source venv/bin/activate
pip install -r requirements-dev.txt

python -m uvicorn app.main:app --reload
```

Then open `http://localhost:8000` in your browser.

To use the job queue as well, install `requirements-queue.txt`, run `docker compose up -d`, set `REDIS_URL` in `.env`, and start `python worker.py` beside the app.

## Running the tests

```bash
python -m pytest -v
```

---
