// Runs inside the Pond, as mayfly, for vm/pond-check.sh: pairs a device of the owner's with Mayfly, as one opening its link
// would, adds a model from Hugging Face to run on the Pond, and asks it for an app. It stops Mayfly once the model starts writing:
// what a model this small writes is no app. It says what happened on its output, and why it failed on its errors.
import { request } from "node:http";

// The smallest model with a chat template that Hugging Face has: 105 MB.
const REPO = "bartowski/SmolLM2-135M-Instruct-GGUF";
const PATH = "SmolLM2-135M-Instruct-Q4_K_M.gguf";
// Where Mayfly serves its page, for Tailscale to put on the tailnet.
const PAGE = "http://127.0.0.1:18099";
const MINUTE = 60_000;

interface Heard {
  readonly type: string;
  readonly text?: string;
  readonly files?: readonly { readonly path: string; readonly fits: boolean }[];
  readonly models?: readonly { readonly id: string; readonly provider: string; readonly download?: { readonly problem?: string } }[];
  readonly working?: { readonly steps: readonly { readonly kind: string; readonly text?: string }[] } | null;
}

/** The link that pairs an owner's device, once Mayfly has put its page on what it takes for a tailnet. */
async function pairingLink(): Promise<string> {
  const socket = `${process.env.XDG_RUNTIME_DIR}/mayfly/control.sock`;
  const ask = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const asked = request({ socketPath: socket, method: "POST", path: "/owner-pairing", timeout: MINUTE }, (response) => {
        let text = "";
        response.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
        response.on("end", () => resolve(text));
      });
      asked.on("timeout", () => asked.destroy(new Error("Mayfly didn't answer")));
      asked.on("error", reject);
      asked.end();
    });
  let said = "nothing";
  for (const deadline = Date.now() + 3 * MINUTE; Date.now() < deadline; await new Promise((resolve) => setTimeout(resolve, 2000))) {
    said = await ask().catch((error: unknown) => String(error));
    const url = /"url":"([^"]+)"/.exec(said)?.[1];
    if (url !== undefined) return url;
  }
  throw new Error(`Mayfly gave no pairing link: ${said}`);
}

/** The owner's device: what it sends Mayfly, and what it hears back. */
async function device(code: string): Promise<{ send(message: object): Promise<void>; hear(what: string, minutes: number, wanted: (heard: Heard) => boolean): Promise<Heard> }> {
  const paired = await fetch(`${PAGE}/pair`, { method: "POST", body: JSON.stringify({ code }) });
  if (!paired.ok) throw new Error(`Mayfly refused the pairing code with ${paired.status}`);
  const authorization = `Bearer ${((await paired.json()) as { token: string }).token}`;
  const events = await fetch(`${PAGE}/events`, { headers: { authorization } });
  if (!events.ok || events.body === null) throw new Error(`Mayfly sent no events: ${events.status}`);
  const waiting: Heard[] = [];
  let wake = (): void => {};
  let ended: string | undefined;
  void (async () => {
    let rest = "";
    for await (const chunk of events.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      waiting.push(...lines.filter(Boolean).map((line) => JSON.parse(line) as Heard));
      wake();
    }
  })()
    .catch(() => undefined)
    .finally(() => {
      ended = "Mayfly ended the events";
      wake();
    });
  return {
    async send(message) {
      const sent = await fetch(`${PAGE}/messages`, { method: "POST", headers: { authorization }, body: JSON.stringify(message) });
      if (sent.status !== 202) throw new Error(`Mayfly didn't take a message: ${sent.status}`);
    },
    async hear(what, minutes, wanted) {
      const deadline = Date.now() + minutes * MINUTE;
      for (;;) {
        for (let heard = waiting.shift(); heard !== undefined; heard = waiting.shift()) {
          if (wanted(heard)) return heard;
          if (heard.type === "error") throw new Error(`waiting for ${what}, Mayfly said: ${heard.text}`);
        }
        if (ended !== undefined) throw new Error(`waiting for ${what}: ${ended}`);
        if (Date.now() > deadline) throw new Error(`no ${what} in ${minutes} minutes`);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    },
  };
}

async function main(): Promise<void> {
  const owner = await device(new URLSearchParams(new URL(await pairingLink()).hash.slice(1)).get("pair") ?? "");
  console.log("a device of the owner's paired");

  await owner.send({ type: "model-files", repo: REPO });
  const offer = await owner.hear("the repository's files", 2, (heard) => heard.type === "model-files");
  if (offer.files?.find((file) => file.path === PATH)?.fits !== true) throw new Error(`Mayfly doesn't offer ${PATH} as one that fits`);

  await owner.send({ type: "save-model", model: { id: "", provider: "local", baseUrl: "", model: REPO, name: "" }, apiKey: "", path: PATH });
  const here = (heard: Heard) => heard.models?.find((model) => model.provider === "local");
  const saved = await owner.hear("the model downloaded", 15, (heard) => {
    const model = here(heard);
    if (model?.download?.problem !== undefined) throw new Error(`the download failed: ${model.download.problem}`);
    return model !== undefined && model.download === undefined;
  });
  console.log("Mayfly downloaded the model");

  // Only developer mode shows what a model writes as it writes it.
  await owner.send({ type: "developer", on: true });
  await owner.send({ type: "send", app: null, request: "A page that says hello", model: here(saved)!.id });
  const writes = (heard: Heard) => heard.working?.steps.some((step) => (step.kind === "draft" || step.kind === "thinking") && step.text !== "") === true;
  const failed = (heard: Heard) => heard.working?.steps.find((step) => step.kind === "failed");
  let started = false;
  await owner.hear("a reply from the model", 15, (heard) => {
    if (writes(heard)) return true;
    if (failed(heard) !== undefined) throw new Error(`the attempt failed before the model wrote: ${JSON.stringify(failed(heard))}`);
    if (started && heard.type === "state" && heard.working === null) throw new Error("Mayfly was done before the model wrote");
    started ||= heard.working !== undefined && heard.working !== null;
    return false;
  });
  console.log("the model on the Pond is writing for Mayfly");
  await owner.send({ type: "stop" });
  await owner.hear("Mayfly saying it stopped", 5, (heard) => heard.type === "error" && heard.text === "Stopped");
  console.log("and stopped when the owner asked");
}

// The events stay open, so the script ends itself.
main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
