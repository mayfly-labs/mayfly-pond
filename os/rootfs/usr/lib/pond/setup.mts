// The setup page, on the home network as pond.local until setup is done: it takes the setup code, joins the box to the
// owner's tailnet, and hands their phone the link that pairs it with Mayfly. Then it ends, and the box closes the home network.
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mayflyAt } from "./mayfly.mts";
import { setupFlow } from "./setup-flow.mts";
import { setupServer } from "./setup-server.mts";
import { tailscale } from "./tailnet.mts";

// Long enough for the page, if the owner's phone is still on it, to hear that setup is done before the page goes.
const LINGER_MS = 5000;

// A box signed out of its tailnet after setup runs this page again, for the owner's recovery code, which Mayfly checks:
// pond-recovery.service says so. First setup's code comes from systemd as a credential: this can read nothing of the box's.
const recovery = process.env.POND_RECOVERY === "1";
const code = recovery ? null : (await readFile(join(process.env.CREDENTIALS_DIRECTORY ?? "", "setup-code"), "utf8")).trim();
const flow = setupFlow(code, { tailnet: tailscale(), mayfly: mayflyAt() });

// The unit gives this its own PID namespace, where it is init, and the kernel hands init no signal it has no handler for:
// without one, stopping the page waits out the unit's timeout, a minute and a half, before it is killed. Not exit status 0, which
// is how first setup says it is done: the unit takes 143 as a stop.
process.once("SIGTERM", () => process.exit(143));

// Done: first setup's box marks setup done when this exits with 0, and takes the page and pond.local away. A recovered one has
// nothing to mark: the box closes the page when it sees the tailnet is back.
// First setup's page also takes the zone the owner's phone gives, and leaves it in its own runtime folder, where only root's pond-timezone
// unit reads it, to apply it. A move into place, so the unit never reads half a name.
const folder = process.env.RUNTIME_DIRECTORY;
const onTimezone = recovery || folder === undefined ? undefined : async (zone: string) => {
  await writeFile(join(folder, "timezone.part"), `${zone}\n`);
  await rename(join(folder, "timezone.part"), join(folder, "timezone"));
};

setupServer(flow, { page: new URL("page/", import.meta.url).pathname, onFinished: () => setTimeout(() => process.exit(0), LINGER_MS), ...(onTimezone === undefined ? {} : { onTimezone }) }).listen(80);
