import {
  Client,
  Dispatcher1Wrapper,
  EnvHttpProxyAgent,
  Pool,
  fetch as undiciFetch,
  getGlobalDispatcher,
  type buildConnector,
  type Agent,
  type Dispatcher,
} from "undici";
import { EventEmitter } from "node:events";
import { isManagedGoConnection } from "./model-runtime.js";
import type { StoredModel } from "./model-settings.js";

/**
 * Pi CLI already gives each address family two seconds before trying the next
 * one. Node's 250 ms default can abandon a usable but slow route and surface as
 * UND_ERR_CONNECT_TIMEOUT before any HTTP response exists.
 */
export const MANAGED_GO_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS = 2_000;
const connectionTimeoutMs = 10_000;

type Lookup = Extract<buildConnector.BuildOptions, { host?: string }>["lookup"];
interface ModelTransportOptions {
  connectTimeoutMs?: number;
  attemptTimeoutMs?: number;
  lookup?: Lookup;
  factory?: Agent.Options["factory"];
}

export interface ModelTransport {
  /** Fetch with the connection's routing policy. Ordinary SDK calls use their own default fetch. */
  fetchFor(connection: Pick<StoredModel, "baseUrl">, options?: { singleRequest?: boolean }): typeof fetch | undefined;
  close(): Promise<void>;
}

async function fetchThrough(
  dispatcher: Dispatcher,
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  // modelRetryFetch buffers the SDK body and hands over a global Request. The
  // npm Undici package has its own Request class, so convert the same-origin
  // object instead of passing a foreign brand across implementations.
  if (input instanceof Request) {
    const body = input.body ? await input.arrayBuffer() : undefined;
    const request = {
      method: input.method,
      headers: input.headers,
      body,
      redirect: input.redirect,
      ...init,
      signal: init?.signal ?? input.signal,
    } as Parameters<typeof undiciFetch>[1] & { dispatcher: Dispatcher };
    return await undiciFetch(input.url, {
      ...request,
      dispatcher,
    }) as unknown as Response;
  }
  return await undiciFetch(input as Parameters<typeof undiciFetch>[0], {
    ...(init as Parameters<typeof undiciFetch>[1]),
    dispatcher,
  }) as unknown as Response;
}

function singleRequestStatus(status: number) {
  // Fetch resends a GET on 421 despite redirect: manual. Treat 421/407 as
  // list-unavailable statuses, not transport retry or proxy-auth instructions.
  return status === 421 || status === 407 ? 502 : status;
}

function singleRequestDispatcher(dispatcher: Dispatcher) {
  return dispatcher.compose(dispatch => (options, handler) => {
    const single = { ...options, idempotent: false, allowH2: false };
    const onResponseStart: NonNullable<Dispatcher.DispatchHandler["onResponseStart"]> = (controller, status, headers, message) => {
      handler.onResponseStart?.(controller, singleRequestStatus(status), headers, message);
    };
    return dispatch(single, new Proxy(handler, {
      get(target, property) {
        if (property === "onResponseStart") return onResponseStart;
        const callback = Reflect.get(target, property);
        // Fetch's callbacks store state on their original receiver.
        return typeof callback === "function" ? callback.bind(target) : callback;
      },
    }));
  });
}

export const fetchSingleModelRequest: typeof fetch = (input, init) => {
  // Keep Node fetch and the default dispatcher for ordinary connections;
  // the wrapper is local to this request, not a process-wide change.
  const dispatcher = new Dispatcher1Wrapper(singleRequestDispatcher(getGlobalDispatcher()));
  return fetch(input, { ...init, dispatcher } as RequestInit);
};

function transportClient(origin: string | URL, options: Client.Options) {
  const client = new Client(origin, options);
  // Undici reports a reset body through the fetch stream. As in the Pi CLI,
  // do not let the matching internal Client event terminate the process.
  EventEmitter.prototype.on.call(client, "error", () => {});
  return client;
}

export function createModelTransport(options: ModelTransportOptions = {}): ModelTransport {
  let dispatcher: EnvHttpProxyAgent | undefined;
  let managedFetch: typeof fetch | undefined;
  let managedSingleRequest: Dispatcher | undefined;
  let closing: Promise<void> | undefined;

  const ensureDispatcher = () => {
    if (closing) throw new Error("Managed model transport is closed");
    if (!dispatcher) {
      const connectTimeout = options.connectTimeoutMs ?? connectionTimeoutMs;
      const addressSelection = {
        autoSelectFamily: true,
        autoSelectFamilyAttemptTimeout: options.attemptTimeoutMs ?? MANAGED_GO_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS,
      };
      dispatcher = new EnvHttpProxyAgent({
        // Match Pi CLI's fetch semantics without replacing the process globals.
        allowH2: false,
        proxyTunnel: true,
        connectTimeout,
        connect: {
          ...addressSelection,
          lookup: options.lookup,
        },
        // For a tunnel, the proxy resolves the target. Use the same bounded
        // address selection for the local socket to the proxy itself.
        // Undici supplies host/port for the proxy when it calls net.connect.
        proxyTls: addressSelection as buildConnector.BuildOptions,
        // CONNECT has its own HTTP exchange; a connected but silent proxy
        // must not hold a tunnel open for Undici's default headers timeout.
        clientFactory: (origin, opts) => new Pool(origin, { ...opts, headersTimeout: connectTimeout, factory: transportClient }),
        factory: options.factory ?? ((origin, opts) => new Pool(origin, { ...opts, factory: transportClient })),
      });
    }
    return dispatcher;
  };

  return {
    fetchFor(connection, options) {
      if (!isManagedGoConnection(connection)) return undefined;
      if (options?.singleRequest) return (input, init) => {
        const dispatcher = ensureDispatcher();
        managedSingleRequest ??= singleRequestDispatcher(dispatcher);
        return fetchThrough(managedSingleRequest, input, init);
      };
      managedFetch ??= ((input, init) =>
        fetchThrough(ensureDispatcher(), input, init)) as typeof fetch;
      return managedFetch;
    },
    async close() {
      closing ??= (async () => {
        if (dispatcher) await dispatcher.destroy();
      })();
      await closing;
    },
  };
}
