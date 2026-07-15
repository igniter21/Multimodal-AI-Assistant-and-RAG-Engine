import asyncio
import os
from pdf_processor import load_pdf
from chunker import chunk_documents
from embeddings import get_embedding_model
from vector_store import create_vector_store

async def index_existing_pdfs():
    upload_dir = "uploads"
    files = [f for f in os.listdir(upload_dir) if f.endswith('.pdf')]
    if not files:
        print("No PDFs found to index.")
        return

    all_chunks = []
    for file in files:
        file_path = os.path.join(upload_dir, file)
        print(f"Loading {file_path}...")
        docs = load_pdf(file_path)
        
        for doc in docs:
            doc.metadata["source"] = file
            
        print(f"Chunking {file_path}...")
        chunks = chunk_documents(docs)
        all_chunks.extend(chunks)

    print(f"Total chunks: {len(all_chunks)}")
    print("Generating embeddings and creating vector store...")
    embeddings = get_embedding_model()
    create_vector_store(all_chunks, embeddings)
    print("Done indexing!")

if __name__ == "__main__":
    asyncio.run(index_existing_pdfs())
