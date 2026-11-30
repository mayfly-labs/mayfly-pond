// The setup page, on the home network as pond.local until setup is done: it takes the setup code, joins the box to the
// owner's tailnet, and hands their phone the link that pairs it with Mayfly. Then it ends, and the box closes the home network.
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { mayflyAt } from "./mayfly.mts";
import { setupFlow, type SetupFlow } from "./setup-flow.mts";
import { tailscale } from "./tailnet.mts";

const PAGE = new URL("page/", import.meta.url).pathname;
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
// Long enough for the page to hear that setup is done before the page goes.
const LINGER_MS = 5000;

// systemd hands the code over as a credential: setup itself can read nothing of the box's.
const code = (await readFile(join(process.env.CREDENTIALS_DIRECTORY ?? "", "setup-code"), "utf8")).trim();
const flow = setupFlow(code, { tailnet: tailscale(), mayfly: mayflyAt() });

createServer((request, response) => void answer(request, response, flow).catch(() => end(response, 500))).listen(80);

async function answer(request: IncomingMessage, response: ServerResponse, flow: SetupFlow): Promise<void> {
  for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
  const path = new URL(request.url ?? "/", "http://pond.local").pathname;
  const route = `${request.method} ${path}`;
  if (route === "POST /code") return enter(request, response, flow);
  if (route === "GET /step" || route === "POST /confirm") {
    if (!flow.allows(/^Bearer ([\w-]+)$/.exec(request.headers.authorization ?? "")?.[1])) return end(response, 401);
    if (route === "POST /confirm") return confirm(request, response, flow);
    const step = await flow.step();
    // Done: the page hears it, then setup ends, and with it the page and pond.local. The box marks setup done.
    if (step.step === "done") setTimeout(() => process.exit(0), LINGER_MS);
    return json(response, 200, step);
  }
  const file = request.method === "GET" ? FILES[path] : undefined;
  if (file === undefined) return end(response, 404);
  response.writeHead(200, { "content-type": file[1] }).end(await readFile(join(PAGE, file[0])));
}

async function enter(request: IncomingMessage, response: ServerResponse, flow: SetupFlow): Promise<void> {
  const { code } = ((await bodyOf(request)) ?? {}) as { code?: unknown };
  if (typeof code !== "string") return end(response, 400);
  const entry = flow.enter(code);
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
