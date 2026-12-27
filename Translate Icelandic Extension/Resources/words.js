// words.js — the page behind "My words" in the popup: every word met so far, with search,
// marking as learned (and back) and an export for Anki. State is what weaver.js stores.

const TI = window.__TI__;
const $ = (id) => document.getElementById(id);
const listEl = $("list"), searchEl = $("search"), filterEl = $("filter");

const vocabulary = new Map();           // key -> [{ kind, icelandic }]
for (const { kind, key, forms } of TI.weaveWords()) {
    if (!vocabulary.has(key)) vocabulary.set(key, []);
    vocabulary.get(key).push({ kind, icelandic: forms[key].replace(/\u00a0/g, " ") });
}

let words = [];

async function load() {
    const { weaveSeen: seen = {}, weaveKnown: known = {}, weaveMemory: memory = {} } =
        await browser.storage.local.get(["weaveSeen", "weaveKnown", "weaveMemory"]);
    words = [...new Set([...Object.keys(seen), ...Object.keys(known)])]
        .filter((key) => vocabulary.has(key))     // a word may have left the list in an update
        .map((key) => ({
            key, entries: vocabulary.get(key), seen: seen[key] || 0,
            icelandic: [...new Set(vocabulary.get(key).map((e) => e.icelandic))].join(", "),
            progress: TI.weave.progress(key, { seen, known, memory }),
        }))
        .sort((a, b) => b.seen - a.seen || a.key.localeCompare(b.key));
    show();
}

const group = ({ progress }) => typeof progress === "number" ? "review" : progress;

function describe({ progress, seen }) {
    const times = seen === 1 ? "seen once" : `seen ${seen} times`;
    if (progress === "learned") return `Learned · ${times}`;
    if (progress === "new") return `New · ${times}`;
    const days = Math.ceil((progress - Date.now()) / 86_400_000);
    return `Next review ${days <= 0 ? "now" : days === 1 ? "within a day" : `in ${days} days`} · ${times}`;
}

function shown() {
    const q = searchEl.value.trim().toLowerCase();
    return words.filter((w) => (filterEl.value === "all" || group(w) === filterEl.value)
        && (w.key.toLowerCase().includes(q) || w.icelandic.toLowerCase().includes(q)));
}

function show() {
    const count = (g) => words.filter((w) => group(w) === g).length;
    $("summary").textContent = words.length
        ? `${words.length} words met: ${count("new")} new, ${count("review")} in review, ${count("learned")} learned.`
        : "No words yet. They appear here once you have met them on an English page.";
    const list = shown();
    $("export").disabled = !list.length;
    listEl.replaceChildren(...list.map((w) => {
        const li = document.createElement("li"), text = document.createElement("div");
        const word = document.createElement("b"), status = document.createElement("small");
        word.textContent = w.icelandic;
        word.lang = "is";
        status.textContent = describe(w);
        text.append(word, ` ${w.key}`, status);
        const button = document.createElement("button");
        const learned = w.progress === "learned";
        button.type = "button";
        button.textContent = learned ? "Learn again" : "I know it";
        button.setAttribute("aria-label", `${button.textContent}: ${w.icelandic}`);
        button.addEventListener("click", () => setLearned(w.key, !learned));
        li.append(text, button);
        return li;
    }));
}

async function setLearned(key, learned) {
    const { weaveKnown = {}, weaveMemory = {} } = await browser.storage.local.get(["weaveKnown", "weaveMemory"]);
    if (learned) weaveKnown[key] = 1; else delete weaveKnown[key];
    if (!learned) delete weaveMemory[key];    // "Learn again": up for review right away
    await browser.storage.local.set({ weaveKnown, weaveMemory });
}

// Anki's text import: a header, then tab-separated fields.
async function exportAnki() {
    const meanings = await fetch("weaveMeanings.json").then((r) => r.json());
    const clean = (s) => s.replace(/[\t\r\n"]+/g, " ").trim();
    const rows = shown().map((w) => {
        const all = w.entries.flatMap(({ kind, icelandic }) => meanings[`${kind} ${icelandic}`] || []);
        return [w.icelandic, w.key, [...new Set(all)].join("; ")].map(clean).join("\t");
    });
    const text = ["#separator:tab", "#html:false", "#columns:Icelandic\tEnglish\tMeanings", ...rows].join("\n") + "\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "icelandic-words.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

searchEl.addEventListener("input", show);
filterEl.addEventListener("change", show);
$("export").addEventListener("click", exportAnki);
browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.weaveSeen || changes.weaveKnown || changes.weaveMemory)) load();
});
load();
