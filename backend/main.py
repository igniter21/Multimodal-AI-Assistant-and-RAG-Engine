import os
os.environ["CUDA_MODULE_LOADING"] = "LAZY"

# IMPORTANT: torch must be imported BEFORE faster_whisper/ctranslate2
# to avoid cuDNN DLL conflicts (PyTorch's cuDNN must load first)
import torch
from config import (
    MAX_AR_CONTEXT_CHUNKS,
    MAX_CHAT_CONTEXT_CHUNKS,
    VISION_MAX_IMAGE_SIDE,
    SYSTEM_PROFILE,
    CAMERA_SCAN_INTERVAL_MS,
    CAMERA_JPEG_QUALITY,
)

USE_GPU = torch.cuda.is_available()
print(f"[GPU] CUDA available: {USE_GPU}")
if USE_GPU:
    print(f"[GPU] Device: {torch.cuda.get_device_name(0)}")
    print(f"[GPU] VRAM: {torch.cuda.get_device_properties(0).total_memory / 1024**3:.1f} GB")

# Now safe to import speech_to_text (which loads faster_whisper/ctranslate2)
from speech_to_text import transcribe_audio

from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
import json

from pydantic import BaseModel
from llm import generate_response, stream_response, describe_image
from pdf_processor import load_pdf
from chunker import chunk_documents
from embeddings import get_embedding_model
from vector_store import create_vector_store
from retriever import get_retriever

from PIL import Image
import io
import re
import base64
import numpy as np
import cv2
import easyocr

# Initialize EasyOCR reader once globally on CUDA if available
print(f"[OCR] Initializing EasyOCR Reader (gpu={torch.cuda.is_available()})...")

import torch.nn as nn
original_linear = nn.Linear

class PatchedLinear(nn.Linear):
    def __init__(self, in_features, out_features, bias=True, device=None, dtype=None):
        # VGG-16 classifier layers that EasyOCR throws away immediately
        if in_features == 25088 and out_features == 4096:
            super().__init__(1, 1, bias, device, dtype)
            self.in_features = in_features
            self.out_features = out_features
        elif in_features == 4096 and out_features == 4096:
            super().__init__(1, 1, bias, device, dtype)
            self.in_features = in_features
            self.out_features = out_features
        elif in_features == 4096 and out_features == 1000:
            super().__init__(1, 1, bias, device, dtype)
            self.in_features = in_features
            self.out_features = out_features
        else:
            super().__init__(in_features, out_features, bias, device, dtype)

nn.Linear = PatchedLinear

try:
    # Force CPU for EasyOCR. 
    # With a 4GB VRAM GPU, running Ollama (llama3.2) and EasyOCR on the GPU simultaneously 
    # causes CUDA context corruption / unknown errors.
    ocr_reader = easyocr.Reader(['en'], gpu=False)
finally:
    nn.Linear = original_linear

print("[OCR] EasyOCR Reader initialized.")

app = FastAPI()
retriever = None

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = "uploads"
def clean_detected_text(text: str):

    # remove extra spaces
    text = re.sub(r"\s+", " ", text)

    # remove weird symbols
    text = re.sub(r"[^\w\s\-\+\=\(\)\[\]\.\,\:\%\$\/]", "", text)

    return text.strip()


def resize_for_vision(image: Image.Image):
    width, height = image.size
    longest_side = max(width, height)

    if longest_side <= VISION_MAX_IMAGE_SIDE:
        return image

    scale = VISION_MAX_IMAGE_SIDE / longest_side
    new_size = (
        max(1, int(width * scale)),
        max(1, int(height * scale)),
    )

    return image.resize(new_size, Image.Resampling.LANCZOS)


def get_bbox_bounds(bbox):
    points = np.array(bbox, dtype=np.float32)
    xs = points[:, 0]
    ys = points[:, 1]

    return {
        "x": float(np.min(xs)),
        "y": float(np.min(ys)),
        "width": float(np.max(xs) - np.min(xs)),
        "height": float(np.max(ys) - np.min(ys)),
    }


def bbox_iou(first, second):
    a = get_bbox_bounds(first)
    b = get_bbox_bounds(second)

    ax2 = a["x"] + a["width"]
    ay2 = a["y"] + a["height"]
    bx2 = b["x"] + b["width"]
    by2 = b["y"] + b["height"]

    inter_x1 = max(a["x"], b["x"])
    inter_y1 = max(a["y"], b["y"])
    inter_x2 = min(ax2, bx2)
    inter_y2 = min(ay2, by2)

    inter_width = max(0, inter_x2 - inter_x1)
    inter_height = max(0, inter_y2 - inter_y1)
    intersection = inter_width * inter_height
    union = (a["width"] * a["height"]) + (b["width"] * b["height"]) - intersection

    return intersection / union if union else 0


def preprocess_for_ocr(image_np: np.ndarray):
    gray = cv2.cvtColor(image_np, cv2.COLOR_RGB2GRAY)
    gray = cv2.bilateralFilter(gray, 5, 55, 55)

    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    contrast = clahe.apply(gray)

    sharpen_kernel = np.array(
        [[0, -1, 0], [-1, 5, -1], [0, -1, 0]],
        dtype=np.float32,
    )
    sharpened = cv2.filter2D(contrast, -1, sharpen_kernel)

    enhanced = cv2.cvtColor(sharpened, cv2.COLOR_GRAY2RGB)
    return [image_np, enhanced]


def run_easyocr(image_np: np.ndarray):
    candidates = []

    for ocr_image in preprocess_for_ocr(image_np):
        results = ocr_reader.readtext(
            ocr_image,
            detail=1,
            paragraph=False,
            decoder="beamsearch",
            beamWidth=5,
            mag_ratio=1.5,
            contrast_ths=0.08,
            adjust_contrast=0.7,
            text_threshold=0.55,
            low_text=0.3,
            link_threshold=0.4,
            width_ths=0.8,
            add_margin=0.08,
            rotation_info=[90, 180, 270],
        )

        for bbox, text, confidence in results:
            cleaned = clean_detected_text(text)

            if len(cleaned) < 2 or confidence < 0.12:
                continue

            candidates.append({
                "bbox": [[float(x), float(y)] for x, y in bbox],
                "text": cleaned,
                "confidence": float(confidence),
            })

    candidates.sort(key=lambda item: item["confidence"], reverse=True)

    merged = []
    for candidate in candidates:
        duplicate = False

        for existing in merged:
            same_text = candidate["text"].lower() == existing["text"].lower()
            overlaps = bbox_iou(candidate["bbox"], existing["bbox"]) > 0.45

            if same_text or overlaps:
                duplicate = True
                if candidate["confidence"] > existing["confidence"]:
                    existing.update(candidate)
                break

        if not duplicate:
            merged.append(candidate)

    return sorted(merged, key=lambda item: (get_bbox_bounds(item["bbox"])["y"], get_bbox_bounds(item["bbox"])["x"]))


def extract_visible_text_with_regions(image: Image.Image):
    try:
        image_np = np.array(image)
        regions = run_easyocr(image_np)

        texts = [region["text"] for region in regions if region["confidence"] > 0.18]
        detected = " ".join(texts)

        return {
            "text": clean_detected_text(detected),
            "regions": regions,
            "image_width": image.width,
            "image_height": image.height,
        }
    except Exception as e:
        print("OCR Error during live detection:", e)
        return {
            "text": "",
            "regions": [],
            "image_width": image.width,
            "image_height": image.height,
        }


def extract_visible_text(image: Image.Image):
    return extract_visible_text_with_regions(image)["text"]


def clean_unique_context(docs, max_chunks):
    unique_chunks = []
    seen = set()

    for doc in docs:

        text = doc.page_content.strip()

        text = text.replace("preencoded.png", "")
        text = text.replace("\n\n", "\n")
        text = text.replace("  ", " ")

        if len(text) < 30:
            continue

        source_file = doc.metadata.get("source", "Unknown")
        page_num = doc.metadata.get("page", 0) + 1
        chunk_with_source = f"[Source: {source_file}, Page: {page_num}]\n{text}"

        if chunk_with_source not in seen:
            seen.add(chunk_with_source)
            unique_chunks.append(chunk_with_source)

        if len(unique_chunks) >= max_chunks:
            break

    return unique_chunks
os.makedirs(UPLOAD_DIR, exist_ok=True)


@app.get("/")
def home():
    return {
        "message": "NotebookLM Clone Backend"
    }


@app.get("/config")
def runtime_config():
    return {
        "system_profile": SYSTEM_PROFILE,
        "vlm_model_id": "Qwen/Qwen2.5-0.5B-Instruct",
        "camera_scan_interval_ms": CAMERA_SCAN_INTERVAL_MS,
        "camera_jpeg_quality": CAMERA_JPEG_QUALITY,
        "vision_max_image_side": VISION_MAX_IMAGE_SIDE,
    }


# -------------------------------
# Upload Endpoint
# -------------------------------

@app.post("/upload")
async def upload_pdf(files: list[UploadFile] = File(...)):
    try:
        all_chunks = []

        for file in files:
            # Save file
            file_path = f"{UPLOAD_DIR}/{file.filename}"
            with open(file_path, "wb") as f:
                f.write(await file.read())

            # Load PDF
            docs = load_pdf(file_path)

            # Add source metadata
            for doc in docs:
                doc.metadata["source"] = file.filename

            # Chunk
            chunks = chunk_documents(docs)
            all_chunks.extend(chunks)

        # Create embeddings
        embeddings = get_embedding_model()

        # Single combined vector DB
        create_vector_store(
            all_chunks,
            embeddings
        )

        return {
            "message": "PDFs processed successfully",
            "files": [file.filename for file in files]
        }

    except Exception as e:
        return {
            "error": str(e)
        }


# -------------------------------
# Chat Schema
# -------------------------------

class ChatRequest(BaseModel):
    question: str
    history: list = []  


# -------------------------------
# Chat Endpoint
# -------------------------------

@app.post("/chat")
async def chat(request: ChatRequest):

    try:

        question = request.question.strip()

        # Validate question
        if not question:
            return {
                "error": "Question cannot be empty"
            }

        # -------------------------------
        # Load retriever
        # -------------------------------

        global retriever

        retriever = get_retriever()

        # Retrieve relevant chunks
        docs = retriever.invoke(question)

        # Handle empty retrieval
        if not docs:
            context = "No document context available."
        else:
            # -------------------------------
            # Clean + deduplicate chunks
            # -------------------------------
            unique_chunks = clean_unique_context(docs, MAX_CHAT_CONTEXT_CHUNKS)
            # Final cleaned context
            context = "\n\n".join(unique_chunks)

        # Safety fallback
        if not context.strip():
            context = "No document context available."

        history = request.history

        conversation_context = ""

        for msg in history[-3:]:

            conversation_context += f"""
Previous Question:
{msg.get("question")}

Previous Answer:
{msg.get("answer")}
"""
        # -------------------------------
        # Prompt Engineering
        # -------------------------------

        prompt = f"""
You are a helpful AI tutor.

Use ONLY the provided CONTEXT to answer the question. 
If the user asks for a summary or general overview, provide a detailed summary based EXCLUSIVELY on the events, characters, and information found in the CONTEXT.

IMPORTANT RULES:
- Answer ONLY using the provided CONTEXT.
- Do NOT hallucinate or invent plot points, characters, or facts.
- Do NOT use outside general knowledge.
- If the context doesn't contain the answer to a specific question, state clearly that it is not mentioned in the uploaded document.
- Use proper markdown headings
- Use bullet points where useful
- Keep explanations student-friendly
- Keep answers concise but informative
- ALWAYS format mathematical expressions using LaTeX
- Inline math must use: $equation$
- Block equations must use:

$$
equation
$$

- NEVER write equations inside square brackets []
CONTEXT:
{context}

CONVERSATION HISTORY:
{conversation_context}

QUESTION:
{question}
"""

        # -------------------------------
        # Generate LLM Response
        # -------------------------------

        def generate():

            for chunk in stream_response(prompt):
                yield chunk

        # -------------------------------
        # Extract citations
        # -------------------------------

        sources = []

        for doc in docs:

            page = doc.metadata.get("page")
            source_file = doc.metadata.get("source")

            sources.append({
            "page": page + 1 if page is not None else None,
            "source": source_file
            })

        

        # -------------------------------
        # Final Response
        # -------------------------------

        return StreamingResponse(
    generate(),
    media_type="text/plain"
)

    except Exception as e:

        return {
            "error": str(e)
        }
        


@app.post("/voice-chat")
async def voice_chat(
    file: UploadFile,
    history: str = Form("[]")
):

    try:

        # Parse history JSON
        history = json.loads(history)

        # Read audio
        audio_bytes = await file.read()

        # Speech -> text
        question = transcribe_audio(audio_bytes)

        global retriever

        retriever = get_retriever()

        docs = retriever.invoke(question)
        sources = []

        for doc in docs:

            page = doc.metadata.get("page")
            source_file = doc.metadata.get("source")

            sources.append({
            "page": page + 1 if page is not None else None,
            "source": source_file
            })

        # Context
        unique_chunks = clean_unique_context(docs, MAX_CHAT_CONTEXT_CHUNKS)
        context = "\n\n".join(unique_chunks)

        if not context.strip():
            context = "No document context available."

        # Conversation memory
        conversation_context = ""

        for msg in history[-3:]:

            conversation_context += f"""
Previous Question:
{msg.get("question", "")}

Previous Answer:
{msg.get("answer", "")}
"""

        # Prompt
        prompt = f"""
You are a helpful AI tutor.

Use ONLY the provided CONTEXT to answer the question. 
If the user asks for a summary or general overview, provide a detailed summary based EXCLUSIVELY on the events, characters, and information found in the CONTEXT.

IMPORTANT RULES:
- Answer ONLY using the provided CONTEXT.
- Do NOT hallucinate or invent plot points, characters, or facts.
- Do NOT use outside general knowledge.
- If the context doesn't contain the answer to a specific question, state clearly that it is not mentioned in the uploaded document.
- Use proper markdown headings
- Use bullet points where useful
- Keep explanations student-friendly
- Keep answers concise but informative
- ALWAYS format mathematical expressions using LaTeX
- Inline math must use: $equation$
- Block equations must use:

$$
equation
$$

- NEVER write equations inside square brackets []

CONTEXT:
{context}

CONVERSATION HISTORY:
{conversation_context}

QUESTION:
{question}
"""

        # Streaming
        def generate():

            response = stream_response(prompt)

            for chunk in response:
                yield chunk

        return StreamingResponse(
            generate(),
            media_type="text/plain"
        )

    except Exception as e:

        return {
            "error": str(e)
        }

@app.post("/analyze-frame")
async def analyze_frame(
    file: UploadFile,
    x: float = Form(None),
    y: float = Form(None)
):

    try:

        # ---------------------------
        # READ IMAGE
        # ---------------------------

        image_bytes = await file.read()

        image = Image.open(
            io.BytesIO(image_bytes)
        ).convert("RGB")
        image = resize_for_vision(image)

        # ---------------------------
        # VLM IMAGE-TO-TEXT
        # ---------------------------

        buffered = io.BytesIO()
        image.save(buffered, format="JPEG", quality=int(CAMERA_JPEG_QUALITY * 100))
        img_str = base64.b64encode(buffered.getvalue()).decode("utf-8")
        image_description = describe_image(img_str)

        extracted_text = extract_visible_text(image)

        # ---------------------------
        # TOUCH-BASED REGION SELECTION
        # ---------------------------

        selected_text = f"{extracted_text} {image_description}".strip()

        # ---------------------------
        # RETRIEVAL
        # ---------------------------

        retriever = get_retriever()

        docs = retriever.invoke(selected_text)

        unique_chunks = clean_unique_context(docs, MAX_AR_CONTEXT_CHUNKS)

        context = "\n\n".join(unique_chunks)

        # ---------------------------
        # EMPTY RESULT HANDLING
        # ---------------------------

        if not context.strip():

            return {
                "detected_text": selected_text,
                "answer": "No matching concept found in uploaded PDFs.",
                "regions": []
            }

        # ---------------------------
        # PROMPT
        # ---------------------------

        prompt = f"""
You are an AI AR assistant.

The user is viewing something through a live camera.

Detected content:
Text: {extracted_text}
Visual description: {image_description}

You must explain ONLY using the document context.

RULES:
- Keep answer short
- Keep answer visual-friendly
- Maximum 3-5 lines
- Student-friendly explanation
- Avoid repetition
- If math appears, use LaTeX
- Answer ONLY from CONTEXT
- If exact answer is not found, say:
  "The uploaded document does not clearly specify this."
- Never use outside knowledge
- Never guess
- Never generate generic ML explanations
- Never hallucinate
- ALWAYS cite the Source file and Page number (e.g. "On page 5 of document.pdf...") from the context.

CONTEXT:
{context}
"""

        # ---------------------------
        # GENERATE ANSWER
        # ---------------------------

        answer = ""

        response = stream_response(prompt)

        for chunk in response:
            answer += chunk

        # ---------------------------
        # RESPONSE
        # ---------------------------

        return {
            "detected_text": selected_text,
            "answer": answer,
            "regions": []
        }

    except Exception as e:

        return {
            "error": str(e)
        }
        

@app.post("/scan-scene")
async def scan_scene(file: UploadFile = File(...)):

    try:
        # =========================
        # 1. READ IMAGE
        # =========================

        image_bytes = await file.read()

        image = Image.open(
            io.BytesIO(image_bytes)
        ).convert("RGB")
        image = resize_for_vision(image)

        # =========================
        # 2. IMAGE-TO-TEXT USING VLM
        # =========================

        buffered = io.BytesIO()
        image.save(buffered, format="JPEG", quality=int(CAMERA_JPEG_QUALITY * 100))
        img_str = base64.b64encode(buffered.getvalue()).decode("utf-8")
        image_description = describe_image(img_str)
        print("VLM IMAGE DESCRIPTION:", image_description)

        ocr_result = extract_visible_text_with_regions(image)
        detected_text = ocr_result["text"]
        ocr_regions = ocr_result["regions"]

        print("VLM DETECTED TEXT:", detected_text)
        
        search_query = f"{detected_text} {image_description}".strip()

        # =========================
        # 3. EMPTY OCR HANDLING
        # =========================

        if not search_query:

            return {
                "success": False,
                "detected_text": "",
                "answer": "No readable text or recognizable objects detected.",
                "sources": [],
                "ocr_regions": ocr_regions,
                "image_width": ocr_result["image_width"],
                "image_height": ocr_result["image_height"],
            }

        # =========================
        # 4. LOAD RETRIEVER
        # =========================

        retriever = get_retriever()

        # =========================
        # 5. SEARCH VECTOR DB
        # =========================

        docs = retriever.invoke(search_query)

        if not docs:

            return {
                "success": False,
                "detected_text": detected_text,
                "answer": "No related content found in uploaded PDFs.",
                "sources": [],
                "ocr_regions": ocr_regions,
                "image_width": ocr_result["image_width"],
                "image_height": ocr_result["image_height"],
            }

        # =========================
        # 6. CLEAN CONTEXT
        # =========================

        unique_chunks = clean_unique_context(docs, MAX_AR_CONTEXT_CHUNKS)

        context = "\n\n".join(unique_chunks)

        if not context.strip():

            return {
                "success": False,
                "detected_text": detected_text,
                "answer": "No meaningful document context found.",
                "sources": [],
                "ocr_regions": ocr_regions,
                "image_width": ocr_result["image_width"],
                "image_height": ocr_result["image_height"],
            }

        # =========================
        # 7. PROMPT
        # =========================

        prompt = f"""
You are an AR AI assistant.

The user is viewing something through a live camera.

Detected context from camera:
Text: {detected_text}
Visual description: {image_description}

You MUST answer ONLY using the provided document context.

RULES:
- Do NOT hallucinate
- If context is unrelated, clearly say so
- Keep response concise
- Maximum 3-4 lines
- Student friendly
- Visual explanation style
- Use markdown if needed
- ALWAYS cite the Source file and Page number (e.g. "On page 5 of document.pdf...") from the context.

DOCUMENT CONTEXT:
{context}
"""

        # =========================
        # 8. GENERATE RESPONSE
        # =========================

        answer = ""

        response = stream_response(prompt)

        for chunk in response:
            answer += chunk

        # =========================
        # 9. SOURCES
        # =========================

        sources = []

        for doc in docs:

            page = doc.metadata.get("page")
            source_file = doc.metadata.get("source")

            sources.append({
                "page": page + 1 if page is not None else None,
                "source": source_file
            })

        # =========================
        # 10. FINAL RESPONSE
        # =========================

        return {
            "success": True,
            "detected_text": detected_text,
            "answer": answer,
            "sources": sources,
            "ocr_regions": ocr_regions,
            "image_width": ocr_result["image_width"],
            "image_height": ocr_result["image_height"],
        }

    except Exception as e:

        print("SCAN ERROR:", e)

        return {
            "success": False,
            "error": str(e),
        }
