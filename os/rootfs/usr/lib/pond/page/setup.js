// Talks to the Pond over the home network: the code once, then where setup stands every two seconds, until it's done.
const TOKEN = "pond.setup";
const POLL_MS = 2000;
const REFUSED = { 403: "That code doesn't work", 429: "Too many wrong codes so wait a minute" };

let token = sessionStorage.getItem(TOKEN);
let polling;
// The step the page showed last.
let lastStep;

const fromLink = /^#([\w-]+)$/.exec(location.hash)?.[1];
// Off the address at once: it should stay in no history or bookmark.
if (fromLink !== undefined) history.replaceState(null, "", "/");

element("code-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void enter(element("code").value);
});
element("mine").addEventListener("click", () => void confirm(true));
element("not-mine").addEventListener("click", () => void confirm(false));
element("keep-expiry").addEventListener("click", () => void keepExpiry());

// The page that takes the recovery code of a Pond signed out of its tailnet, not first setup's.
void fetch("/mode")
  .then((response) => response.json())
  .then(({ recovery }) => {
    if (recovery !== true) return;
    element("title").textContent = "Bring your Pond back";
    element("code-prompt").textContent = "Type the recovery code Mayfly showed you once, after your phone paired";
    element("code").placeholder = "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX";
    element("join-recovery").hidden = false;
  })
  .catch(() => undefined);

if (fromLink !== undefined) void enter(fromLink);
else if (token !== null) follow();
else show("code");

async function enter(code) {
  const response = await fetch("/code", { method: "POST", body: JSON.stringify({ code }) }).catch(() => undefined);
  if (response?.ok !== true) return problem(REFUSED[response?.status] ?? "Your Pond didn't answer so try again", "code");
  ({ token } = await response.json());
  sessionStorage.setItem(TOKEN, token);
  void sendTimezone();
  follow();
}

// Where the phone is, so the Pond's updates switch at its owner's night. Once, and nothing hangs on it: the recovery page takes
// it too, and ignores it.
async function sendTimezone() {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (typeof timezone !== "string") return;
  await fetch("/timezone", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ timezone }) }).catch(() => undefined);
}

function follow() {
  clearInterval(polling);
  polling = setInterval(() => void poll(), POLL_MS);
  void poll();
}

async function poll() {
  const response = await fetch("/step", { headers: { authorization: `Bearer ${token}` } }).catch(() => undefined);
  if (response === undefined) {
    // The Pond closes this page itself once a device of the owner's has paired, perhaps while the phone was away. A blip looks
    // the same, so the page goes on asking, and says both.
    if (lastStep === "pair") return problem("Your Pond isn't answering. If your phone has paired it closed this page, so open Mayfly from your phone");
    return problem("Your Pond isn't answering");
  }
  if (response.status === 401) {
    clearInterval(polling);
    sessionStorage.removeItem(TOKEN);
    return problem("Type the code again", "code");
  }
  if (!response.ok) return problem("Your Pond had trouble so it tries again");
  element("error").hidden = true;
  render(await response.json());
}

function render(step) {
  lastStep = step.step;
  show(step.step);
  if (step.step === "join") {
    element("login").hidden = step.loginUrl === null;
    element("login-wait").hidden = step.loginUrl !== null;
    if (step.loginUrl !== null) element("login").href = step.loginUrl;
  }
  if (step.step === "confirm") element("account").textContent = step.account;
  if (step.step === "pair") {
    element("pair").hidden = step.url === null;
    if (step.url !== null) element("pair").href = step.url;
    element("pair-problem").hidden = step.problem === undefined;
    element("pair-problem").textContent = step.problem ?? "";
  }
  if (step.step === "done") {
    element("host").textContent = step.host;
    element("page").hidden = step.page === null;
    if (step.page !== null) element("page").href = step.page;
    clearInterval(polling);
    sessionStorage.removeItem(TOKEN);
  }
}

async function confirm(yours) {
  await fetch("/confirm", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ yours }) }).catch(() => undefined);
  void poll();
}

async function keepExpiry() {
  await fetch("/keep-expiry", { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => undefined);
  void poll();
}

function show(step) {
  for (const section of document.querySelectorAll("section[data-step]")) section.hidden = section.dataset.step !== step;
}

function problem(text, step) {
  if (step !== undefined) show(step);
  element("error").textContent = text;
  element("error").hidden = false;
}

function element(id) {
  return document.getElementById(id);
}
