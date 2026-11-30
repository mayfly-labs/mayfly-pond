// Mayfly, on the socket where it answers setup: only mayfly, which setup runs as, and root can reach it.
import { request } from "node:http";
import type { Mayfly } from "./setup-flow.mts";

export function mayflyAt(socketPath = `/run/user/${process.getuid?.() ?? 0}/mayfly/control.sock`): Mayfly {
  return {
    async ownerPairing() {
      const answer = await ask(socketPath, "POST", "/owner-pairing").catch(() => undefined);
      if (answer === undefined) return { problem: "Mayfly is starting so wait a moment" };
      return answer as { url: string; expires: number } | { problem: string };
    },
    async ownerPaired() {
      const answer = (await ask(socketPath, "GET", "/owner-paired").catch(() => undefined)) as { paired?: boolean } | undefined;
      return answer?.paired === true;
    },
  };
}

function ask(socketPath: string, method: string, path: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const asked = request({ socketPath, method, path, timeout: 30_000 }, (response) => {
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
    asked.end();
  });
}
