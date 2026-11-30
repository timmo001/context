import {
  GitHub as GitHubApi,
  httpStatus,
  isRateLimited,
  isTransient,
  RateLimit,
  type GitHubError as GitHubApiError,
} from "@timmo001/effect-gh";
import type { GhError } from "@timmo001/effect-gh/cli";
import {
  Cache,
  Context,
  Duration,
  Effect,
  Layer,
  Match,
  Option,
  Schedule,
  Schema,
  Scope,
} from "effect";

/** Retry and rate-limit settings, read once at the composition root. */
export interface GitHubSettings {
  /** Default retries after the initial attempt. */
  readonly retries: number;
  /** How long a REST rate-limit snapshot stays fresh. */
  readonly rateLimitTtlSeconds: number;
  /** Requests that must remain before a request is allowed to run. */
  readonly rateLimitMinRemaining: number;
  /** Longest wait for a rate-limit reset before failing instead. */
  readonly rateLimitMaxWaitSeconds: number;
}

/** GitHub retry and rate-limit settings used when a caller doesn't override them. */
export const GITHUB_DEFAULTS: GitHubSettings = {
  retries: 2,
  rateLimitTtlSeconds: 60,
  rateLimitMinRemaining: 0,
  rateLimitMaxWaitSeconds: 60,
};

/** Domain error for GitHub API operations. */
class GitHubError extends Schema.TaggedError<GitHubError>()("GitHubError", {
  /** The operation's label. */
  operation: Schema.String,
  reason: Schema.Literals([
    "http",
    "graphql",
    "network",
    "timeout",
    "decode",
    "invalid_options",
    "rate_limit",
    "sign_in",
  ]),
  /** The HTTP status, when GitHub answered with one. */
  status: Schema.NullOr(Schema.Int),
  message: Schema.String,
  retryable: Schema.Boolean,
  rateLimited: Schema.Boolean,
}) {}

/** Options for GitHub operations. */
interface GitHubCommandOptions {
  /** Number of retries after the initial attempt. */
  readonly retries?: number;
  /** Whether to check REST API rate-limit state before the operation. */
  readonly checkRateLimit?: boolean;
}

/** Service interface for all GitHub API communication. */
export interface GitHubService {
  /**
   * Run a typed effect-gh read with a rate-limit check and retries of
   * transient failures. `label` names the operation in errors.
   */
  readonly read: <A, R>(
    label: string,
    operation: Effect.Effect<A, GitHubApiError, R>,
    opts?: GitHubCommandOptions,
  ) => Effect.Effect<A, GitHubError, Exclude<R, GitHubApi>>;
}

/** Effect service for GitHub API communication. */
export class GitHub extends Context.Service<GitHub, GitHubService>()("GitHub") {
  /**
   * Reads through `api`, built on the first read rather than with this layer,
   * so commands that never reach GitHub don't need gh signed in. A failure to
   * build it fails each read with a sign-in error instead.
   */
  static readonly layer = <RApi>(
    settings: GitHubSettings,
    api: Layer.Layer<GitHubApi, GhError, RApi>,
  ) =>
    Layer.effect(
      GitHub,
      Effect.gen(function* () {
        const scope = yield* Scope.Scope;
        const services = yield* Effect.context<RApi>();

        const connect = yield* Effect.cached(
          Layer.buildWithScope(api, scope).pipe(
            Effect.provideContext(services),
            Effect.map((services) => Context.get(services, GitHubApi)),
            Effect.flatMap((service) =>
              RateLimit.cached(
                Duration.seconds(settings.rateLimitTtlSeconds),
              ).pipe(
                Effect.provideService(GitHubApi, service),
                Effect.map((rateLimits) => ({ service, rateLimits })),
              ),
            ),
          ),
        );

        const read: GitHubService["read"] = (label, operation, opts) =>
          connect.pipe(
            Effect.mapError((error) => signInError(label, error)),
            Effect.flatMap(({ service, rateLimits }) => {
              const guard = RateLimit.guard(rateLimits, {
                minRemaining: settings.rateLimitMinRemaining,
                maxWait: Duration.seconds(settings.rateLimitMaxWaitSeconds),
              }).pipe(
                Effect.mapError(
                  (exhausted) =>
                    new GitHubError({
                      operation: label,
                      reason: "rate_limit",
                      status: null,
                      message: `GitHub REST API rate limit exhausted; resets at ${new Date(exhausted.reset * 1000).toISOString()}`,
                      retryable: false,
                      rateLimited: true,
                    }),
                ),
              );

              // Every attempt, including retries, checks the rate limit first.
              const attempt = operation.pipe(
                Effect.tapError((error) =>
                  isRateLimited(error)
                    ? Cache.invalidate(rateLimits, "core")
                    : Effect.void,
                ),
                Effect.mapError((error) => toGitHubError(label, error)),
              );

              return (
                opts?.checkRateLimit === false
                  ? attempt
                  : guard.pipe(Effect.andThen(attempt))
              ).pipe(
                Effect.retry({
                  times: opts?.retries ?? settings.retries,
                  schedule: Schedule.exponential("1 second"),
                  while: (error) => error.retryable,
                }),
                Effect.provideService(GitHubApi, service),
              );
            }),
          );

        return GitHub.of({ read });
      }),
    );
}

function causeMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function signInError(label: string, error: GhError): GitHubError {
  const detail = Match.value(error).pipe(
    Match.tag("GhCommandError", (error) => error.stderr.trim()),
    Match.tag(
      "GhTimeoutError",
      (error) => `gh timed out after ${error.timeoutMs}ms`,
    ),
    Match.tag(
      "GhOutputLimitError",
      (error) => `gh output passed ${error.limitBytes} bytes`,
    ),
    Match.tag(
      "GhPlatformError",
      "GhDecodeError",
      "GhInvalidOptionsError",
      (error) => causeMessage(error.cause),
    ),
    Match.exhaustive,
  );

  return new GitHubError({
    operation: label,
    reason: "sign_in",
    status: null,
    message: `Couldn't read the gh CLI's GitHub token: ${detail || error._tag}`,
    retryable: false,
    rateLimited: false,
  });
}

function toGitHubError(label: string, error: GitHubApiError): GitHubError {
  const details = Match.value(error).pipe(
    Match.tag("GitHubHttpError", (error) => ({
      reason: "http" as const,
      message: `GitHub answered ${error.status}: ${error.message}`,
    })),
    Match.tag("GitHubGraphQLError", (error) => ({
      reason: "graphql" as const,
      message: error.errors.map((entry) => entry.message).join("; "),
    })),
    Match.tag("GitHubNetworkError", (error) => ({
      reason: "network" as const,
      message: `GitHub could not be reached: ${causeMessage(error.cause)}`,
    })),
    Match.tag("GitHubTimeoutError", (error) => ({
      reason: "timeout" as const,
      message: `GitHub didn't answer within ${error.timeoutMs}ms`,
    })),
    Match.tag("GitHubDecodeError", (error) => ({
      reason: "decode" as const,
      message: `GitHub's response was not the expected shape: ${causeMessage(error.cause)}`,
    })),
    Match.tag("GitHubInvalidOptionsError", "GitHubFileError", (error) => ({
      reason: "invalid_options" as const,
      message: causeMessage(error.cause),
    })),
    Match.exhaustive,
  );

  return new GitHubError({
    operation: label,
    ...details,
    status: Option.getOrNull(httpStatus(error)),
    retryable: isTransient(error),
    rateLimited: isRateLimited(error),
  });
}
