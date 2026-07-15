from retriever import get_retriever
from main import clean_unique_context

def main():
    q = "plot summary of normal people"
    print(f"Querying: {q}")
    retriever = get_retriever()
    docs = retriever.invoke(q)
    print(f"Retrieved {len(docs)} documents.")

    for i, doc in enumerate(docs):
        print(f"--- Doc {i} (Length: {len(doc.page_content)}) ---")
        print(doc.page_content[:200])

    print("\n--- Cleaning Context ---")
    cleaned = clean_unique_context(docs, 12)
    print(f"Cleaned chunks: {len(cleaned)}")
    if cleaned:
        print("First cleaned chunk preview:")
        print(cleaned[0][:200])
    else:
        print("No chunks left after cleaning!")

if __name__ == "__main__":
    main()
