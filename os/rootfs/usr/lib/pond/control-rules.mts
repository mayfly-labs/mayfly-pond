// What the Pond's root helper takes when Mayfly asks it for something. Mayfly runs as an ordinary user and puts a file in a folder
// only it can write: control.mts, which runs as root, reads each one, and does what is asked only if it is one of these.
import { parseKeys } from "./shell-rules.mts";

/** The files Mayfly may leave, each for one kind of thing, and nothing else in the folder is read. */
export const REQUEST_FILES = ["shell.json", "update.json", "power.json"] as const;

/** A request a Pond takes, once checked. `id` is Mayfly's own, and comes back in the answer so it knows which this is. */
export type Request =
  | { readonly id: string; readonly kind: "shell-on"; readonly keys: readonly string[] }
  | { readonly id: string; readonly kind: "shell-off" }
  | { readonly id: string; readonly kind: "update-now" }
  | { readonly id: string; readonly kind: "restart" | "shutdown" };

/** What the helper says back: whether it was done, or what stood in the way. */
export interface Answer {
  readonly id: string;
  readonly ok: boolean;
  readonly problem?: string;
  readonly at: number;
}

/** The longest request: a few keys. */
export const MAX_REQUEST_BYTES = 16 * 1024;

const ID = /^[\w-]{1,64}$/;

/** A request from the text of the file it came in, or what is wrong with it. The id is given when it can be read. */
export function parseRequest(file: string, text: string): Request | { readonly problem: string; readonly id?: string } {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { problem: "That is not a request" };
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { problem: "That is not a request" };
  const { id, action, keys } = body as { id?: unknown; action?: unknown; keys?: unknown };
  if (typeof id !== "string" || !ID.test(id)) return { problem: "A request has an id" };
  if (file === "shell.json") {
    if (action === "disable") return { id, kind: "shell-off" };
    if (action !== "enable") return { id, problem: "That is not a thing to ask of the shell" };
    const parsed = parseKeys(keys);
    return "problem" in parsed ? { id, problem: parsed.problem } : { id, kind: "shell-on", keys: parsed.keys };
  }
  if (file === "update.json") return action === "now" ? { id, kind: "update-now" } : { id, problem: "That is not a thing to ask of updates" };
  if (file === "power.json") return action === "restart" || action === "shutdown" ? { id, kind: action } : { id, problem: "That is not a thing to ask of the power" };
  return { id, problem: "That is not a request the Pond takes" };
}
