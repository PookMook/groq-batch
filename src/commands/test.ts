import { type AppConfig } from "../lib/config.ts";
import { chatCompletions } from "../lib/groq.ts";
import { getTestPrompts } from "../user/test.ts";
import { randomUUID } from "node:crypto";
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type JudgeResult = { score: number; notes: string; evaluatorRaw: string };

function tryParseJsonFenced(content: string): any | null {
  const fence = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) {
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
    if (!ch) {
      console.error("Unexpected undefined character at index", i);
      continue;
    }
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
  if (!scoreMatch || !scoreMatch[1]) return null;
  const score = Math.max(0, Math.min(scoreMax, Number(scoreMatch[1])));
  const notesMatch = content.match(/"notes"\s*:\s*"([\s\S]*?)"/i);
  const notes = notesMatch && notesMatch[1] ? notesMatch[1] : "";
  return { score, notes, evaluatorRaw: "" };
}

async function judgeWithLLM(opts: {
  apiKey: string;
  judgeModel: string;
  rubric: string;
  scoreMax: number;
  promptName: string;
  candidateText: string;
}): Promise<JudgeResult> {
  const system = `You are a strict evaluator. Respond with exactly one compact JSON object and nothing else. No preface, no code fences, no trailing commentary.`;
  const user = `Rubric (guidelines for judging):\n${opts.rubric}\n---\nPrompt: ${opts.promptName}\nCandidate (text to judge):\n${opts.candidateText}\n\nStrictly follow this JSON schema and constraints:\n- keys: score (integer 0..${opts.scoreMax}), notes (string <= 240 chars), decision (one of: Approve, Revise, Reject)\n- Do not include any additional keys\n- Do not include newlines in values\n\nReply with a SINGLE LINE JSON object exactly like: {"score": 0, "notes": "reason", "decision": "Approve"}`;
  const { content, raw } = await chatCompletions({
    apiKey: opts.apiKey,
    model: opts.judgeModel,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0,
    max_tokens: 1024 * 8,
    // Force JSON mode when supported; and avoid merging reasoning to keep parse clean
    response_format: { type: "json_object" },
    combineReasoning: false,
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
    // Enforce concise notes and strip newlines to keep output tidy
    const notes = String(parsed.notes ?? "")
      .replace(/\s+/g, " ")
      .slice(0, 240);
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

function writeIncrementalResult(
  evalDir: string,
  ns: string,
  runId: string,
  cfg: AppConfig,
  noJudgeRaw: boolean,
  row: {
    model: string;
    prompt: string;
    score: number;
    notes: string;
    content: string;
    evaluatorRaw?: string;
    error?: string;
  }
) {
  try {
    const modelSlug = row.model.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const promptSlug = row.prompt.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

    // Write judge raw data if available
    if (!noJudgeRaw && row.evaluatorRaw) {
      const judgeDir = join(evalDir, "judge");
      if (!existsSync(judgeDir)) mkdirSync(judgeDir, { recursive: true });
      const judgeFileName = `${modelSlug}-${promptSlug}-${runId}.json`;
      const judgeFileAbs = join(judgeDir, judgeFileName);
      writeFileSync(judgeFileAbs, row.evaluatorRaw, "utf8");
    }

    // Write individual result file
    const resultDir = join(evalDir, "results");
    if (!existsSync(resultDir)) mkdirSync(resultDir, { recursive: true });
    const resultFileName = `${modelSlug}-${promptSlug}-${runId}.json`;
    const resultFileAbs = join(resultDir, resultFileName);

    writeFileSync(
      resultFileAbs,
      JSON.stringify(
        {
          model: row.model,
          prompt: row.prompt,
          score: row.score,
          notes: row.notes,
          content: row.content,
          error: row.error,
          timestamp: new Date().toISOString(),
        },
        null,
        2
      ),
      "utf8"
    );
  } catch (writeError: any) {
    console.log(
      `    ⚠️  Failed to write incremental result: ${writeError.message}`
    );
  }
}

export async function runTest(args: string[], cfg: AppConfig) {
  if (!cfg.apiKey)
    throw new Error("GROQ_API_KEY missing; set in .env or use --api-key");
  const noJudgeRaw = args.includes("--no-judge-raw");
  const modelsArgIdx = args.indexOf("--models");

  let models: string[];
  if (modelsArgIdx >= 0) {
    const modelsArg = args[modelsArgIdx + 1];
    if (!modelsArg) {
      console.error("--models flag provided but no value found");
      throw new Error("Provide --models value or set TEST_MODELS in env");
    }
    models = modelsArg
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    models = cfg.testModels;
  }

  if (!models.length)
    throw new Error("Provide --models or set TEST_MODELS in env");
  if (!cfg.evalJudgeModel) throw new Error("EVAL_JUDGE_MODEL missing");
  if (!cfg.evalRubric) throw new Error("EVAL_RUBRIC missing");

  const prompts = getTestPrompts();
  const runId = randomUUID().slice(0, 8);
  const nsIdx = args.indexOf("--namespace");

  let ns: string;
  if (nsIdx >= 0) {
    const nsArg = args[nsIdx + 1];
    if (!nsArg) {
      console.error(
        "--namespace flag provided but no value found, using default"
      );
      ns = `eval-${runId}`;
    } else {
      ns = nsArg;
    }
  } else {
    ns = `eval-${runId}`;
  }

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
    error?: string;
  }> = [];

  const modelErrors: Record<string, string[]> = {};

  for (const model of models) {
    console.log(`\n🔍 Testing model: ${model}`);
    let modelFailed = false;

    for (const p of prompts) {
      console.log(`  • Prompt: ${p.name}...`);
      try {
        // Test the model with the prompt
        const { content } = await chatCompletions({
          apiKey: cfg.apiKey!,
          model,
          messages: [
            { role: "system", content: p.system ?? "" },
            { role: "user", content: p.user },
          ],
          temperature: cfg.evalTemperature,
          max_tokens: 1024 * 8,
        });

        // Judge the response
        let judged: JudgeResult;
        try {
          judged = await judgeWithLLM({
            apiKey: cfg.apiKey,
            judgeModel: cfg.evalJudgeModel,
            rubric: cfg.evalRubric,
            scoreMax: cfg.evalScoreMax,
            promptName: p.name,
            candidateText: content,
          });
        } catch (judgeError: any) {
          console.log(
            `    ⚠️  Judge failed: ${judgeError.message}, assigning score 0`
          );
          judged = {
            score: 0,
            notes: `Judge error: ${judgeError.message}`,
            evaluatorRaw: JSON.stringify(
              { error: judgeError.message },
              null,
              2
            ),
          };
        }

        const row = {
          model,
          prompt: p.name,
          score: judged.score,
          notes: judged.notes,
          content,
          evaluatorRaw: noJudgeRaw ? undefined : judged.evaluatorRaw,
        };

        rows.push(row);
        console.log(`    ✅ Score: ${judged.score}/${cfg.evalScoreMax}`);

        // Write incremental results immediately
        writeIncrementalResult(evalDir, ns, runId, cfg, noJudgeRaw, row);
      } catch (error: any) {
        const errorMsg = error.message || String(error);
        console.log(`    ❌ Failed: ${errorMsg}`);

        modelErrors[model] ||= [];
        modelErrors[model].push(`${p.name}: ${errorMsg}`);

        // Check if model is completely unavailable
        if (
          errorMsg.includes("model_not_found") ||
          errorMsg.includes("invalid_model") ||
          errorMsg.includes("not available") ||
          errorMsg.includes("unauthorized")
        ) {
          console.log(
            `    ⚠️  Model appears unavailable, skipping remaining prompts for ${model}`
          );
          modelFailed = true;

          // Record error row
          const errorRow = {
            model,
            prompt: p.name,
            score: 0,
            notes: `Model error: ${errorMsg}`,
            content: "",
            error: errorMsg,
            evaluatorRaw: noJudgeRaw
              ? undefined
              : JSON.stringify({ error: errorMsg }, null, 2),
          };
          rows.push(errorRow);
          writeIncrementalResult(evalDir, ns, runId, cfg, noJudgeRaw, errorRow);
          break;
        }

        // For rate limits or transient errors, record but continue
        const errorRow = {
          model,
          prompt: p.name,
          score: 0,
          notes: `Error: ${errorMsg}`,
          content: "",
          error: errorMsg,
          evaluatorRaw: noJudgeRaw
            ? undefined
            : JSON.stringify({ error: errorMsg }, null, 2),
        };
        rows.push(errorRow);
        writeIncrementalResult(evalDir, ns, runId, cfg, noJudgeRaw, errorRow);

        // Brief delay before next attempt
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    if (modelFailed) {
      console.log(`  ⚠️  Skipped model ${model} due to availability issues`);
    }
  }

  // Print error summary
  if (Object.keys(modelErrors).length > 0) {
    console.log("\n⚠️  Errors encountered:");
    for (const [model, errors] of Object.entries(modelErrors)) {
      console.log(`\n  ${model}:`);
      for (const err of errors) {
        console.log(`    - ${err}`);
      }
    }
  }

  // Aggregate and write markdown leaderboard
  console.log("\n📊 Generating summary reports...");

  const byModel: Record<
    string,
    { scores: number[]; errors: number; total: number }
  > = {};
  for (const r of rows) {
    if (!byModel[r.model]) {
      byModel[r.model] = { scores: [], errors: 0, total: 0 };
    }
    const modelData = byModel[r.model];
    if (!modelData) {
      console.error(`Unexpected: model data not found for ${r.model}`);
      continue;
    }
    modelData.total++;
    if (r.error) {
      modelData.errors++;
    } else {
      modelData.scores.push(r.score);
    }
  }

  const summary = Object.entries(byModel)
    .map(([model, { scores, errors, total }]) => ({
      model,
      avg:
        scores.length > 0
          ? scores.reduce((a, b) => a + b, 0) / scores.length
          : 0,
      n: scores.length,
      errors,
      total,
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
    md += `Average: ${avg.toFixed(1)} / ${scoreMax} (n=${s.n}`;
    if (s.errors > 0) {
      md += `, ${s.errors} error${s.errors > 1 ? "s" : ""}`;
    }
    md += `)\n\n`;

    if (s.errors > 0) {
      md += `⚠️ **Note:** ${s.errors} of ${s.total} tests failed due to errors.\n\n`;
    }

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

      if (r.error) {
        md += `**❌ Error:** ${r.error}\n\n`;
      } else {
        md += `Score: ${r.score} / ${scoreMax}\n\n`;
        md += `Notes: ${r.notes}\n\n`;
        md += "Response:\n\n" + "```\n" + r.content + "\n```\n\n";
      }

      if (!noJudgeRaw && r.judgeFilePath) {
        md += `Evaluator Raw JSON file: ${r.judgeFilePath}\n\n`;
      }
    }
    writeFileSync(file, md, "utf8");
    console.log(`  ✅ ${file}`);
  }

  console.log("\n✨ Test run complete!");
  console.log(`\n📁 Results saved to: ${evalDir}`);
  console.log(`   • Summary reports: ${summary.length} model(s)`);
  console.log(`   • Individual results: data/eval/${ns}/results/`);
  console.log(`   • Judge evaluations: data/eval/${ns}/judge/`);

  const totalTests = rows.length;
  const totalErrors = rows.filter((r) => r.error).length;
  const totalSuccess = totalTests - totalErrors;

  console.log(`\n📈 Summary:`);
  console.log(`   • Total tests: ${totalTests}`);
  console.log(`   • Successful: ${totalSuccess}`);
  if (totalErrors > 0) {
    console.log(`   • Failed: ${totalErrors}`);
  }

  console.log(
    "\n" +
      JSON.stringify(
        {
          namespace: ns,
          models: summary.map((s) => ({
            model: s.model,
            average: s.avg.toFixed(1),
            tests: s.n,
            errors: s.errors,
          })),
        },
        null,
        2
      )
  );
}
