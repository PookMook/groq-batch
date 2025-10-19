import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

export function ensureDirs() {
  const roots = [
    join(process.cwd(), "data"),
    join(process.cwd(), "data", "preprocessing"),
    join(process.cwd(), "data", "payloads"),
    join(process.cwd(), "data", "eval"),
    join(process.cwd(), "hooks"),
  ];
  for (const p of roots) {
    if (!existsSync(p)) mkdirSync(p, { recursive: true });
  }
}
