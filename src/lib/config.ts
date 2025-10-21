export type AppConfig = {
  apiKey: string | null;
  batchWindow: string; // e.g., "24h"
  batchChunkSize: number; // e.g., 500
  testModels: string[];
  generationModel: string | null;
  evalJudgeModel: string | null;
  evalRubric: string | null;
  evalScoreMax: number;
  evalTemperature: number;
};

function parseArgFlag(args: string[], name: string): string | null {
  const idx = args.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1] ?? null;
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
  // Prefer explicit GENERATE_MODEL; fall back to MODEL or CHAT_MODEL if provided
  const generationModel: string | null = (() => {
    const fromEnv =
      process.env.GENERATE_MODEL?.trim() ||
      process.env.MODEL?.trim() ||
      process.env.CHAT_MODEL?.trim() ||
      null;
    return fromEnv ?? null;
  })();
  const evalJudgeModel = process.env.EVAL_JUDGE_MODEL ?? null;
  const evalRubric = process.env.EVAL_RUBRIC ?? null;
  const evalScoreMax = Number(process.env.EVAL_SCORE_MAX ?? "100");
  const evalTemperature = Number(process.env.EVAL_TEMPERATURE ?? "0.7");

  return {
    apiKey,
    batchWindow,
    batchChunkSize:
      Number.isFinite(batchChunkSize) && batchChunkSize > 0
        ? batchChunkSize
        : 500,
    testModels,
    generationModel,
    evalJudgeModel,
    evalRubric,
    evalTemperature,
    evalScoreMax:
      Number.isFinite(evalScoreMax) && evalScoreMax > 0 ? evalScoreMax : 100,
  };
}
