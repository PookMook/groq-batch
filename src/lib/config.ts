export type AppConfig = {
  apiKey: string | null;
  batchWindow: string; // e.g., "24h"
  batchChunkSize: number; // e.g., 500
  testModels: string[];
  evalJudgeModel: string | null;
  evalRubric: string | null;
  evalScoreMax: number;
};

function parseArgFlag(args: string[], name: string): string | null {
  const idx = args.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  const equals = args.find((a) => a.startsWith(`--${name}=`));
  if (equals) return equals.split("=")[1] ?? null;
  return null;
}

export async function loadConfig(args: string[]): Promise<AppConfig> {
  // Load .env if present (Bun automatically loads .env into process.env)
  // Allow override via --api-key
  const apiKeyArg = parseArgFlag(args, "api-key");
  const apiKey = apiKeyArg ?? process.env.GROQ_API_KEY ?? null;

  const batchWindow = process.env.BATCH_WINDOW?.trim() || "24h";
  const batchChunkSize = Number(process.env.BATCH_CHUNK_SIZE ?? "500");
  const testModels = (process.env.TEST_MODELS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const evalJudgeModel = process.env.EVAL_JUDGE_MODEL ?? null;
  const evalRubric = process.env.EVAL_RUBRIC ?? null;
  const evalScoreMax = Number(process.env.EVAL_SCORE_MAX ?? "100");

  return {
    apiKey,
    batchWindow,
    batchChunkSize:
      Number.isFinite(batchChunkSize) && batchChunkSize > 0
        ? batchChunkSize
        : 500,
    testModels,
    evalJudgeModel,
    evalRubric,
    evalScoreMax:
      Number.isFinite(evalScoreMax) && evalScoreMax > 0 ? evalScoreMax : 100,
  };
}
