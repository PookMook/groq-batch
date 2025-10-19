import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { type AppConfig } from "../lib/config.ts";
import { readManifest, writeManifest } from "../lib/manifest.ts";
import { uploadFile, createBatch } from "../lib/groq.ts";

function nsDir(ns: string) {
  return join(process.cwd(), "data", "preprocessing", ns);
}

function estimateCostUSD(_model: string, _numRequests: number): number {
  // Placeholder: in future refine via pricing and token estimates
  // For now, assume a small constant per request as a sanity check
  return Math.round(_numRequests * 0.0005 * 100) / 100; // $0.0005 each rounded
}

export async function runSend(args: string[], cfg: AppConfig) {
  if (!cfg.apiKey)
    throw new Error("GROQ_API_KEY missing; set in .env or use --api-key");
  const nsIdx = args.indexOf("--namespace");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : null;
  if (!ns) throw new Error("--namespace is required");
  const manifest = readManifest(ns);
  if (!manifest) throw new Error("manifest.json not found; run generate first");

  // Count queued requests
  const queued = manifest.requests.filter((r) => r.status === "queued");
  const numRequests = queued.length;
  const est = estimateCostUSD("various", numRequests);
  console.log(
    `About to submit ${numRequests} requests across ${manifest.parts.length} part(s). Estimated cost: ~$${est}`
  );

  // Confirmation gate
  const nonInteractive = args.includes("--yes");
  if (!nonInteractive) {
    console.log("Type 'yes' to continue:");
    const input = await new Response(
      await Bun.stdin
        .stream()
        .getReader()
        .read()
        .then((x) => x.value)
    ).text();
    if (!input.toString().toLowerCase().includes("yes")) {
      console.log("Aborted by user.");
      return;
    }
  }

  // For each part without batch_id, upload file and create batch
  for (const part of manifest.parts) {
    if (part.batch_id) continue;
    const filePath = join(nsDir(ns), part.file);
    if (!existsSync(filePath))
      throw new Error(`Missing part file: ${part.file}`);
    const blob = new Blob([readFileSync(filePath)]);
    const up = await uploadFile({
      apiKey: cfg.apiKey,
      filename: part.file,
      content: blob,
    });
    const created = await createBatch({
      apiKey: cfg.apiKey,
      inputFileId: up.id,
      completionWindow: manifest.completion_window,
      endpoint: "/v1/chat/completions",
      metadata: { namespace: manifest.namespace, part: part.part },
    });
    part.batch_id = created.id;
    part.status = "submitted";
    part.submitted_at = Math.floor(Date.now() / 1000);
  }

  writeManifest(ns, manifest);
  console.log(
    JSON.stringify({ namespace: ns, parts: manifest.parts }, null, 2)
  );
}
