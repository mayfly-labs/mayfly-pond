// Stands in for Mayfly's pond shell until it exists. The health check asks it how it is, on loopback.
import { createServer } from "node:http";

// Where Mayfly serves its page, which Tailscale Serve puts on the tailnet.
const PORT = 18099;

createServer((request, response) => {
  if (request.url !== "/healthz") return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}\n');
}).listen(PORT, "127.0.0.1");
