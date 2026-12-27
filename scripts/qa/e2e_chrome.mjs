#!/usr/bin/env node
// End-to-end tests: loads the real built extension into Chromium and drives it over CDP.
// The shared content scripts are the ones Safari ships, so this covers both builds' page logic.
//
// Dependency-free. The translation/inflection hosts are replaced with a local mock, so runs are
// deterministic and never spend quota.
//
// Needs a Chromium that still honours --load-extension (branded Chrome does not):
//   npx playwright install chromium     or     CHROME_BIN=/path/to/chromium
//
// Usage:  node scripts/qa/e2e_chrome.mjs [name-filter]

import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FILTER = process.argv[2] || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChromium() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const cache = join(homedir(), "Library", "Caches", "ms-playwright");
  if (!existsSync(cache)) return null;
  const builds = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => b.split("-")[1] - a.split("-")[1]);
  for (const build of builds) {
    for (const arch of ["chrome-mac-arm64", "chrome-mac-x64", "chrome-mac"]) {
      for (const app of ["Google Chrome for Testing", "Chromium"]) {
        const bin = join(cache, build, arch, `${app}.app`, "Contents", "MacOS", app);
        if (existsSync(bin)) return bin;
      }
    }
  }
  return null;
}

// --- mock backend + fixture pages -------------------------------------------

// Fixture text picks the mock's behaviour, so tests can run side by side:
//   HÆGT → slow reply    BILAR → HTTP 429 while mock.failing    KVÓTI → provider error text
//   AFTUR → HTTP 429 the first time only (translation and inflection)
const SLOW_MS = 1500;
const mock = { failing: true, requests: [], sentences: [] };
// Azure's English → Icelandic answer: these words translated, the others kept, all aligned.
// "vinkonu" is a real translation of "friend", but not a form of "vinur", the word we teach.
const ICELANDIC = { house: "húsið", water: "vatnið", friend: "vinkonu" };
function align(source) {
  let text = "";
  const proj = [];
  for (const m of source.matchAll(/(\w+)(\W*)/g)) {
    const word = ICELANDIC[m[1]] || m[1];
    proj.push(`${m.index}:${m.index + m[1].length - 1}-${text.length}:${text.length + word.length - 1}`);
    text += word + m[2];
  }
  return { translations: [{ text, alignment: { proj: proj.join(" ") } }] };
}
const pages = new Map();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const json = (body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/azure") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const texts = JSON.parse(body).map((t) => t.Text);
    if (url.searchParams.get("from") === "is") return json(texts.map((t) => ({ translations: [{ text: `EN[${t}]` }] })));
    mock.sentences.push(...texts);
    return json(texts.map(align));
  }
  if (url.pathname === "/get") {
    const q = url.searchParams.get("q");
    mock.requests.push(q);
    if (q.includes("HÆGT")) await sleep(SLOW_MS);
    if (mock.failing && q.includes("BILAR")) return json({}, 429);
    if (q.includes("AFTUR") && mock.requests.filter((r) => r === q).length === 1) return json({}, 429);
    // MyMemory reports its own errors as HTTP 200 with the message as the "translation".
    if (q.includes("KVÓTI")) {
      return json({ responseData: { translatedText: "QUERY LENGTH LIMIT EXCEEDED" }, responseStatus: "403" });
    }
    return json({ responseData: { translatedText: `EN[${q}]` }, responseStatus: 200 });
  }
  if (url.pathname === "/api/inflection") {
    const word = url.searchParams.get("search");
    if (word) {
      mock.requests.push("inflect " + word);
      if (word === "AFTUR" && mock.requests.filter((r) => r === "inflect AFTUR").length === 1) return json({}, 429);
      const hit = word.toLowerCase() === "hestinum";
      // Like the real API: other words' forms and other word classes come first.
      if (word === "hús") return json({ results: [{ BIN_id: 2, base_word: "hús-other", word_categories: ["noun"] },
        { BIN_id: 3, base_word: "hús", word_categories: ["verb"] }, { BIN_id: 4, base_word: "hús", word_categories: ["noun"] }] });
      return json({ results: hit ? [{ BIN_id: 1, base_word: "hestur", word_categories: ["noun"] }] : null });
    }
    if (url.searchParams.get("id") !== "1") {
      return json({ results: [{ inflectional_form: "id" + url.searchParams.get("id"), inflectional_form_categories: ["nominative"] }] });
    }
    return json({ results: [
      { inflectional_form: "hestur", inflectional_form_categories: ["singular", "nominative", 1] },
      { inflectional_form: "hesti", inflectional_form_categories: ["singular", "dative", 1] },
    ] });
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(pages.get(url.pathname) || "<!doctype html><title>empty</title>");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const INTRO = "Þetta er frétt um veðrið á Íslandi. Það verður mjög kalt í dag og á morgun, en helgin "
  + "verður betri. Margir fara til útlanda þegar veturinn kemur og það er ekki gott.";
const page = (body) => `<!doctype html><meta charset="utf-8"><body>${body}</body>`;

// --- browser over CDP ---------------------------------------------------------

function buildExtension(config) {
  const dir = mkdtempSync(join(tmpdir(), "ti-e2e-ext-"));
  execFileSync(process.execPath, [join(ROOT, "scripts", "build-chrome.mjs"), relative(process.cwd(), dir)]);
  writeFileSync(join(dir, "config.js"), `export const CONFIG = ${JSON.stringify(config)};\n`);
  const patch = (file, from, to) => {
    const src = readFileSync(join(dir, file), "utf8");
    if (!src.includes(from)) throw new Error(`cannot redirect ${from} in ${file}`);
    writeFileSync(join(dir, file), src.replaceAll(from, to));
  };
  patch("services/mymemory.js", "https://api.mymemory.translated.net", ORIGIN);
  patch("services/azure.js", "https://api.cognitive.microsofttranslator.com/translate", ORIGIN + "/azure");
  patch("services/inflection.js","https://ylhyra.is", ORIGIN);
  patch("manifest.json", "https://ylhyra.is/*", "http://127.0.0.1/*");
  return dir;
}

async function launch(config = {}) {
  const ext = realpathSync(buildExtension(config));
  // Chromium derives an unpacked extension's ID from its path.
  const id = createHash("sha256").update(ext).digest("hex").slice(0, 32)
    .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  const extOrigin = `chrome-extension://${id}/`;
  const profile = mkdtempSync(join(tmpdir(), "ti-e2e-profile-"));
  const proc = spawn(CHROMIUM, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    `--load-extension=${ext}`, `--disable-extensions-except=${ext}`,
    "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--no-first-run", "--no-default-browser-check", "--window-size=900,700", "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });

  const wsUrl = await new Promise((resolve, reject) => {
    let log = "";
    const timer = setTimeout(() => reject(new Error("Chromium did not start:\n" + log)), 20000);
    proc.stderr.on("data", (d) => {
      log += d;
      const m = log.match(/DevTools listening on (ws:\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener("message", ({ data }) => {
    const msg = JSON.parse(data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    setTimeout(() => reject(new Error(`${method} got no reply`)), 15000).unref();
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  async function attach(targetId) {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => {
      const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    return { cdp, evaluate, targetId };
  }

  async function open(path, html) {
    pages.set(path, html);
    const { targetId } = await send("Target.createTarget", { url: ORIGIN + path, newWindow: true });
    const tab = await attach(targetId);
    await until(() => tab.evaluate("location.href !== 'about:blank' && document.readyState === 'complete'"), "page load");
    await tab.evaluate(HELPERS);
    return tab;
  }

  // Opens one of the extension's own pages.
  async function openOwn(file) {
    const { targetId } = await send("Target.createTarget", { url: extOrigin + file, newWindow: true });
    const tab = await attach(targetId);
    await until(() => tab.evaluate("location.protocol === 'chrome-extension:' && document.readyState === 'complete'"), file);
    return tab;
  }

  // Runs an expression in the extension's own service worker.
  async function worker(expression) {
    let target;
    await until(async () => {
      const { targetInfos } = await send("Target.getTargets");
      target = targetInfos.find((t) => t.type === "service_worker" && t.url.startsWith(extOrigin));
      return target;
    }, "service worker");
    const { evaluate } = await attach(target.targetId);
    await until(() => evaluate("typeof browser !== 'undefined'"), "service worker to load");
    return evaluate(expression);
  }

  // Messages the page the way popup.js does.
  function popup(path, command, extra = {}) {
    return worker(`(async () => {
      const tab = (await browser.tabs.query({})).find((t) => t.url?.endsWith(${JSON.stringify(path)}));
      return browser.tabs.sendMessage(tab.id, ${JSON.stringify({ command, ...extra })}, { frameId: 0 });
    })()`);
  }

  async function close() {
    ws.close();
    const exited = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await exited;
    for (const d of [ext, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
  return { open, openOwn, popup, worker, close, closeTab: (tab) => send("Target.closeTarget", { targetId: tab.targetId }) };
}

// Runs in the page's main world; our shadow root is open so the UI is inspectable from there.
const HELPERS = `
  window.$t = (id) => document.getElementById(id).textContent;
  window.$ui = (sel, doc = document) => {
    for (const el of doc.documentElement.children) {
      const hit = el.shadowRoot && el.shadowRoot.querySelector(sel);
      if (hit && hit.style.display !== "none") return hit;
    }
    return null;
  };
  window.$select = (id, start, end, doc = document) => {
    const node = doc.getElementById(id).firstChild;
    const r = doc.createRange();
    r.setStart(node, start); r.setEnd(node, end);
    const s = doc.defaultView.getSelection();
    s.removeAllRanges(); s.addRange(r);
  };
  true`;

async function until(fn, what, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(40);
  }
  throw new Error("timed out waiting for " + what);
}
const waitFor = (tab, expr, ms) => until(() => tab.evaluate(`!!(${expr})`), expr, ms);
function equal(got, want, what) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}
async function translatePage(tab) {
  await waitFor(tab, `$ui(".fab")`);
  await tab.evaluate(`$ui(".fab").click()`);
}

// --- tests ----------------------------------------------------------------------

const tests = {
  async "stays dormant on English pages"(b) {
    const tab = await b.open("/en", page(`<p id="a">${"This is a plain English article about the weather. ".repeat(6)}</p>`));
    await sleep(2300);
    equal(await tab.evaluate(`!!$ui(".fab")`), false, "FAB present");
    return tab;
  },

  async "translates on tap, lazily, and reverts exactly"(b) {
    const tab = await b.open("/basic", page(`<p id="a">  ${INTRO}\n</p><p id="en">Plain English stays.</p>
      <div style="height:4000px"></div><p id="far">Þetta er langt niðri á síðunni.</p>`));
    const before = await tab.evaluate(`$t("a")`);
    await translatePage(tab);
    await waitFor(tab, `$t("a").includes("EN[")`);
    equal(await tab.evaluate(`$t("a")`), `  EN[${INTRO}]\n`, "translated text keeps whitespace");
    equal(await tab.evaluate(`$t("en")`), "Plain English stays.", "English text");
    equal(await tab.evaluate(`$t("far")`), "Þetta er langt niðri á síðunni.", "off-screen text");
    await tab.evaluate(`document.getElementById("far").scrollIntoView()`);
    await waitFor(tab, `$t("far").startsWith("EN[")`);
    await tab.evaluate(`$ui(".fab").click()`);
    equal(await tab.evaluate(`$t("a")`), before, "reverted text");
    equal(await tab.evaluate(`$t("far")`), "Þetta er langt niðri á síðunni.", "reverted off-screen text");
    return tab;
  },

  async "translates text injected later"(b) {
    const tab = await b.open("/inject", page(`<p>${INTRO}</p>`));
    await translatePage(tab);
    await tab.evaluate(`document.body.insertAdjacentHTML("beforeend", '<p id="n">Þetta er ný færsla.</p>')`);
    await waitFor(tab, `$t("n") === "EN[Þetta er ný færsla.]"`);
    return tab;
  },

  async "re-translates a node the page rewrites, and reverts to the new text"(b) {
    const tab = await b.open("/rewrite", page(`<p>${INTRO}</p><p id="a">Það er gamall texti.</p>`));
    await translatePage(tab);
    await waitFor(tab, `$t("a").startsWith("EN[")`);
    await tab.evaluate(`document.getElementById("a").firstChild.nodeValue = "Það er nýr texti."`);
    await waitFor(tab, `$t("a") === "EN[Það er nýr texti.]"`);
    await tab.evaluate(`$ui(".fab").click()`);
    equal(await tab.evaluate(`$t("a")`), "Það er nýr texti.", "reverted text");
    return tab;
  },

  async "never overwrites text that changed while a request was in flight"(b) {
    const tab = await b.open("/race", page(`<p>${INTRO}</p><p id="a">Það er HÆGT eitt.</p>`));
    await translatePage(tab);
    await until(() => mock.requests.includes("Það er HÆGT eitt."), "request");
    await sleep(SLOW_MS - 200); // just before the reply, so no re-scan can happen first
    await tab.evaluate(`document.getElementById("a").firstChild.nodeValue = "Það er önnur útgáfa."`);
    await waitFor(tab, `$t("a") === "EN[Það er önnur útgáfa.]"`);
    return tab;
  },

  async "sends each text once even if the page mutates mid-request"(b) {
    const tab = await b.open("/dupe", page(`<p>${INTRO}</p><div id="w"><p id="a">Það er HÆGT tvö.</p></div>`));
    await translatePage(tab);
    await until(() => mock.requests.includes("Það er HÆGT tvö."), "request");
    await tab.evaluate(`document.body.append(document.getElementById("w"))`);
    await waitFor(tab, `$t("a").startsWith("EN[")`);
    await sleep(700);
    equal(mock.requests.filter((q) => q === "Það er HÆGT tvö.").length, 1, "request count");
    return tab;
  },

  async "a reply that lands after toggling off is dropped"(b) {
    const tab = await b.open("/late", page(`<p>${INTRO}</p><p id="a">Það er HÆGT þrjú.</p>`));
    await translatePage(tab);
    await until(() => mock.requests.includes("Það er HÆGT þrjú."), "request");
    await tab.evaluate(`$ui(".fab").click()`);
    await sleep(SLOW_MS + 300);
    equal(await tab.evaluate(`$t("a")`), "Það er HÆGT þrjú.", "text");
    await tab.evaluate(`$ui(".fab").click()`);
    await waitFor(tab, `$t("a").startsWith("EN[")`);
    return tab;
  },

  async "releases translated nodes the page removes"(b) {
    const tab = await b.open("/leak", page(`<p>${INTRO}</p><div id="feed"></div>`));
    await translatePage(tab);
    const nodes = async () => {
      await tab.cdp("HeapProfiler.collectGarbage");
      return (await tab.cdp("Memory.getDOMCounters")).nodes;
    };
    await sleep(500);
    const before = await nodes();
    await tab.evaluate(`document.getElementById("feed").innerHTML =
      Array.from({ length: 300 }, () => '<span class="x">Það er færsla. </span>').join("")`);
    await waitFor(tab, `[...document.querySelectorAll(".x")].every((e) => e.textContent.startsWith("EN["))`);
    await tab.evaluate(`document.getElementById("feed").innerHTML = ""`);
    // And text that never came near the viewport.
    await tab.evaluate(`document.getElementById("feed").innerHTML = '<div style="height:5000px"></div>' +
      '<p>Það er langt í burtu.</p>'.repeat(300)`);
    await sleep(700);
    await tab.evaluate(`document.getElementById("feed").innerHTML = ""`);
    await sleep(700);
    const leaked = (await nodes()) - before;
    if (leaked > 100) throw new Error(`${leaked} DOM nodes still retained after removal`);
    return tab;
  },

  async "reverts nodes the page detached and re-attached"(b) {
    const tab = await b.open("/reattach", page(`<p>${INTRO}</p><p id="a">Það er endurnýtt.</p>`));
    await translatePage(tab);
    await waitFor(tab, `$t("a").startsWith("EN[")`);
    await tab.evaluate(`window.kept = document.getElementById("a"); kept.remove()`);
    await sleep(600);
    await tab.evaluate(`document.body.append(kept)`);
    await sleep(600);
    await tab.evaluate(`$ui(".fab").click()`);
    equal(await tab.evaluate(`$t("a")`), "Það er endurnýtt.", "reverted text");
    return tab;
  },

  async "does not cache a failed text as its own translation"(b) {
    const html = page(`<p>${INTRO}</p><p id="b">Það er í lagi hér.</p><p id="a">Það er BILAR núna.</p>`);
    const first = await b.open("/fail", html);
    await translatePage(first);
    await waitFor(first, `$t("b").startsWith("EN[")`);
    equal(await first.evaluate(`$t("a")`), "Það er BILAR núna.", "failed text left alone");
    await b.closeTab(first);
    mock.failing = false;
    const tab = await b.open("/fail", html);
    await translatePage(tab);
    await waitFor(tab, `$t("a") === "EN[Það er BILAR núna.]"`);
    return tab;
  },

  async "a failure beside cached text is reported and retried"(b) {
    const cached = "<p>" + INTRO + "</p><p id='c'>Það er geymt.</p>";
    const first = await b.open("/cache-fill", page(cached));
    await translatePage(first);
    await waitFor(first, `$t("c").startsWith("EN[")`);
    await b.closeTab(first);
    const tab = await b.open("/partial", page(cached + `<p id="a">Það er AFTUR hér.</p>`));
    await translatePage(tab);
    await waitFor(tab, `$ui(".toast.err")`);
    equal(await tab.evaluate(`$t("c")`), "EN[Það er geymt.]", "cached text");
    await waitFor(tab, `$t("a") === "EN[Það er AFTUR hér.]"`);
    return tab;
  },

  async "a failed inflection table can be retried"(b) {
    const tab = await b.open("/inflect-retry", page(`<p>${INTRO}</p><p id="a">AFTUR</p>`));
    await waitFor(tab, `$ui(".fab")`);
    await tab.evaluate(`$select("a", 0, 5)`);
    await waitFor(tab, `$ui(".chip")`);
    await tab.evaluate(`$ui(".chip").click()`);
    await tab.evaluate(`$ui("button.disclosure").click()`);
    await waitFor(tab, `$ui(".section .err")`);
    await tab.evaluate(`$ui("button.disclosure").click()`);
    await waitFor(tab, `$ui(".section .muted") && !$ui(".spin")`);
    equal(await tab.evaluate(`!!$ui(".section .err")`), false, "stale error");
    return tab;
  },

  async "never shows a provider error message as a translation"(b) {
    const tab = await b.open("/quota", page(`<p>${INTRO}</p><p id="a">Það er KVÓTI hér.</p>`));
    await translatePage(tab);
    await waitFor(tab, `document.querySelector("p").textContent.startsWith("EN[")`);
    await sleep(300);
    equal(await tab.evaluate(`$t("a")`), "Það er KVÓTI hér.", "text");
    return tab;
  },

  async "select → chip → panel → inflections"(b) {
    const tab = await b.open("/lookup", page(`<p>${INTRO}</p><p id="a">Ég gef hestinum, og fer.</p>`));
    await waitFor(tab, `$ui(".fab")`);
    await tab.evaluate(`$select("a", 7, 16)`); // "hestinum," — with the comma
    await waitFor(tab, `$ui(".chip")`);
    await tab.evaluate(`$ui(".chip").click()`);
    await waitFor(tab, `$ui(".gloss") && $ui(".gloss").textContent === "EN[hestinum]"`);
    equal(await tab.evaluate(`$ui("a.more").href`), "https://glosbe.com/is/en/hestinum", "Glosbe link");
    await tab.evaluate(`$ui("button.disclosure").click()`);
    await waitFor(tab, `$ui("table.infl")`);
    equal(await tab.evaluate(`[...$ui("table.infl").rows].map((r) => r.innerText)`),
      ["singular · nominative\thestur", "singular · dative\thesti"], "inflection rows");
    equal(await tab.evaluate(`$ui(".lemma").textContent`), "from hestur · noun", "lemma");
    await tab.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    equal(await tab.evaluate(`!!$ui(".card")`), false, "panel open after Escape");
    return tab;
  },

  async "popup can force look-up on, and off stays off"(b) {
    const tab = await b.open("/popup", page(`<p id="a">Just one English line plus hestinum in it.</p>`));
    await sleep(500);
    // Not retried: the very first message must be answered, or the popup shows "Not available".
    equal(await b.popup("/popup", "setTap", { enabled: true }), { ok: true, pageActive: false, tap: true,
      weaveSite: { host: "127.0.0.1", on: true } }, "first reply");
    await tab.evaluate(`$select("a", 27, 35)`);
    await waitFor(tab, `$ui(".chip")`);
    // Disabling right after a selection must cancel the pending chip too.
    await tab.evaluate(`getSelection().removeAllRanges()`);
    await waitFor(tab, `!$ui(".chip")`);
    equal((await b.popup("/popup", "setTap", { enabled: false })).tap, false, "tap state");
    await tab.evaluate(`$select("a", 27, 35)`);
    await sleep(200);
    equal(await tab.evaluate(`!!$ui(".chip")`), false, "chip while disabled");
    return tab;
  },

  async "a choice made right after load is not undone"(b) {
    const tab = await b.open("/early", page(`<p>${INTRO}</p>`));
    await waitFor(tab, `$ui(".fab")`);
    await b.popup("/early", "setTap", { enabled: false });
    await sleep(2300);
    equal((await b.popup("/early", "getState")).tap, false, "tap state after settle pass");
    return tab;
  },
};

const WOVEN = "They said the house was sold to someone from the coast.";
const WOVEN_OUT = "They said the húsið (house) was sold to someone from the coast.";
const isWoven = `$t("a") === ${JSON.stringify(WOVEN_OUT)}`;
const weaveTests = {
  async "mixes words in, underlines them, and handles later text"(b) {
    const tab = await b.open("/weave", page(`<p id="a">${WOVEN}</p><button id="b">${WOVEN}</button>
      <p id="e" contenteditable>${WOVEN}</p><div style="height:4000px"></div><p id="far">${WOVEN}</p>`));
    await waitFor(tab, isWoven);
    equal(await tab.evaluate(`[...CSS.highlights.get("ti-weave")].map(String)`), ["húsið"], "underlined");
    equal(await tab.evaluate(`[$t("b"), $t("e"), $t("far")]`), [WOVEN, WOVEN, WOVEN], "button, editor, off-screen");
    await tab.evaluate(`document.getElementById("a").insertAdjacentHTML("afterend", '<p id="n">${WOVEN}</p>')`);
    await waitFor(tab, `$t("n") === ${JSON.stringify(WOVEN_OUT)}`);
    // Text streamed onto a woven node must not be woven twice.
    await tab.evaluate(`document.getElementById("a").firstChild.appendData(" It was cheap.")`);
    await sleep(2000);
    equal(await tab.evaluate(`$t("a")`), WOVEN_OUT + " It was cheap.", "appended text");
    // The page may also append to its own copy, wiping our swap: the same one must come back.
    await tab.evaluate(`document.getElementById("n").firstChild.nodeValue = ${JSON.stringify(WOVEN + " It was cheap.")}`);
    await waitFor(tab, `$t("n") === ${JSON.stringify(WOVEN_OUT + " It was cheap.")}`);
    await sleep(1000);
    equal(await tab.evaluate(`[...CSS.highlights.get("ti-weave")].map(String)`), ["húsið", "húsið"], "underlined after appending");
    return tab;
  },

  async "asks with the whole sentence, and drops a word it did not validate"(b) {
    const tab = await b.open("/context", page(`<p id="a">Nobody lives there. They all said that the house on <a href="#">the hill
      </a> was sold.</p><p id="f">She drove past them all with a friend.</p>`));
    await waitFor(tab, `$t("a").includes("húsið (house)") && $t("f").includes("með (with)")`);
    equal(await tab.evaluate(`$t("f")`), "She drove past them all með (with) a friend.", "synonym");
    const sent = mock.sentences.filter((s) => s.includes("the hill")).map((s) => s.replace(/\s+/g, " "));
    equal(sent, ["They all said that the house on the hill was sold."], "sentence sent once, without its neighbours");
    return tab;
  },

  async "gives up on text the page keeps rewriting"(b) {
    const tab = await b.open("/ticker", page(`<p id="a">0 ${WOVEN}</p>`));
    await waitFor(tab, `$t("a").includes("hús")`);
    for (let i = 1; i <= 5; i++) {
      await tab.evaluate(`document.getElementById("a").firstChild.nodeValue = ${JSON.stringify(`${i} ${WOVEN}`)}`);
      await sleep(2000);
      equal(await tab.evaluate(`$t("a").includes("hús")`), i <= 3, `woven after rewrite ${i}`);
    }
    return tab;
  },

  async "keeps working when the page replaces its body"(b) {
    const tab = await b.open("/turbo", page(`<p id="a">${WOVEN}</p>`));
    await waitFor(tab, isWoven);
    await tab.evaluate(`(() => { const b = document.createElement("body"); b.innerHTML = ${JSON.stringify(`<p id="a">${WOVEN}</p>`)};
      document.body.replaceWith(b); })()`);
    await waitFor(tab, isWoven);
    return tab;
  },

  async "does not fight a page that restores its text"(b) {
    const tab = await b.open("/fight", page(`<p id="a">${WOVEN}</p><script>
      window.writes = 0;
      new MutationObserver(() => {
        const n = document.getElementById("a").firstChild;
        if (n.nodeValue !== ${JSON.stringify(WOVEN)}) { writes++; n.nodeValue = ${JSON.stringify(WOVEN)}; }
      }).observe(document.getElementById("a"), { characterData: true, subtree: true });</script>`));
    await waitFor(tab, `writes`);
    await sleep(2500);
    equal(await tab.evaluate(`[writes, $t("a")]`), [1, WOVEN], "writes and text");
    return tab;
  },

  async "page translation takes over and gives back"(b) {
    const tab = await b.open("/weave-tr", page(`<p id="a">${WOVEN}</p><p id="i">Þetta er íslenska.</p>`));
    await waitFor(tab, isWoven);
    await b.popup("/weave-tr", "translatePage");
    await waitFor(tab, `$t("i") === "EN[Þetta er íslenska.]"`);
    equal(await tab.evaluate(`$t("a")`), WOVEN, "English text while translating");
    await b.popup("/weave-tr", "revertPage");
    await waitFor(tab, isWoven);
    return tab;
  },

  async "leaves Icelandic pages alone"(b) {
    const tab = await b.open("/weave-is", page(`<p>${INTRO}</p><p id="a">${WOVEN}</p>`));
    await sleep(1500);
    equal(await tab.evaluate(`$t("a")`), WOVEN, "text");
    return tab;
  },
};

// These change storage shared by every tab, so they get a browser of their own.
const weaveSwitchTests = {
  async "counts sightings, and the switch reverts open tabs and sticks"(b) {
    const html = page(`<p id="a">${WOVEN}</p>`);
    const tab = await b.open("/switch", html);
    await waitFor(tab, isWoven);
    await until(async () => (await b.worker(`browser.storage.local.get("weaveSeen")`)).weaveSeen?.house === 1, "saved count");
    await b.worker(`browser.storage.local.set({ weaveOff: true })`);
    await waitFor(tab, `$t("a") === ${JSON.stringify(WOVEN)}`);
    const other = await b.open("/switch2", html);
    await sleep(1200);
    equal(await other.evaluate(`$t("a")`), WOVEN, "new tab while off");
    await b.closeTab(other);
    await b.worker(`browser.storage.local.set({ weaveOff: false })`);
    await waitFor(tab, isWoven);
    await b.worker(`browser.storage.local.set({ weaveSites: { "127.0.0.1": false } })`);
    await waitFor(tab, `$t("a") === ${JSON.stringify(WOVEN)}`);
    const used = (await b.worker(`browser.storage.local.get("weaveUsage")`)).weaveUsage;
    equal(used.chars, WOVEN.length, "characters counted, the repeat served from the cache");
    return tab;
  },
};

const weaveOfflineTests = {
  async "without Azure only words that never change are mixed in"(b) {
    const tab = await b.open("/offline", page(`<p id="a">The house by the coast was sold, and nobody ever told them.</p>`));
    await waitFor(tab, `$t("a") === "The house by the coast was sold, og (and) nobody ever told them."`);
    return tab;
  },
};

// A real tap on the first match of a pattern in an element's text.
async function tapText(tab, sel, pattern) {
  const { x, y } = await tab.evaluate(`(() => {
    const n = document.querySelector(${JSON.stringify(sel)}).firstChild, r = document.createRange();
    const at = n.nodeValue.search(new RegExp(${JSON.stringify(pattern)}));
    r.setStart(n, at); r.setEnd(n, at + 2);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await tab.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
}

const weaveRecallTests = {
  async "a familiar word hides its English until tapped, and My words shows it all"(b) {
    const DAY = 86_400_000;
    const source = "They said the house was sold that same evening.";
    const hidden = source.replace("house", "húsið"), shown = source.replace("house", "húsið (house)");
    const step = async () => (await b.worker(`browser.storage.local.get("weaveMemory")`)).weaveMemory?.house;
    const seed = () => b.worker(`browser.storage.local.set({ weaveSeen: { house: 20, water: 2 }, weaveMemory: {} })`);
    const due = async (days) => until(async () => {
      const s = await step();
      return s && Math.abs(s[1] - Date.now() - days * DAY) < 60_000 * 11;
    }, `review in ${days} days`, 9000);

    await seed();
    const link = await b.open("/recall-link", page(`<p id="a"><a href="#x">${source}</a></p>`));
    await waitFor(link, `$t("a") === ${JSON.stringify(shown)}`);      // a tap can't reveal it there
    await due(1);
    await b.closeTab(link);

    await seed();
    const tab = await b.open("/recall", page(`<p id="a">${source}</p>`));
    await waitFor(tab, `$t("a") === ${JSON.stringify(hidden)}`);
    equal(await tab.evaluate(`[...CSS.highlights.get("ti-weave-hidden")].map(String)`), ["húsið"], "underlined");
    await tab.evaluate(`document.getElementById("a").insertAdjacentHTML("afterend", '<p id="later">${source}</p>')`);
    await due(1);
    equal(await tab.evaluate(`$t("later")`), source, "the answer isn't given further down");

    await tapText(tab, "#a", "húsið");
    await waitFor(tab, `$t("a") === ${JSON.stringify(shown)}`);
    equal(await tab.evaluate(`[$ui(".gloss").textContent, $ui(".action").textContent]`), ["house", "I remembered it"], "card");
    await due(0);
    await tab.evaluate(`$ui(".action").click()`);
    await due(1);

    await seed();
    const other = await b.open("/recall-off", page(`<p id="a">${source}</p>`));
    await waitFor(other, `$t("a") === ${JSON.stringify(hidden)}`);
    await b.worker(`browser.storage.local.set({ weaveRecallOff: true })`);
    await waitFor(other, `$t("a") === ${JSON.stringify(shown)}`);
    await due(1);                                                       // not counted as forgotten
    await b.popup("/recall-off", "translatePage");
    await waitFor(other, `!$t("a").includes("húsið")`);
    await b.closeTab(other);

    const list = await b.openOwn("words.html");
    const items = `[...document.querySelectorAll("#list li")].map((li) => li.innerText.replace(/\\s+/g, " "))`;
    await waitFor(list, `document.querySelectorAll("#list li").length >= 2`);
    const all = await list.evaluate(items);
    equal(all.some((t) => /^hús house Next review within a day/.test(t)), true, "house in " + JSON.stringify(all));
    equal(all.some((t) => /^vatn water New · seen \d+ times I know it$/.test(t)), true, "water in " + JSON.stringify(all));
    await list.evaluate(`(() => { const s = document.getElementById("search"); s.value = "HÚS"; s.dispatchEvent(new Event("input")); })()`);
    equal(await list.evaluate(`document.querySelectorAll("#list li").length`), 1, "search");
    await list.evaluate(`document.querySelector("#list button").click()`);
    await waitFor(list, `document.querySelector("#list button").textContent === "Learn again"`);
    await list.evaluate(`document.querySelector("#list button").click()`);
    await waitFor(list, `document.querySelector("#list small").textContent.startsWith("Next review now")`);
    const file = await list.evaluate(`(async () => {
      let blob; const make = URL.createObjectURL;
      URL.createObjectURL = (x) => make.call(URL, blob = x);
      HTMLAnchorElement.prototype.click = () => {};
      document.getElementById("export").click();
      while (!blob) await new Promise((r) => setTimeout(r, 20));
      return blob.text();
    })()`);
    equal(file.split("\n").slice(0, 3), ["#separator:tab", "#html:false", "#columns:Icelandic\tEnglish\tMeanings"], "export header");
    equal(/^hús\thouse\t.*house/.test(file.split("\n")[3]), true, "export row " + file.split("\n")[3]);
    await b.closeTab(list);

    const pop = await b.openOwn("popup.html");
    await waitFor(pop, `!document.getElementById("recall").checked`);
    await pop.evaluate(`document.getElementById("recall").click()`);
    await until(async () => (await b.worker(`browser.storage.local.get("weaveRecallOff")`)).weaveRecallOff === false, "switched on");
    await b.closeTab(pop);
    return tab;
  },
};

const weaveReviewTests = {
  async "drafts aren't sent, overlaid links keep the English, and toggling counts once"(b) {
    const source = "They said the house was sold that same evening.";
    const shown = source.replace("house", "húsið (house)");
    const stored = () => b.worker(`browser.storage.local.get(["weaveSeen", "weaveMemory"])`);
    await b.worker(`browser.storage.local.set({ weaveSeen: { house: 20 } })`);
    const tab = await b.open("/review", page(`
      <div style="position:relative"><p id="a">${source}</p><a href="#x" style="position:absolute;inset:0"></a></div>
      <div><div contenteditable>my secret draft</div><span id="d">they said that the water was shut off.</span></div>
      <p contenteditable>my secret reply <span contenteditable="false">they said that the house was shut off again</span></p>
      <div><textarea>my secret note</textarea><span id="t">they said that this friend was there again.</span></div>`));
    await waitFor(tab, `$t("a") === ${JSON.stringify(shown)}`);
    await waitFor(tab, `$t("d").includes("vatnið (water)")`);
    await until(() => mock.sentences.some((s) => s.includes("this friend was")), "textarea sentence");
    equal(mock.sentences.filter((s) => s.includes("secret")), [], "sent drafts");

    await until(async () => (await stored()).weaveSeen.house === 21, "counted");
    for (const level of ["more", "fewer", "more"]) {
      await b.worker(`browser.storage.local.set({ weaveLevel: "${level}" })`);
      await sleep(400);
    }
    await sleep(3300);
    equal((await stored()).weaveSeen.water, 1, "counted once");
    equal((await stored()).weaveMemory.house[0], 0, "no progress without a test");

    // Streamed text that stops inside a word.
    await tab.evaluate(`document.getElementById("d").insertAdjacentHTML("afterend", '<p id="s">They all said that it was about the water</p>')`);
    await waitFor(tab, `$t("s").endsWith("vatnið (water)")`);
    await tab.evaluate(`document.getElementById("s").firstChild.appendData("fall behind it.")`);
    await waitFor(tab, `$t("s") === "They all said that it was about the waterfall behind it."`);
    return tab;
  },
};

const weaveLearnTests = {
  async "a tap marks a word as learned, with undo, and the amount can be changed"(b) {
    const two = "They said the house was sold, though later that same evening the water was shut off.";
    const more = "They said the húsið (house) was sold, though later that same evening the vatnið (water) was shut off.";
    const tab = await b.open("/learn", page(`<div onclick="window.clicks = (window.clicks || 0) + 1">
      <p id="a">${two}</p><p id="l"><a href="#gone">${WOVEN}</a></p></div>`));
    const known = async () => (await b.worker(`browser.storage.local.get("weaveKnown")`)).weaveKnown || {};
    const tap = (sel) => tapText(tab, sel, "\\S+ \\(");

    await waitFor(tab, `$t("a").includes("(")`);
    await b.worker(`browser.storage.local.set({ weaveLevel: "fewer" })`);
    await waitFor(tab, `(($t("a").match(/\\(/g) || []).length) === 1`);
    await b.worker(`browser.storage.local.set({ weaveLevel: "more" })`);
    await waitFor(tab, `$t("a") === ${JSON.stringify(more)}`);

    await tap("#l a");
    await sleep(200);
    equal(await tab.evaluate(`[location.hash, !!$ui(".action")]`), ["#gone", false], "a link stays a link");

    const clicks = await tab.evaluate(`window.clicks`);
    await tap("#a");
    await waitFor(tab, `$ui(".action")`);
    equal(await tab.evaluate(`[$ui(".headword").textContent, $ui(".lemma").textContent, $ui(".gloss").textContent, window.clicks]`),
      ["húsið", "from hús", "house", clicks], "card");
    equal(await known(), {}, "nothing learned by the tap alone");
    await waitFor(tab, `$ui(".meanings li")?.textContent.includes("house")`);
    await tab.evaluate(`$ui(".disclosure").click()`);
    await waitFor(tab, `$ui(".infl td")`);
    equal(await tab.evaluate(`$ui(".infl td").textContent`), "id4", "table of the noun itself, not a homograph");
    await tab.evaluate(`$ui(".action").click()`);
    await waitFor(tab, `$t("a") === ${JSON.stringify(more.replace("húsið (house)", "house"))}`);
    equal(await tab.evaluate(`[...CSS.highlights.get("ti-weave")].map(String)`), ["vatnið"], "underlined");
    equal(await known(), { house: 1 }, "saved");

    await waitFor(tab, `$ui(".action").textContent === "Undo"`);
    await tab.evaluate(`$ui(".action").click()`);
    await until(async () => !(await known()).house, "undone");
    return tab;
  },
};

const settingsTests = {
  async "iframes respect the look-up setting"(b) {
    pages.set("/frame", page(`<p id="a">${INTRO}</p>`));
    const tab = await b.open("/host", page(`<p>${INTRO}</p><iframe id="f" src="/frame" width="600" height="300"></iframe>`));
    await waitFor(tab, `$ui(".fab")`);
    await sleep(500);
    await tab.evaluate(`$select("a", 0, 5, document.getElementById("f").contentDocument)`);
    await sleep(300);
    equal(await tab.evaluate(`!!$ui(".chip", document.getElementById("f").contentDocument)`), false, "chip in iframe");
    return tab;
  },
};

// --- runner -----------------------------------------------------------------------

const CHROMIUM = findChromium();
if (!CHROMIUM || typeof WebSocket === "undefined") {
  console.log(CHROMIUM
    ? "  - skipped (needs Node 22+ for its built-in WebSocket)"
    : "  - skipped (no Chromium: npx playwright install chromium, or set CHROME_BIN)");
  server.close();
  process.exit(0);
}

// Counts the renderer's DOM nodes, which other same-origin tabs would add to.
const SOLO = "releases translated nodes the page removes";

const KEYED = { azureKey: "test" };

let pass = 0, fail = 0;
async function run(suite, config) {
  const selected = Object.entries(suite).filter(([name]) => name.includes(FILTER));
  if (!selected.length) return;
  const browser = await launch(config);
  const runOne = async ([name, fn]) => {
    try {
      const tab = await fn(browser);
      await browser.closeTab(tab);

      console.log(`  ✓ ${name}`); pass++;
    } catch (e) {
      console.log(`  ✗ ${name}\n      ${e.message}`); fail++;
    }
  };
  try {
    for (const t of selected) if (t[0] === SOLO) await runOne(t);
    await Promise.all(selected.filter(([name]) => name !== SOLO).map(runOne));
  } finally {
    await browser.close();
  }
}
await Promise.all([run(tests, {}), run(settingsTests, { tapToTranslate: false }),
  run(weaveTests, KEYED), run(weaveSwitchTests, KEYED), run(weaveLearnTests, KEYED), run(weaveRecallTests, KEYED), run(weaveReviewTests, KEYED), run(weaveOfflineTests, {})]);
server.close();
server.closeAllConnections();

console.log(`\nE2E checks: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
