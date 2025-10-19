import { type AppConfig } from "../lib/config.ts";
import { chatCompletions } from "../lib/groq.ts";
import { getTestPrompts } from "../user/test.ts";
import { randomUUID } from "node:crypto";
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type JudgeResult = { score: number; notes: string; evaluatorRaw: string };

function tryParseJsonFenced(content: string): any | null {
  const fence = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1]);
    } catch {}
  }
  return null;
}

function tryParseJsonBalanced(content: string): any | null {
  // Extract the first balanced JSON object substring and parse it.
  const start = content.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let prev = "";
  for (let i = start; i < content.length; i++) {
    const ch = content[i];
    if (inString) {
      if (ch === '"' && prev !== "\\") inString = false;
    } else {
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          const slice = content.slice(start, i + 1);
          try {
            return JSON.parse(slice);
          } catch {}
        }
      }
    }
    prev = ch;
  }
  return null;
}

function regexFallback(content: string, scoreMax: number): JudgeResult | null {
  const scoreMatch = content.match(/"score"\s*:\s*(\d+)/i);
  if (!scoreMatch) return null;
  const score = Math.max(0, Math.min(scoreMax, Number(scoreMatch[1])));
  const notesMatch = content.match(/"notes"\s*:\s*"([\s\S]*?)"/i);
  const notes = notesMatch ? notesMatch[1] : "";
  return { score, notes };
}

async function judgeWithLLM(opts: {
  apiKey: string;
  judgeModel: string;
  rubric: string;
  scoreMax: number;
  promptName: string;
  candidateText: string;
}): Promise<JudgeResult> {
  const system = `You are an evaluator. Output strictly one compact JSON object and nothing else. Do not include code fences.`;
  const user = `Rubric (guidelines for judging):\n${opts.rubric}\n---\nPrompt: ${opts.promptName}\nCandidate (text to judge):\n${opts.candidateText}\n\nRespond ONLY with a single-line JSON object: {"score": <0-${opts.scoreMax} integer>, "notes": "<concise rationale>"}`;
  const { content, raw } = await chatCompletions({
    apiKey: opts.apiKey,
    model: opts.judgeModel,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0,
    max_tokens: 1024 * 8,
  });
  try {
    const parsed = (() => {
      try {
        return JSON.parse(content);
      } catch {}
      const fenced = tryParseJsonFenced(content);
      if (fenced) return fenced;
      const balanced = tryParseJsonBalanced(content);
      if (balanced) return balanced;
      throw new Error("unparsed");
    })();
    const score = Math.max(0, Math.min(opts.scoreMax, Number(parsed.score)));
    const notes = String(parsed.notes ?? "");
    return { score, notes, evaluatorRaw: JSON.stringify(raw, null, 2) };
  } catch {
    const fb = regexFallback(content, opts.scoreMax);
    if (fb) return { ...fb, evaluatorRaw: JSON.stringify(raw, null, 2) };
    return {
      score: 0,
      notes: `Could not parse judge response: ${content.slice(0, 500)}`,
      evaluatorRaw: JSON.stringify(raw, null, 2),
    };
  }
}

export async function runTest(args: string[], cfg: AppConfig) {
  if (!cfg.apiKey)
    throw new Error("GROQ_API_KEY missing; set in .env or use --api-key");
  const noJudgeRaw = args.includes("--no-judge-raw");
  const modelsArgIdx = args.indexOf("--models");
  const models =
    modelsArgIdx >= 0
      ? args[modelsArgIdx + 1]
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : cfg.testModels;
  if (!models.length)
    throw new Error("Provide --models or set TEST_MODELS in env");
  if (!cfg.evalJudgeModel) throw new Error("EVAL_JUDGE_MODEL missing");
  if (!cfg.evalRubric) throw new Error("EVAL_RUBRIC missing");

  const prompts = getTestPrompts();
  const runId = randomUUID().slice(0, 8);
  const nsIdx = args.indexOf("--namespace");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : `eval-${runId}`;

  const evalDir = join(process.cwd(), "data", "eval", ns);
  if (!existsSync(evalDir)) mkdirSync(evalDir, { recursive: true });

  const rows: Array<{
    model: string;
    prompt: string;
    score: number;
    notes: string;
    content: string;
    evaluatorRaw?: string;
    judgeFilePath?: string;
  }> = [];
  for (const model of models) {
    for (const p of prompts) {
      const { content } = await chatCompletions({
        apiKey: cfg.apiKey!,
        model,
        messages: [
          { role: "system", content: p.system ?? "" },
          { role: "user", content: p.user },
        ],
        temperature: 0.7,
        max_tokens: 800,
      });
      const judged = await judgeWithLLM({
        apiKey: cfg.apiKey!,
        judgeModel: cfg.evalJudgeModel!,
        rubric: cfg.evalRubric!,
        scoreMax: cfg.evalScoreMax,
        promptName: p.name,
        candidateText: content,
      });
      rows.push({
        model,
        prompt: p.name,
        score: judged.score,
        notes: judged.notes,
        content,
        evaluatorRaw: noJudgeRaw ? undefined : judged.evaluatorRaw,
      });
    }
  }

  // Aggregate and write markdown leaderboard
  const byModel: Record<string, { scores: number[] }> = {};
  for (const r of rows) {
    byModel[r.model] ||= { scores: [] };
    byModel[r.model].scores.push(r.score);
  }
  const summary = Object.entries(byModel)
    .map(([model, { scores }]) => ({
      model,
      avg: scores.reduce((a, b) => a + b, 0) / scores.length,
      n: scores.length,
    }))
    .sort((a, b) => b.avg - a.avg);

  const provider = "groq";
  const scoreMax = cfg.evalScoreMax;
  // Write one report per model
  for (const s of summary) {
    const m = s.model;
    const mRows = rows.filter((r) => r.model === m);
    const avg = s.avg;
    const rounded = Math.round(avg);
    const modelSlug = m.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const file = join(
      evalDir,
      `score${rounded}-${provider}-${modelSlug}-${runId}.md`
    );
    let md = "# Leaderboard (per model)\n\n";
    md += `Model: ${m}\n\n`;
    md += `Average: ${avg.toFixed(1)} / ${scoreMax} (n=${s.n})\n\n`;
    md += "## Details\n\n";
    for (const r of mRows) {
      if (!noJudgeRaw && r.evaluatorRaw) {
        const judgeDir = join(evalDir, "judge");
        if (!existsSync(judgeDir)) mkdirSync(judgeDir, { recursive: true });
        const promptSlug = r.prompt.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
        const judgeFileName = `${modelSlug}-${promptSlug}-${runId}.json`;
        const judgeFileAbs = join(judgeDir, judgeFileName);
        writeFileSync(judgeFileAbs, r.evaluatorRaw, "utf8");
        r.judgeFilePath = join("data", "eval", ns, "judge", judgeFileName);
      }
      md += `### ${r.prompt}\n`;
      md += `Score: ${r.score} / ${scoreMax}\n\n`;
      md += `Notes: ${r.notes}\n\n`;
      md += "Response:\n\n" + "```\n" + r.content + "\n```\n\n";
      if (!noJudgeRaw && r.judgeFilePath) {
        md += `Evaluator Raw JSON file: ${r.judgeFilePath}\n\n`;
      }
    }
    writeFileSync(file, md, "utf8");
    console.log(
      JSON.stringify(
        { namespace: ns, file, model: m, prompts: prompts.map((p) => p.name) },
        null,
        2
      )
    );
  }
}
