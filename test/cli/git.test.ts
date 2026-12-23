import { expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const binary = new URL("../../dist/context", import.meta.url).pathname;

const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

async function git(cwd: string, ...args: string[]) {
  const child = Bun.spawn(["git", ...args], {
    cwd,
    env: gitEnv,
    stdout: "ignore",
    stderr: "inherit",
  });

  expect(await child.exited).toBe(0);
}

async function contextGit(cwd: string, path = process.env.PATH) {
  const child = Bun.spawn([binary, "git", "--json"], {
    cwd,
    env: { ...gitEnv, PATH: path },
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  expect(stderr).toBe("");
  expect(exitCode).toBe(0);

  return JSON.parse(stdout);
}

async function withDirectory(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "context-git-"));

  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function initialise(directory: string) {
  await git(directory, "init", "-q", "-b", "trunk");
  await git(directory, "commit", "-q", "--allow-empty", "-m", "Initial");
  await git(
    directory,
    "remote",
    "add",
    "origin",
    "https://github.com/owner/repo.git",
  );
}

async function resolveOriginHead(directory: string) {
  await git(directory, "update-ref", "refs/remotes/origin/trunk", "HEAD");
  await git(
    directory,
    "symbolic-ref",
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/trunk",
  );
}

// Answers every `gh` call with the same search page, and records that it ran.
async function fakeGh(directory: string, pulls: readonly unknown[]) {
  const response = join(directory, "response.json");
  const gh = join(directory, "gh");

  await writeFile(
    response,
    JSON.stringify({
      data: {
        search: {
          nodes: pulls,
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    }),
  );
  await writeFile(
    gh,
    `#!/bin/sh\ntouch '${directory}/called'\ncat '${response}'\n`,
  );
  await chmod(gh, 0o755);

  return {
    path: `${directory}:${process.env.PATH}`,
    called: () => Bun.file(join(directory, "called")).exists(),
  };
}

test("context git outside a repository", async () => {
  await withDirectory(async (directory) => {
    expect(await contextGit(directory)).toEqual({
      inRepo: false,
      pullRequest: null,
      truncations: [],
      warnings: [],
    });
  });
});

test("context git on a detached HEAD", async () => {
  await withDirectory(async (directory) => {
    await withDirectory(async (tools) => {
      await initialise(directory);
      await resolveOriginHead(directory);
      await git(directory, "checkout", "-q", "--detach");
      const gh = await fakeGh(tools, []);

      expect(await contextGit(directory, gh.path)).toMatchObject({
        branchMetadata: {
          currentBranch: "",
          defaultBranch: "trunk",
          onDefaultBranch: false,
        },
        pullRequest: null,
      });
      expect(await gh.called()).toBe(false);
    });
  });
});

test("context git with no origin/HEAD", async () => {
  await withDirectory(async (directory) => {
    await withDirectory(async (tools) => {
      await initialise(directory);
      const gh = await fakeGh(tools, []);
      const context = await contextGit(directory, gh.path);

      expect(context.branchMetadata).toMatchObject({
        defaultRemote: "origin",
        defaultBranch: null,
        baseRef: null,
        onDefaultBranch: null,
      });
      expect(context.warnings).toContain(
        "Skipped work-scope collection: default branch is unresolved.",
      );
      expect(context.warnings).toContain(
        "Skipped pull request collection: default branch is unresolved.",
      );
      expect(await gh.called()).toBe(false);
    });
  });
});

test("context git picks the open pull request for the branch", async () => {
  const pull = {
    number: 42,
    state: "OPEN",
    title: "Improve context",
    url: "https://github.com/owner/repo/pull/42",
    isDraft: false,
    mergeStateStatus: "CLEAN",
    headRefName: "feature",
    baseRefName: "trunk",
    reviewDecision: "REVIEW_REQUIRED",
    body: "Description",
    comments: { nodes: [] },
    reviews: { nodes: [] },
    labels: { nodes: [] },
  };

  await withDirectory(async (directory) => {
    await withDirectory(async (tools) => {
      await initialise(directory);
      await resolveOriginHead(directory);
      await git(directory, "checkout", "-q", "-b", "feature");

      const gh = await fakeGh(tools, [
        { ...pull, number: 50, headRefName: "feature-two" },
        { ...pull, number: 41, state: "MERGED" },
        pull,
      ]);

      const context = await contextGit(directory, gh.path);

      expect(context.pullRequest.summary.number).toBe(42);
    });
  });
});
