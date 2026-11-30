import { describe, expect, test } from "bun:test";
import { Api, GitHub as GitHubApi } from "@timmo001/effect-gh";
import { GhCommandError } from "@timmo001/effect-gh/cli";
import {
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Schema,
  Scope,
} from "effect";
import { TestClock } from "effect/testing";
import { GitHub } from "@timmo001/effect-context";
import {
  failure,
  isRateLimitRead,
  makeGitHub,
  rateLimitBody,
  testSettings,
  type RecordedRequest,
} from "./helpers/gh.js";

// A typed operation whose result is easy to assert on.
const probe = Api.json(
  { endpoint: "user", method: "GET" },
  Schema.Struct({ login: Schema.String }),
);

const user = { body: { login: "octocat" } };

describe("GitHub", () => {
  test("waits for the first read to sign in, and reports a failed sign-in on each read", async () => {
    let attempts = 0;

    const signIn = Layer.effect(
      GitHubApi,
      Effect.suspend(() => {
        attempts += 1;

        return Effect.fail(
          new GhCommandError({
            executable: "gh",
            exitCode: 1,
            stdout: "",
            stdoutTruncated: false,
            stderr: "You are not logged into any GitHub hosts.\n",
            stderrTruncated: false,
          }),
        );
      }),
    );

    const github = await Effect.runPromise(
      Effect.gen(function* () {
        const scope = yield* Scope.make();

        const services = yield* Layer.buildWithScope(
          GitHub.layer(testSettings, signIn),
          scope,
        );

        return Context.get(services, GitHub);
      }),
    );

    expect(attempts).toBe(0);

    const error = await Effect.runPromise(
      github.read("probe", probe).pipe(Effect.flip),
    );

    expect(error).toHaveProperty("_tag", "GitHubError");
    expect(error).toMatchObject({
      operation: "probe",
      reason: "sign_in",
      retryable: false,
      rateLimited: false,
    });
    expect(error.message).toContain(
      "You are not logged into any GitHub hosts.",
    );
    expect(attempts).toBe(1);
  });

  test("checks and caches the REST API rate limit", async () => {
    const paths: string[] = [];

    const github = await makeGitHub((request) => {
      paths.push(request.path);

      return isRateLimitRead(request) ? { body: rateLimitBody(100) } : user;
    });

    expect(await Effect.runPromise(github.read("first", probe))).toEqual({
      login: "octocat",
    });
    expect(await Effect.runPromise(github.read("second", probe))).toEqual({
      login: "octocat",
    });
    expect(paths).toEqual(["rate_limit", "user", "user"]);
  });

  test("continues when the rate-limit check fails", async () => {
    const paths: string[] = [];

    const github = await makeGitHub((request) => {
      paths.push(request.path);

      return isRateLimitRead(request) ? failure(502, "Bad Gateway") : user;
    });

    expect(
      await Effect.runPromise(github.read("probe", probe, { retries: 0 })),
    ).toEqual({ login: "octocat" });
    expect(paths).toEqual(["rate_limit", "user"]);
  });

  test("rejects an exhausted rate limit before running the operation", async () => {
    const paths: string[] = [];

    const github = await makeGitHub((request) => {
      paths.push(request.path);

      return { body: rateLimitBody(0) };
    });

    const error = await Effect.runPromise(
      github.read("probe", probe).pipe(Effect.flip),
    );

    expect(error).toHaveProperty("_tag", "GitHubError");
    expect(error).toMatchObject({
      operation: "probe",
      reason: "rate_limit",
      status: null,
      retryable: false,
      rateLimited: true,
    });
    expect(error.message).toContain(
      "GitHub REST API rate limit exhausted; resets at",
    );
    expect(paths).toEqual(["rate_limit"]);
  });

  test("can bypass rate-limit checks", async () => {
    const paths: string[] = [];

    const github = await makeGitHub((request) => {
      paths.push(request.path);

      return user;
    });

    await Effect.runPromise(
      github.read("probe", probe, { checkRateLimit: false }),
    );

    expect(paths).toEqual(["user"]);
  });

  test("classifies rate-limited and transient failures", async () => {
    const github = await makeGitHub(() =>
      failure(403, "You have exceeded a secondary rate limit"),
    );

    const error = await Effect.runPromise(
      github
        .read("probe", probe, { checkRateLimit: false, retries: 0 })
        .pipe(Effect.flip),
    );

    expect(error).toHaveProperty("_tag", "GitHubError");
    expect(error).toMatchObject({
      operation: "probe",
      reason: "http",
      status: 403,
      retryable: true,
      rateLimited: true,
    });
    expect(error.message).toContain("secondary rate limit");
  });

  test("does not retry permanent failures", async () => {
    let attempts = 0;

    const github = await makeGitHub(() => {
      attempts += 1;

      return failure(401, "Bad credentials");
    });

    const error = await Effect.runPromise(
      github
        .read("probe", probe, { checkRateLimit: false, retries: 2 })
        .pipe(Effect.flip),
    );

    expect(attempts).toBe(1);
    expect(error).toMatchObject({
      status: 401,
      retryable: false,
      rateLimited: false,
    });
    expect(error.message).toContain("Bad credentials");
  });

  test("retries transient failures", async () => {
    let attempts = 0;

    const github = await makeGitHub(() => {
      attempts += 1;

      return attempts === 1 ? failure(503, "Service Unavailable") : user;
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const clock = yield* Clock.Clock;
        const retryStarted = yield* Deferred.make<void>();

        const fiber = yield* github
          .read("probe", probe, { checkRateLimit: false, retries: 1 })
          .pipe(
            Effect.provideService(Clock.Clock, {
              currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
              currentTimeMillis: clock.currentTimeMillis,
              currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
              currentTimeNanos: clock.currentTimeNanos,
              monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
              monotonicTimeNanos: clock.monotonicTimeNanos,
              sleep: (duration) =>
                Duration.toMillis(duration) === 1000
                  ? Deferred.succeed(retryStarted, undefined).pipe(
                      Effect.andThen(clock.sleep(duration)),
                    )
                  : clock.sleep(duration),
            }),
            Effect.forkChild,
          );

        yield* Deferred.await(retryStarted);
        yield* TestClock.adjust("1 second");

        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(result).toEqual({ login: "octocat" });
    expect(attempts).toBe(2);
  });

  test("invalidates the cached snapshot after a rate-limited read", async () => {
    let rateLimitChecks = 0;
    let reads = 0;

    const github = await makeGitHub((request: RecordedRequest) => {
      if (isRateLimitRead(request)) {
        rateLimitChecks += 1;

        return { body: rateLimitBody(100) };
      }

      reads += 1;

      return reads === 1 ? failure(403, "API rate limit exceeded") : user;
    });

    await Effect.runPromise(
      github.read("probe", probe, { retries: 0 }).pipe(Effect.flip),
    );
    expect(
      await Effect.runPromise(github.read("probe", probe, { retries: 0 })),
    ).toEqual({ login: "octocat" });

    expect(rateLimitChecks).toBe(2);
    expect(reads).toBe(2);
  });

  test("re-checks the rate limit before a retry and stops when it is exhausted", async () => {
    let rateLimitChecks = 0;
    let reads = 0;

    const github = await makeGitHub((request) => {
      if (isRateLimitRead(request)) {
        rateLimitChecks += 1;

        return { body: rateLimitBody(rateLimitChecks === 1 ? 100 : 0) };
      }

      reads += 1;

      return failure(403, "API rate limit exceeded");
    });

    const error = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* github
          .read("probe", probe, { retries: 1 })
          .pipe(Effect.flip, Effect.forkChild);

        yield* Effect.yieldNow.pipe(Effect.repeat({ times: 20 }));
        yield* TestClock.adjust("1 second");

        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(reads).toBe(1);
    expect(rateLimitChecks).toBe(2);
    expect(error).toMatchObject({
      reason: "rate_limit",
      rateLimited: true,
      retryable: false,
    });
    expect(error.message).toContain("rate limit exhausted");
  });

  test("reports an undecodable response as a non-retryable GitHub error", async () => {
    const github = await makeGitHub(() => ({ body: { unexpected: true } }));

    const error = await Effect.runPromise(
      github.read("probe", probe, { checkRateLimit: false }).pipe(Effect.flip),
    );

    expect(error).toHaveProperty("_tag", "GitHubError");
    expect(error).toMatchObject({
      operation: "probe",
      reason: "decode",
      status: null,
      retryable: false,
      rateLimited: false,
    });
  });
});
