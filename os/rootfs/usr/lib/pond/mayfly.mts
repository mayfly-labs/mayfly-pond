// Mayfly, on the socket where it answers setup: only mayfly, which setup runs as, and root can reach it.
import { request } from "node:http";
import type { Mayfly } from "./setup-flow.mts";

export function mayflyAt(socketPath = `/run/user/${process.getuid?.() ?? 0}/mayfly/control.sock`): Mayfly {
  return {
    async ownerPairing() {
      const answer = await ask(socketPath, "POST", "/owner-pairing").catch(() => undefined);
      return pairingFrom(answer) ?? { problem: "Mayfly is starting so wait a moment" };
    },
    async ownerPaired() {
      const answer = (await ask(socketPath, "GET", "/owner-paired").catch(() => undefined)) as { paired?: boolean } | undefined;
      return answer?.paired === true;
    },
    async recoveryWorks(code) {
      const answer = (await ask(socketPath, "POST", "/recovery-works", { code }).catch(() => undefined)) as { works?: boolean } | undefined;
      return answer?.works === true;
    },
  };
}

/** What Mayfly says to a request for a pairing link, if it is one: a link and when it expires, or what stands in the way. */
export function pairingFrom(answer: unknown): { readonly url: string; readonly expires: number } | { readonly problem: string } | undefined {
  if (typeof answer !== "object" || answer === null) return undefined;
  const { url, expires, problem } = answer as { url?: unknown; expires?: unknown; problem?: unknown };
  if (typeof problem === "string") return { problem };
  // A link that is no link, or an expiry that is no time, would be kept for good: its age is never found out.
  if (typeof url === "string" && URL.canParse(url) && typeof expires === "number" && Number.isFinite(expires)) return { url, expires };
  return undefined;
}

function ask(socketPath: string, method: string, path: string, body?: object): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const asked = request({ socketPath, method, path, timeout: 30_000, ...(body === undefined ? {} : { headers: { "content-type": "application/json" } }) }, (response) => {
      let text = "";
      response.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
      response.on("end", () => {
        try {
          resolve(JSON.parse(text));
        } catch (error) {
          reject(error);
        }
      });
    });
    asked.on("timeout", () => asked.destroy(new Error("Mayfly didn't answer")));
    asked.on("error", reject);
    asked.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
