import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export type ManifestPart = {
  part: number;
  file: string;
  batch_id: string | null;
  status:
    | "submitted"
    | "in_progress"
    | "completed"
    | "failed"
    | "expired"
    | null;
  output_file_id: string | null;
  error_file_id: string | null;
  submitted_at: number | null;
  finalized_at: number | null;
};

export type ManifestRequest = {
  custom_id: string;
  part: number;
  status: "queued" | "completed" | "failed" | "expired" | null;
  processed_at: number | null;
  retrieved_file: string | null;
  metadata?: Record<string, unknown>;
};

export type Manifest = {
  namespace: string;
  created_at: number;
  chunk_size: number;
  completion_window: string;
  parts: ManifestPart[];
  requests: ManifestRequest[];
};

export function manifestPath(namespace: string): string {
  return join(
    process.cwd(),
    "data",
    "preprocessing",
    namespace,
    "manifest.json"
  );
}

export function readManifest(namespace: string): Manifest | null {
  const path = manifestPath(namespace);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8");
  return JSON.parse(text);
}

export function writeManifest(namespace: string, manifest: Manifest) {
  const path = manifestPath(namespace);
  writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n", "utf8");
}
