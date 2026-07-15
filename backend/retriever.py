from langchain_community.vectorstores import Chroma
from embeddings import get_embedding_model
from config import RETRIEVER_TOP_K

CHROMA_DIR = "vector_store"

def get_retriever():

    embeddings = get_embedding_model()

    vectorstore = Chroma(
        persist_directory=CHROMA_DIR,
        embedding_function=embeddings
    )

    retriever = vectorstore.as_retriever(
        search_type="similarity",
        search_kwargs={"k": RETRIEVER_TOP_K}
    )
    
    

    return retriever
