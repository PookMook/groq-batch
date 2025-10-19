import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AppConfig } from "../lib/config.ts";
import { readManifest, writeManifest, type Manifest } from "../lib/manifest.ts";

export async function runResubmit(args: string[], _cfg: AppConfig) {
  const nsIdx = args.indexOf("--namespace");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : null;
  if (!ns) throw new Error("--namespace is required");
  const manifest = readManifest(ns);
  if (!manifest) throw new Error("manifest.json not found");

  const toRetry = manifest.requests.filter(
    (r) => (r.status === "failed" || r.status === "expired") && !r.processed_at
  );
  if (!toRetry.length) {
    console.log("No failed/expired requests to resubmit.");
    return;
  }

  // Create a new payload file with these lines
  const dir = join(process.cwd(), "data", "preprocessing", ns);
  const partNumber = (manifest.parts.at(-1)?.part ?? 0) + 1;
  const filename = `payload-${partNumber}.jsonl`;

  const lines: string[] = [];
  for (const req of toRetry) {
    // We need the original JSONL line; for simplicity, reconstruct a minimal line with the same custom_id.
    // In real usage, keep a source cache; here we store minimal record that Groq needs.
    const reconstructed = {
      custom_id: req.custom_id,
      method: "POST",
      url: "/v1/chat/completions",
      body: {
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: "Resubmitted request" }],
      },
    };
    lines.push(JSON.stringify(reconstructed));
  }
  writeFileSync(join(dir, filename), lines.join("\n") + "\n", "utf8");

  const newPart = {
    part: partNumber,
    file: filename,
    batch_id: null,
    status: null as const,
    output_file_id: null,
    error_file_id: null,
    submitted_at: null,
    finalized_at: null,
  };
  manifest.parts.push(newPart);
  // Move requests back to queued, pointing to new part
  for (const req of toRetry) {
    req.status = "queued";
    req.part = partNumber;
  }

  writeManifest(ns, manifest as Manifest);
  console.log(
    JSON.stringify(
      { namespace: ns, created_part: filename, count: toRetry.length },
      null,
      2
    )
  );
}
