export async function onEveryRetrieve(
  _result: unknown,
  _context: {
    namespace: string;
    batchId: string;
    customId: string;
    manifestPath: string;
  }
) {
  // Example: intentionally a no-op; users can add dedup logic (e.g., embeddings)
}
