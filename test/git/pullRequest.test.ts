import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  collectPullRequest,
  GIT_CONTEXT_DEFAULTS,
  GitHub,
  PR_LIMITS,
  type GitHubService,
} from "@timmo001/effect-context";
import {
  failure,
  makeGitHub,
  searchData,
  type FakeResponse,
  type RecordedRequest,
} from "./helpers/gh.js";

const target = { repository: "owner/repo", branch: "feature" };

const pullResponse = {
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

const conclusions = {
  pass: { status: "COMPLETED", conclusion: "SUCCESS" },
  fail: { status: "COMPLETED", conclusion: "FAILURE" },
  pending: { status: "IN_PROGRESS", conclusion: null },
} as const;

const checkRun = (name: string, bucket: keyof typeof conclusions) => ({
  isRequired: false,
  name,
  ...conclusions[bucket],
  detailsUrl: null,
  checkSuite: { workflowRun: null },
});

const checksData = (contexts: readonly unknown[]): FakeResponse => ({
  body: {
    data: {
      repository: {
        pullRequest: {
          commits: {
            nodes: [
              {
                commit: {
                  statusCheckRollup: { contexts: { nodes: contexts } },
                },
              },
            ],
          },
        },
      },
    },
  },
});

const isChecksQuery = (request: RecordedRequest) =>
  request.body?.query?.includes("statusCheckRollup") === true;

function respondWith(
  pulls: readonly unknown[],
  checks: FakeResponse = checksData([]),
) {
  return (request: RecordedRequest) =>
    isChecksQuery(request) ? checks : searchData(pulls);
}

function collect(github: GitHubService, options = GIT_CONTEXT_DEFAULTS) {
  return Effect.runPromise(
    collectPullRequest(options, target).pipe(
      Effect.provideService(GitHub, github),
    ),
  );
}

describe("collectPullRequest", () => {
  test("finds the branch's pull request and reads its checks", async () => {
    const requests: RecordedRequest[] = [];

    const github = await makeGitHub((request) => {
      requests.push(request);

      return respondWith(
        [pullResponse],
        checksData([checkRun("build", "pass")]),
      )(request);
    });

    const result = await collect(github, {
      ...GIT_CONTEXT_DEFAULTS,
      labels: true,
      comments: true,
      reviews: true,
      checks: true,
    });

    expect(requests.map((request) => request.path)).toEqual([
      "graphql",
      "graphql",
    ]);
    expect(requests[0]?.body?.variables).toMatchObject({
      q: "repo:owner/repo is:pr head:feature sort:created-desc",
    });
    expect(requests[1]?.body?.variables).toEqual({
      owner: "owner",
      name: "repo",
      number: 42,
    });
    expect(result.data?.summary.number).toBe(42);
    expect(result.data?.checks).toBe("build\tpass");
    expect(result.warnings).toEqual([]);
  });

  test("prefers an open pull request with the exact branch name", async () => {
    const github = await makeGitHub(
      respondWith([
        { ...pullResponse, number: 50, headRefName: "feature-two" },
        { ...pullResponse, number: 41, state: "MERGED" },
        pullResponse,
      ]),
    );

    expect((await collect(github)).data?.summary.number).toBe(42);
  });

  test("silently handles branches without a pull request", async () => {
    const github = await makeGitHub(respondWith([]));

    expect(await collect(github)).toEqual({ data: null, warnings: [] });
  });

  test("reports unexpected GitHub failures", async () => {
    const github = await makeGitHub(() => failure(401, "Bad credentials"));

    const result = await collect(github);

    expect(result.data).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toStartWith("Unable to read PR details:");
    expect(result.warnings[0]).toContain("Bad credentials");
  });

  test("reports responses that do not match the pull request fields", async () => {
    for (const response of [
      "unexpected",
      { number: 42, headRefName: "feature" },
      { ...pullResponse, state: 123, labels: { nodes: [false] } },
    ]) {
      const github = await makeGitHub(respondWith([response]));

      const result = await collect(github);

      expect(result.data).toBeNull();
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toStartWith("Unable to read PR details:");
    }
  });

  test.each(["fail", "pending"] as const)(
    "keeps %s checks as data",
    async (bucket) => {
      const github = await makeGitHub(
        respondWith([pullResponse], checksData([checkRun("build", bucket)])),
      );

      const result = await collect(github, {
        ...GIT_CONTEXT_DEFAULTS,
        checks: true,
      });

      expect(result.data?.checks).toBe(`build\t${bucket}`);
      expect(result.warnings).toEqual([]);
    },
  );

  test("warns when the checks can't be read", async () => {
    const github = await makeGitHub(
      respondWith([pullResponse], failure(502, "Bad Gateway")),
    );

    const result = await collect(github, {
      ...GIT_CONTEXT_DEFAULTS,
      checks: true,
    });

    expect(result.data?.summary.number).toBe(42);
    expect(result.data?.checks).toBeUndefined();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toStartWith("Unable to read PR checks:");
  });

  test("bounds every optional text section and aggregate list", async () => {
    const comments = Array.from(
      { length: PR_LIMITS.comments + 1 },
      (_, index) => ({
        author: { login: `commenter-${index}` },
        createdAt: "2026-01-01T00:00:00Z",
        body: "c".repeat(PR_LIMITS.itemBody + 1),
      }),
    );

    const reviews = Array.from(
      { length: PR_LIMITS.reviews + 1 },
      (_, index) => ({
        author: { login: `reviewer-${index}` },
        state: "COMMENTED",
        submittedAt: "2026-01-01T00:00:00Z",
        body: "r".repeat(PR_LIMITS.itemBody + 1),
      }),
    );

    const labels = Array.from({ length: PR_LIMITS.labels + 1 }, (_, index) => ({
      name: `label-${index}`,
    }));

    const checks = Array.from(
      { length: Math.ceil(PR_LIMITS.checks / 8) + 1 },
      (_, index) => checkRun(`check-${index}`, "pass"),
    );

    const github = await makeGitHub(
      respondWith(
        [
          {
            ...pullResponse,
            title: "t".repeat(PR_LIMITS.title + 1),
            url: `https://github.com/owner/repo/pull/42?${"u".repeat(PR_LIMITS.url)}`,
            body: "d".repeat(PR_LIMITS.body + 1),
            comments: { nodes: comments },
            reviews: { nodes: reviews },
            labels: { nodes: labels },
          },
        ],
        checksData(checks),
      ),
    );

    const result = await collect(github, {
      ...GIT_CONTEXT_DEFAULTS,
      labels: true,
      comments: true,
      reviews: true,
      checks: true,
    });

    expect(result.data).not.toBeNull();

    if (!result.data) throw new Error("Expected pull request data");
    expect(result.data.summary.title).toHaveLength(PR_LIMITS.title);
    expect(result.data.summary.url).toHaveLength(PR_LIMITS.url);
    expect(result.data.description).toHaveLength(PR_LIMITS.body);
    expect(result.data.labels).toHaveLength(PR_LIMITS.labels);
    expect(result.data.comments).toHaveLength(PR_LIMITS.comments);
    expect(result.data.reviews).toHaveLength(PR_LIMITS.reviews);
    expect(result.data.checks).toHaveLength(PR_LIMITS.checks);
    expect(
      result.data.comments?.reduce(
        (total, comment) => total + comment.body.length,
        0,
      ) ?? 0,
    ).toBeLessThanOrEqual(PR_LIMITS.collectionText);
    expect(
      result.data.reviews?.reduce(
        (total, review) => total + review.body.length,
        0,
      ) ?? 0,
    ).toBeLessThanOrEqual(PR_LIMITS.collectionText);
    expect(result.data.truncations.map((notice) => notice.path)).toEqual(
      expect.arrayContaining([
        "summary.title",
        "summary.url",
        "description",
        "labels",
        "comments",
        "reviews",
        "checks",
      ]),
    );
    expect(result.warnings.length).toBe(result.data.truncations.length);
  });
});
