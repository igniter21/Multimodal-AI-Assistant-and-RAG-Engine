# Multimodal AI Assistant and RAG Engine

An **offline, privacy-first AI assistant** that orchestrates four local models (text LLM, vision LLM, embedding model, speech-to-text) behind a FastAPI backend and a Next.js frontend. It answers questions over your own documents with citations, accepts voice input, and includes an **AR tutoring mode** that reads the world through a live camera.

Everything runs on your own machine, including on a **4 GB VRAM GPU**. No data leaves your device.

---

## Highlights

- **4 local models, 1 system:** text LLM, vision LLM (VLM), embedding model (`nomic-embed-text-v1.5`) and speech-to-text (Whisper via `faster-whisper`)
- **7-endpoint FastAPI backend** and a Next.js frontend (~3,300 lines of code)
- **Hybrid PDF parsing** with automatic OCR fallback for scanned pages
- **MMR retrieval** for relevant and non-redundant context
- **Streaming answers (SSE)** with per-chunk source citations
- **Voice Q&A** through faster-whisper
- **AR tutoring mode** with a live camera OCR + vision pipeline
- **Runs on 4 GB VRAM** through deliberate memory engineering

---

## Architecture

```
                    ┌────────────────────────────┐
                    │      Next.js Frontend      │
                    │  chat · voice · AR camera  │
                    └─────────────┬──────────────┘
                                  │  REST + SSE
                    ┌─────────────▼──────────────┐
                    │      FastAPI Backend       │
                    │        (7 endpoints)       │
                    └──┬─────────┬─────────┬─────┘
                       │         │         │
          ┌────────────▼─┐  ┌────▼─────┐  ┌▼─────────────┐
          │  RAG Engine  │  │  Voice   │  │  AR Tutor    │
          │  ChromaDB    │  │  faster- │  │  OCR + VLM   │
          │  + MMR       │  │  whisper │  │  pipeline    │
          └──────┬───────┘  └──────────┘  └──────────────┘
                 │
        ┌────────▼────────┐
        │ Text LLM (GPU)  │
        └─────────────────┘
```

<!-- TODO: replace with a proper diagram image if you have one -->

---

## How it works

### 1. RAG pipeline (document Q&A)

**Indexing (runs once per upload)**

1. **Hybrid PDF parsing:** text is extracted directly. If a page yields fewer than **50 characters**, it is treated as scanned: the page is rendered at **150 DPI** and read with **EasyOCR**.
2. **Chunking:** **1,500 characters** per chunk with **300 characters of overlap**, so context is not lost at chunk boundaries.
3. **Embedding:** each chunk is embedded with **`nomic-embed-text-v1.5`**.
4. **Storage:** vectors are stored in **ChromaDB**.

**Querying (runs on every question)**

1. The question is embedded and the **40 most similar chunks** are fetched from ChromaDB.
2. **MMR (Maximal Marginal Relevance)** selects the **top 15** of those 40 with **lambda = 0.65**. It balances relevance to the question against similarity to chunks already chosen, so the LLM receives broad coverage rather than near-duplicate passages.
3. The text LLM generates the answer, **streamed over SSE**, with **source citations for each chunk** used.

### 2. AR tutoring mode

A live camera pipeline that lets the assistant read and explain what it sees:

1. **3-stage OCR preprocessing** to handle real-world camera frames:
   - **Bilateral filtering:** removes noise while preserving text edges
   - **CLAHE:** local contrast enhancement
   - **Adaptive binarization:** copes with uneven lighting
2. **IoU-based box merging:** overlapping text detections are merged using Intersection over Union.
3. **VLM scene description:** the vision model describes the scene, and that description is fed into the RAG context so answers are grounded in both what the camera sees and your documents.

### 3. Voice Q&A

Speech is transcribed locally with **faster-whisper** (audio uploads are limited to **15 MB**), then passed into the same RAG pipeline as a typed question.

### 4. Session isolation

- Each notebook is stored in its own **UUID-scoped directory**.
- Re-indexing uses an **atomic swap**, so a failed re-index never corrupts a working index.

---

## Engineering for a 4 GB VRAM GPU

Fitting four models on a small GPU required several deliberate decisions:

| Challenge | Solution |
|---|---|
| EasyOCR's VGG-16 model is memory-heavy | Patched it to **skip ~402 MB of fully connected weights** that are not needed for text recognition |
| cuDNN DLL conflicts between libraries | **Enforced a strict import order** |
| Too many models competing for VRAM | **Whisper and OCR run on CPU (int8)**; the **LLM stays on GPU** |

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python, FastAPI, Server-Sent Events |
| Frontend | Next.js, React |
| Vector store | ChromaDB |
| Embeddings | `nomic-embed-text-v1.5` |
| Speech-to-text | faster-whisper (Whisper, int8 on CPU) |
| OCR | EasyOCR (patched), OpenCV preprocessing |
| Text LLM | TODO: model name |
| Vision LLM | TODO: model name |

---

## Getting started

> TODO: verify these commands against your project and fix anything that differs.

### Prerequisites

- Python 3.10+
- Node.js 18+
- A GPU with 4 GB+ VRAM (recommended; CPU-only is possible but slower)
- Local model files / runtime for the text LLM and vision LLM

### Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload       # TODO: confirm entry file and port
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Project structure

```
.
├── backend/     # FastAPI app: RAG engine, OCR, voice, AR pipeline
├── frontend/    # Next.js app: chat UI, voice input, AR camera view
└── README.md
```

---

## Possible improvements

- Add a reranker stage after MMR
- Hybrid retrieval (BM25 + vector search)
- A retrieval evaluation harness (Recall@k on a labeled question set)
- Docker setup for one-command deployment

---

## Author

**Rishabh**, B.Tech Computer Science, Vellore Institute of Technology Bhopal

[GitHub](https://github.com/igniter21)
