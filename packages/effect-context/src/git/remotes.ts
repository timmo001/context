/** A resolved default remote plus the full list of configured remotes. */
export interface ResolvedRemote {
  /** Chosen remote name (upstream > origin > first available), if configured. */
  readonly remote: string | null;
  /** All configured remote names, in `git remote` order. */
  readonly remotes: readonly string[];
}

/** Resolve the default remote from `git remote` output. */
export function resolveDefaultRemote(remotesOutput: string): ResolvedRemote {
  const remotes = remotesOutput
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const remote = remotes.includes("upstream")
    ? "upstream"
    : remotes.includes("origin")
      ? "origin"
      : (remotes[0] ?? null);

  return { remote, remotes };
}

/** Parse `git symbolic-ref refs/remotes/<remote>/HEAD` output. */
export function parseDefaultBranch(ref: string, remote: string): string | null {
  const prefix = `refs/remotes/${remote}/`;

  if (!ref.startsWith(prefix)) return null;

  return ref.slice(prefix.length) || null;
}

/**
 * `[HOST/]OWNER/REPO` for a git remote URL, with the host left out for
 * github.com, or `null` when the URL names no owner and repository.
 */
export function parseRemoteRepository(url: string): string | null {
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(url);

  const parts = scp
    ? { host: scp[1] ?? "", path: scp[2] ?? "" }
    : (() => {
        try {
          const parsed = new URL(url);

          return { host: parsed.hostname, path: parsed.pathname };
        } catch {
          return null;
        }
      })();

  if (!parts) return null;

  const [owner, name] = parts.path
    .replace(/\.git\/?$/, "")
    .split("/")
    .filter(Boolean);

  if (!owner || !name || !parts.host) return null;

  return parts.host === "github.com"
    ? `${owner}/${name}`
    : `${parts.host}/${owner}/${name}`;
}
