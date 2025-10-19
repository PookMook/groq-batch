import { type AppConfig } from "../lib/config.ts";
import { readManifest, writeManifest } from "../lib/manifest.ts";
import { listBatches } from "../lib/groq.ts";

export async function runStatus(args: string[], cfg: AppConfig) {
  if (!cfg.apiKey)
    throw new Error("GROQ_API_KEY missing; set in .env or use --api-key");
  const nsIdx = args.indexOf("--namespace");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : null;
  if (!ns) throw new Error("--namespace is required");
  const manifest = readManifest(ns);
  if (!manifest) throw new Error("manifest.json not found");

  const ids = manifest.parts
    .map((p) => p.batch_id)
    .filter((x): x is string => !!x);
  if (!ids.length) {
    console.log("No submitted parts yet.");
    return;
  }

  const data = await listBatches({ apiKey: cfg.apiKey, ids });
  // Align statuses
  for (const item of data.data ?? []) {
    const part = manifest.parts.find((p) => p.batch_id === item.id);
    if (!part) continue;
    part.status = item.status;
    part.output_file_id = item.output_file_id ?? null;
    part.error_file_id = item.error_file_id ?? null;
    if (item.completed_at) part.finalized_at = item.completed_at;
  }
  writeManifest(ns, manifest);
  console.log(
    JSON.stringify({ namespace: ns, parts: manifest.parts }, null, 2)
  );
}
