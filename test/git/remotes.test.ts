import { describe, expect, test } from "bun:test";
import { parseGitHubRepository } from "../../packages/effect-context/src/git/remotes.js";

describe("parseGitHubRepository", () => {
  test.each([
    "git@github.com:owner/repo.git",
    "github.com:owner/repo",
    "ssh://git@github.com/owner/repo.git",
    "https://github.com/owner/repo.git",
    "https://user:secret@GitHub.com/owner/repo/",
  ])("reads %s", (url) => {
    expect(parseGitHubRepository(url)).toBe("owner/repo");
  });

  test.each([
    "https://gitlab.example.invalid/owner/repo.git",
    "https://github.com.example.invalid/owner/repo",
    "https://github.com@example.invalid/owner/repo",
    "https://github.com:secret@example.invalid/owner/repo",
    String.raw`https://example.invalid\@github.com/owner/repo`,
    "github.com:secret@example.invalid/owner/repo",
    "demo:secret@github.com/owner/repo",
    "file://github.com/owner/repo",
    "../owner/repo",
  ])("refuses %s", (url) => {
    expect(parseGitHubRepository(url)).toBeNull();
  });
});
