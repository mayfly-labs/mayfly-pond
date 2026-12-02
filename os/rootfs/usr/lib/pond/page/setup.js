// Talks to the Pond over the home network: the code once, then where setup stands every two seconds, until it's done.
const TOKEN = "pond.setup";
const POLL_MS = 2000;
// How many times in a row the Pond may not answer before the page says so: once is a blip.
const MISSES = 3;
const REFUSED = { 403: "That code doesn't work.", 429: "Too many wrong codes. Wait a minute." };
// The list's rows, in order, and the row of a step that has none of its own.
const ROWS = ["code", "join", "https", "expiry", "pair"];
const ROW_OF = { confirm: "join" };

let token = sessionStorage.getItem(TOKEN);
let polling;
// The step the page showed last.
let lastStep;
let missed = 0;
// How many characters of the code stand between two dashes.
let group = 4;

const fromLink = /^#([\w-]+)$/.exec(location.hash)?.[1];
// Off the address at once: it should stay in no history or bookmark.
if (fromLink !== undefined) history.replaceState(null, "", "/");

element("code-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void enter(element("code").value);
});
// The dashes write themselves, while the owner types at the end: a fix in the middle keeps its place.
element("code").addEventListener("input", ({ target }) => {
  if (target.selectionStart === target.value.length) target.value = dashed(target.value);
});
element("mine").addEventListener("click", () => void confirm(true));
element("not-mine").addEventListener("click", () => void confirm(false));
element("keep-expiry").addEventListener("click", () => void keepExpiry());
element("android").hidden = !/Android/i.test(navigator.userAgent);

// The logo as a drawing in the page, not a picture of one, so setup.css can stir the mayfly's wings. Until it comes, and if it
// doesn't, the picture stays.
void fetch("logo.svg")
  .then((response) => (response.ok ? response.text() : Promise.reject(new Error("no logo"))))
  .then((text) => {
    const drawing = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    if (drawing.localName !== "svg") return;
    // Its title would take the page's id, and it says nothing the heading doesn't.
    drawing.querySelector("title")?.remove();
    drawing.removeAttribute("aria-labelledby");
    drawing.removeAttribute("role");
    drawing.setAttribute("aria-hidden", "true");
    drawing.setAttribute("class", "logo");
    element("logo").replaceWith(document.importNode(drawing, true));
  })
  .catch(() => undefined);

// The page that takes the recovery code of a Pond signed out of its tailnet, not first setup's. It pairs nothing.
void fetch("/mode")
  .then((response) => response.json())
  .then(({ recovery }) => {
    if (recovery !== true) return;
    group = 5;
    element("title").textContent = "Bring your Pond back";
    element("code-prompt").textContent = "The recovery code Mayfly showed you once, after your phone paired.";
    element("code").placeholder = "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX";
    element("code").setAttribute("aria-label", "Recovery code");
    element("join-recovery").hidden = false;
    document.querySelector('li[data-row="pair"]').remove();
  })
  .catch(() => undefined);

if (fromLink !== undefined) void enter(fromLink);
else if (token !== null) follow();
else show("code");

async function enter(code) {
  entering(true);
  const response = await fetch("/code", { method: "POST", body: JSON.stringify({ code }) }).catch(() => undefined);
  if (response?.ok !== true) return problem(REFUSED[response?.status] ?? "Your Pond didn't answer. Try again.", "code");
  ({ token } = await response.json());
  sessionStorage.setItem(TOKEN, token);
  void sendTimezone();
  follow();
}

// While the Pond checks the code, the wheel stands where the form was.
function entering(busy) {
  element("code-form").hidden = busy;
  element("code-wait").hidden = !busy;
  if (busy) element("error").hidden = true;
}

function dashed(text) {
  const characters = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (characters.match(new RegExp(`.{1,${group}}`, "g")) ?? []).join("-");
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
    missed += 1;
    if (missed < MISSES) return;
    // The Pond closes this page itself once a device of the owner's has paired, perhaps while the phone was away. A Pond that
    // stopped answering looks the same, so the page goes on asking, and says both.
    if (lastStep === "pair") return problem("Your Pond isn't answering. If your phone has paired, it closed this page: open Mayfly from your phone.");
    return problem("Your Pond isn't answering.");
  }
  missed = 0;
  if (response.status === 401) {
    clearInterval(polling);
    sessionStorage.removeItem(TOKEN);
    return problem("Type the code again.", "code");
  }
  if (!response.ok) return problem("Your Pond had trouble. It tries again.");
  element("error").hidden = true;
  render(await response.json());
}

function render(step) {
  lastStep = step.step;
  show(step.step);
  if (step.step === "join") {
    element("login").hidden = step.loginUrl === null;
    element("login-wait").textContent = step.loginUrl === null ? "Asking Tailscale for a link…" : "Waiting for you to sign in…";
    if (step.loginUrl !== null) element("login").href = step.loginUrl;
  }
  if (step.step === "confirm") element("account").textContent = step.account;
  if (step.step === "pair") {
    element("pair").hidden = step.url === null;
    element("pair-once").hidden = step.url === null;
    if (step.url !== null) element("pair").href = step.url;
    element("pair-wait").hidden = step.url !== null || step.problem !== undefined;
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

// Opens a step, and in the list ticks the rows before its own and leaves the rows after it waiting. Once setup is done, all are ticked.
function show(step) {
  for (const section of document.querySelectorAll("section[data-step]")) section.hidden = section.dataset.step !== step;
  const at = step === "done" ? ROWS.length : ROWS.indexOf(ROW_OF[step] ?? step);
  for (const row of document.querySelectorAll("li[data-row]")) {
    const index = ROWS.indexOf(row.dataset.row);
    row.className = index < at ? "done" : index === at ? "current" : "todo";
    if (index === at) row.setAttribute("aria-current", "step");
    else row.removeAttribute("aria-current");
  }
}

// Says what went wrong in the step that is open, where the owner is looking.
function problem(text, step) {
  if (step !== undefined) show(step);
  if (step === "code") entering(false);
  document.querySelector("section[data-step]:not([hidden])")?.append(element("error"));
  element("error-text").textContent = text;
  element("error").hidden = false;
}

function element(id) {
  return document.getElementById(id);
}
