import os
from langchain_community.embeddings import OllamaEmbeddings
from config import EMBEDDING_MODEL_ID

# Global cached model
embedding_model = None

def get_embedding_model():

    global embedding_model

    if embedding_model is None:

        embedding_model = OllamaEmbeddings(
            model=EMBEDDING_MODEL_ID,
        )

        print(f"[Embeddings] Loaded Ollama embedding model: {EMBEDDING_MODEL_ID}")

    return embedding_model
