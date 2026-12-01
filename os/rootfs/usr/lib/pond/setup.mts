// The setup page, on the home network as pond.local until setup is done: it takes the setup code, joins the box to the
// owner's tailnet, and hands their phone the link that pairs it with Mayfly. Then it ends, and the box closes the home network.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { mayflyAt } from "./mayfly.mts";
import { setupFlow } from "./setup-flow.mts";
import { setupServer } from "./setup-server.mts";
import { tailscale } from "./tailnet.mts";

// Long enough for the page, if the owner's phone is still on it, to hear that setup is done before the page goes.
const LINGER_MS = 5000;

// systemd hands the code over as a credential: setup itself can read nothing of the box's.
const code = (await readFile(join(process.env.CREDENTIALS_DIRECTORY ?? "", "setup-code"), "utf8")).trim();
const flow = setupFlow(code, { tailnet: tailscale(), mayfly: mayflyAt() });

// Done: the box marks setup done when this exits with 0, and takes the page and pond.local away.
setupServer(flow, { page: new URL("page/", import.meta.url).pathname, onFinished: () => setTimeout(() => process.exit(0), LINGER_MS) }).listen(80);
