import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const blood = fileURLToPath(new URL("../../blood", import.meta.url));

/** What `context.docs.main` prints: the JSON the Blood version derives from its structs. */
export function fromBlood(what: "cli" | "mcp"): string {
  return execFileSync(
    "blood",
    ["run", "--dev", "context.docs.main", "--", what],
    { cwd: blood, encoding: "utf8" },
  );
}
