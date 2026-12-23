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

/** The path of a remote URL on github.com, in scp or `scheme://` form. */
function gitHubPath(url: string): string | null {
  const scp = /^(?:[^@/:]+@)?github\.com:(?!\/)(.+)$/i.exec(url);

  if (scp) return scp[1] ?? null;

  if (!/^(?:https?|ssh|git|git\+ssh|ssh\+git):\/\//i.test(url)) return null;

  try {
    const parsed = new URL(url);

    return parsed.hostname.toLowerCase() === "github.com"
      ? parsed.pathname
      : null;
  } catch {
    return null;
  }
}

/**
 * `OWNER/REPO` for a git remote URL on github.com, or `null` for any other host
 * and whenever the host is in doubt.
 */
export function parseGitHubRepository(url: string): string | null {
  // git and URL parsers read backslashes and spaces differently.
  if (/[\\\s]/.test(url)) return null;

  const segments = gitHubPath(url)
    ?.replace(/\.git\/?$/, "")
    .split("/")
    .filter(Boolean);

  return segments?.length === 2 &&
    segments.every((segment) => /^[\w.-]+$/.test(segment))
    ? segments.join("/")
    : null;
}
