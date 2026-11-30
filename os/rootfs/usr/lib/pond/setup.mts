// The setup page, for now a placeholder. It answers on the home network, as pond.local, until setup is done.
import { createServer } from "node:http";

const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pond</title>
<h1>Pond</h1>
<p>This Pond is waiting to be set up. Setup isn't built yet.</p>
`;

createServer((request, response) => {
  if (request.method !== "GET" || request.url !== "/") return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(PAGE);
}).listen(80);
