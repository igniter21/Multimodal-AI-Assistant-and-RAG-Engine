import os
os.environ.setdefault("CUDA_MODULE_LOADING", "LAZY")

from faster_whisper import WhisperModel
import tempfile
import torch

# Force CPU for whisper to prevent VRAM conflict with Ollama
DEVICE = "cpu"
COMPUTE_TYPE = "int8"

print(f"[Whisper] Loading on: {DEVICE} ({COMPUTE_TYPE})")

# Load once globally
model = WhisperModel(
    "base",
    device=DEVICE,
    compute_type=COMPUTE_TYPE
)

def transcribe_audio(audio_bytes):

    # Save temporary audio file
    with tempfile.NamedTemporaryFile(
        delete=False,
        suffix=".webm"
    ) as tmp:

        tmp.write(audio_bytes)
        temp_path = tmp.name

    # Transcribe
    segments, _ = model.transcribe(
        temp_path
    )

    # Combine text
    text = ""

    for segment in segments:
        text += segment.text + " "

    return text.strip()