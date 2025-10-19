export async function onFirstRetrieve(
  result: unknown,
  context: {
    namespace: string;
    batchId: string;
    customId: string;
    manifestPath: string;
  }
) {
  // Example: log a summary line (users can replace with DB/S3 export)
  console.log(
    `[onFirstRetrieve] ${context.namespace} ${context.batchId} ${context.customId}`
  );
}
