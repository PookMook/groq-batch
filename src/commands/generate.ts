import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeJsonl } from "../lib/jsonl.ts";
import { type AppConfig } from "../lib/config.ts";
import { type Manifest, writeManifest, readManifest } from "../lib/manifest.ts";
import { generate } from "../user/generate.ts";

function nsDir(ns: string) {
  return join(process.cwd(), "data", "preprocessing", ns);
}

function ensureNs(ns: string) {
  const dir = nsDir(ns);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export async function runGenerate(args: string[], cfg: AppConfig) {
  const nsIdx = args.indexOf("--namespace");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : null;
  if (!ns) throw new Error("--namespace is required");
  ensureNs(ns);

  const sample = args.includes("--sample");
  let requests: any[] = [];

  if (sample) {
    // Retirement community sample: a few programs with variables encoded in custom_id
    const programs = generate();
    const models = cfg.testModels.length
      ? cfg.testModels
      : ["llama-3.1-8b-instant"];
    for (let i = 0; i < programs.length; i++) {
      for (const model of models) {
        const p = programs[i];
        const key = `${p.topic.replace(/\s+/g, "_")}|${p.duration}|${
          p.level
        }|${p.wellness.join("+")}|${model}`;
        const prompt =
          `Design a detailed, step-by-step recreation program plan for a retirement community.\n` +
          `Program: ${p.topic}\nDuration: ${p.duration}\nLevel of care: ${
            p.level
          }\nDimensions of wellness: ${p.wellness.join(", ")}\n` +
          `Audience: recreation staff; write as a clear recipe with materials, setup, facilitation steps, safety notes, adaptations for abilities, and measurable outcomes.`;
        requests.push({
          custom_id: key,
          method: "POST",
          url: "/v1/chat/completions",
          body: {
            model,
            messages: [
              {
                role: "system",
                content:
                  "You are a helpful assistant that writes precise, structured activity plans.",
              },
              { role: "user", content: prompt },
            ],
            temperature: 0.7,
            max_tokens: 900,
          },
        });
      }
    }
  } else {
    const inputIdx = args.indexOf("--input");
    if (inputIdx < 0)
      throw new Error("--input path/to.json required when not using --sample");
    const inputPath = args[inputIdx + 1];
    const arr = JSON.parse(readFileSync(inputPath, "utf8"));
    if (!Array.isArray(arr)) throw new Error("--input must be a JSON array");
    requests = arr;
  }

  const outPath = join(nsDir(ns), "payload-1.jsonl");
  writeJsonl(outPath, requests);

  const existing = readManifest(ns);
  const manifest: Manifest = existing ?? {
    namespace: ns,
    created_at: Math.floor(Date.now() / 1000),
    chunk_size: cfg.batchChunkSize,
    completion_window: cfg.batchWindow,
    parts: [],
    requests: [],
  };

  // Register part and requests
  const partNumber = (manifest.parts.at(-1)?.part ?? 0) + 1;
  manifest.parts.push({
    part: partNumber,
    file: "payload-1.jsonl",
    batch_id: null,
    status: null,
    output_file_id: null,
    error_file_id: null,
    submitted_at: null,
    finalized_at: null,
  });
  for (const r of requests) {
    manifest.requests.push({
      custom_id: r.custom_id,
      part: partNumber,
      status: "queued",
      processed_at: null,
      retrieved_file: null,
      metadata: { key: r.custom_id },
    });
  }

  writeManifest(ns, manifest);
  console.log(
    JSON.stringify(
      { namespace: ns, written: outPath, count: requests.length },
      null,
      2
    )
  );
}
