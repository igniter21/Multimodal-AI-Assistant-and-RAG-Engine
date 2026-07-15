from langchain_community.vectorstores import Chroma

CHROMA_DIR = "vector_store"

def create_vector_store(chunks, embeddings):

    vectorstore = Chroma.from_documents(
        documents=chunks,
        embedding=embeddings,
        persist_directory=CHROMA_DIR
    )

    vectorstore.persist()

    return vectorstore