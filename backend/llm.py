import json
import requests
import base64

MODEL_ID = "llama3.2"
OLLAMA_URL = "http://localhost:11434/api/generate"

print(f"[LLM] Using local Ollama model: {MODEL_ID}")

def generate_response(prompt, image=None, max_new_tokens=-1, temperature=0.2):
    payload = {
        "model": MODEL_ID,
        "prompt": prompt,
        "stream": False,
        "options": {
            "temperature": temperature,
        }
    }
    if max_new_tokens > 0:
        payload["options"]["num_predict"] = max_new_tokens
        
    if image:
        payload["images"] = [image]
    
    try:
        response = requests.post(OLLAMA_URL, json=payload)
        response.raise_for_status()
        return response.json().get("response", "").strip()
    except Exception as e:
        print(f"Error communicating with Ollama: {e}")
        return f"Error: Could not generate response from Ollama. {e}"


def stream_response(prompt, image=None, max_new_tokens=-1, temperature=0.7):
    payload = {
        "model": MODEL_ID,
        "prompt": prompt,
        "stream": True,
        "options": {
            "temperature": temperature,
        }
    }
    if max_new_tokens > 0:
        payload["options"]["num_predict"] = max_new_tokens
        
    if image:
        payload["images"] = [image]
    
    try:
        response = requests.post(OLLAMA_URL, json=payload, stream=True)
        response.raise_for_status()
        
        for line in response.iter_lines():
            if line:
                data = json.loads(line)
                if "response" in data:
                    yield data["response"]
                if data.get("done"):
                    break
    except Exception as e:
        print(f"Error communicating with Ollama: {e}")
        yield f"Error: Could not stream response from Ollama. {e}"


def describe_image(image_base64):
    payload = {
        "model": "moondream",
        "prompt": "Describe this image in detail, mentioning key objects, people, text or diagrams. Be concise.",
        "stream": False,
        "images": [image_base64]
    }
    try:
        response = requests.post(OLLAMA_URL, json=payload)
        response.raise_for_status()
        return response.json().get("response", "").strip()
    except Exception as e:
        print(f"Error communicating with Ollama vision model: {e}")
        return ""
