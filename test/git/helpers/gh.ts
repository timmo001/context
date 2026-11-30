import { NodeServices } from "@effect/platform-node";
import { layerHttpClient } from "@timmo001/effect-gh";
import { Context, Effect, Layer, Predicate, Redacted, Scope } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import {
  GitHub,
  type GitHubService,
  type GitHubSettings,
} from "@timmo001/effect-context";

export const testSettings: GitHubSettings = {
  retries: 2,
  rateLimitTtlSeconds: 60,
  rateLimitMinRemaining: 0,
  rateLimitMaxWaitSeconds: 60,
};

/** A request as the fake HTTP client saw it. */
export interface RecordedRequest {
  readonly method: string;
  /** The path and query without the leading slash, such as `rate_limit` or `graphql`. */
  readonly path: string;
  /** The parsed JSON body, or undefined when there is none. */
  readonly body:
    | {
        readonly query?: string;
        readonly variables?: Readonly<Record<string, string | number | null>>;
      }
    | undefined;
}

/** One answer. A string `body` is sent as is and anything else as JSON. */
export interface FakeResponse {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
}

export const isRateLimitRead = (request: RecordedRequest) =>
  request.path === "rate_limit";

export const rateLimitBody = (remaining: number, reset = 9_999_999_999) => {
  const resource = { limit: 5000, used: 5000 - remaining, remaining, reset };

  return { resources: { core: resource, graphql: resource, search: resource } };
};

/** The GraphQL answer to a pull request search. */
export const searchData = (nodes: readonly unknown[]): FakeResponse => ({
  body: {
    data: {
      search: { nodes, pageInfo: { hasNextPage: false, endCursor: null } },
    },
  },
});

/** A GitHub error answer with `status` and `message`. */
export const failure = (
  status: number,
  message: string,
  headers: Readonly<Record<string, string>> = {},
): FakeResponse => ({ status, headers, body: { message } });

const recordRequest = (
  request: Parameters<Parameters<typeof HttpClient.make>[0]>[0],
  url: URL,
): RecordedRequest => {
  const body = request.body;

  const text = Predicate.isTagged(body, "Uint8Array")
    ? new TextDecoder().decode(body.body)
    : undefined;

  return {
    method: request.method,
    path: `${url.pathname.replace(/^\//, "")}${url.search}`,
    body: text === undefined ? undefined : JSON.parse(text),
  };
};

/** The effect-gh layer over a fake HTTP client that answers with `respond`. */
export function fakeApi(respond: (request: RecordedRequest) => FakeResponse) {
  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const response = respond(recordRequest(request, url));
      const body = response.body;

      return HttpClientResponse.fromWeb(
        request,
        new Response(
          Predicate.isString(body) ? body : JSON.stringify(body ?? {}),
          { status: response.status ?? 200, headers: { ...response.headers } },
        ),
      );
    }),
  );

  return layerHttpClient({ token: Redacted.make("test-token") }).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    Layer.provide(NodeServices.layer),
  );
}

/** A {@link GitHub} service that reads through a fake HTTP client. */
export async function makeGitHub(
  respond: (request: RecordedRequest) => FakeResponse,
): Promise<GitHubService> {
  return Effect.runPromise(
    Effect.gen(function* () {
      // Left open, since the service builds its API client on the first read.
      const scope = yield* Scope.make();

      const services = yield* Layer.buildWithScope(
        GitHub.layer(testSettings, fakeApi(respond)),
        scope,
      );

      return Context.get(services, GitHub);
    }),
  );
}
