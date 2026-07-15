import os


SYSTEM_PROFILE = {
    "gpu": "NVIDIA GeForce RTX 3050 Laptop GPU",
    "vram_gb": 4,
    "driver_version": "591.44",
    "notes": (
        "CPU and RAM were not readable from the sandboxed Windows session. "
        "Defaults are tuned for a low-VRAM CUDA laptop."
    ),
}


MODEL_PROFILE = os.getenv("MODEL_PROFILE", "low_vram_rtx3050")



EMBEDDING_MODEL_ID = os.getenv(
    "EMBEDDING_MODEL_ID",
    "nomic-embed-text",
)

VISION_MAX_IMAGE_SIDE = int(os.getenv("VISION_MAX_IMAGE_SIDE", "896"))

CAMERA_SCAN_INTERVAL_MS = int(os.getenv("CAMERA_SCAN_INTERVAL_MS", "5000"))
CAMERA_JPEG_QUALITY = float(os.getenv("CAMERA_JPEG_QUALITY", "0.68"))

CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "1500"))
CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "300"))
RETRIEVER_TOP_K = int(os.getenv("RETRIEVER_TOP_K", "15"))

MAX_AR_CONTEXT_CHUNKS = int(os.getenv("MAX_AR_CONTEXT_CHUNKS", "5"))
MAX_CHAT_CONTEXT_CHUNKS = int(os.getenv("MAX_CHAT_CONTEXT_CHUNKS", "12"))

# End of config
