// The setup page's server: what it answers on the home network, and when it says setup is over. setup.mts starts it on port 80.
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { SetupFlow } from "./setup-flow.mts";
import { validZone } from "./timezone-rules.mts";

const FILES: Readonly<Record<string, readonly [name: string, type: string]>> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/setup.js": ["setup.js", "text/javascript; charset=utf-8"],
  "/setup.css": ["setup.css", "text/css; charset=utf-8"],
  "/logo.svg": ["logo.svg", "image/svg+xml"],
};
const HEADERS = {
  "content-security-policy": "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};
const MAX_BODY = 1024;
/** How often the box looks whether setup has run its course. */
export const WATCH_MS = 2000;

export interface SetupServerOptions {
  /** The folder of the page's files. */
  readonly page: string;
  /** Called once, when setup has run its course, whether or not the owner's phone is still on the page. */
  readonly onFinished: () => void;
  readonly watchMs?: number;
  /** Whether a request came to an address the page must not answer on. By default, the box's own tailnet addresses. */
  readonly refuse?: (localAddress: string | undefined) => boolean;
  /** Where the time zone the owner's phone gives goes. Without it, first setup's alone is the page for it: recovery changes no zone. */
  readonly onTimezone?: (zone: string) => void | Promise<void>;
}

/**
 * Whether an address is one of Tailscale's: 100.64.0.0/10, or fd7a:115c:a1e0::/48, in either family's form. The page is for the
 * home network, and listens on every interface: once the box has joined the tailnet it would answer there too, though only
 * with the code. It's no business of the tailnet's.
 */
export function onTailnet(address: string | undefined): boolean {
  const bare = (address ?? "").toLowerCase().replace(/^::ffff:/, "");
  const octets = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(bare);
  if (octets !== null) return Number(octets[1]) === 100 && Number(octets[2]) >= 64 && Number(octets[2]) <= 127;
  return bare.startsWith("fd7a:115c:a1e0:");
}

export function setupServer(flow: SetupFlow, { page, onFinished, watchMs = WATCH_MS, refuse = onTailnet, onTimezone }: SetupServerOptions): Server {
  const server = createServer((request, response) => {
    if (refuse(request.socket.localAddress)) return void end(response, 404);
    void answer(request, response, flow, page, onTimezone).catch(() => end(response, 500));
  });
  // The box decides when setup is over, by asking Mayfly and Tailscale, not by the page being polled one last time: the owner's
  // phone leaves the page to open Mayfly, and on Android Tailscale's VPN may keep it from this address after that.
  let asking = false;
  const watching = setInterval(() => {
    if (asking) return;
    asking = true;
    flow
      .finished()
      .then((finished) => {
        if (finished) {
          clearInterval(watching);
          onFinished();
        }
      })
      .catch(() => undefined)
      .finally(() => (asking = false));
  }, watchMs);
  server.on("close", () => clearInterval(watching));
  return server;
}

async function answer(request: IncomingMessage, response: ServerResponse, flow: SetupFlow, page: string, onTimezone: SetupServerOptions["onTimezone"]): Promise<void> {
  for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
  const path = new URL(request.url ?? "/", "http://pond.local").pathname;
  const route = `${request.method} ${path}`;
  if (route === "POST /code") return enter(request, response, flow);
  if (route === "GET /mode") return json(response, 200, { recovery: flow.recovery });
  if (route === "GET /step" || route === "POST /confirm" || route === "POST /keep-expiry" || route === "POST /timezone") {
    if (!flow.allows(/^Bearer ([\w-]+)$/.exec(request.headers.authorization ?? "")?.[1])) return end(response, 401);
    if (route === "POST /confirm") return confirm(request, response, flow);
    if (route === "POST /timezone") return timezone(request, response, onTimezone);
    if (route === "POST /keep-expiry") {
      flow.keepExpiry();
      return end(response, 204);
    }
    return json(response, 200, await flow.step());
  }
  const file = request.method === "GET" ? FILES[path] : undefined;
  if (file === undefined) return end(response, 404);
  response.writeHead(200, { "content-type": file[1] }).end(await readFile(join(page, file[0])));
}

async function enter(request: IncomingMessage, response: ServerResponse, flow: SetupFlow): Promise<void> {
  const { code } = ((await bodyOf(request)) ?? {}) as { code?: unknown };
  if (typeof code !== "string") return end(response, 400);
  const entry = await flow.enter(code);
  if ("token" in entry) return json(response, 200, { token: entry.token });
  if (entry.refused === "locked") return json(response, 429, { retryIn: entry.retryIn });
  end(response, 403);
}

async function confirm(request: IncomingMessage, response: ServerResponse, flow: SetupFlow): Promise<void> {
  const { yours } = ((await bodyOf(request)) ?? {}) as { yours?: unknown };
  if (typeof yours !== "boolean") return end(response, 400);
  await flow.confirm(yours);
  end(response, 204);
}

// The owner's phone says where it is, once, so updates switch at their night. A name that isn't one is refused here, and again by
// the unit that applies it, which also needs it to be in the database.
async function timezone(request: IncomingMessage, response: ServerResponse, onTimezone: SetupServerOptions["onTimezone"]): Promise<void> {
  const zone = validZone(((await bodyOf(request)) as { timezone?: unknown } | undefined)?.timezone);
  if (zone === undefined) return end(response, 400);
  await onTimezone?.(zone);
  end(response, 204);
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of request as AsyncIterable<Buffer>) {
    text += chunk.toString("utf8");
    if (text.length > MAX_BODY) return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function json(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

function end(response: ServerResponse, status: number): void {
  if (!response.headersSent) response.writeHead(status);
  response.end();
}
