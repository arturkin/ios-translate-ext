// weaveContext.js — which form of an Icelandic word fits an English sentence? Imported by both
// background.js files; `align` is their platform-specific call to Azure.
//
// Azure translates the whole sentence and says which Icelandic word stands for which English one.
// Its answer only counts when BÍN lists it as a form of the word we validated (weaveForms.json,
// from scripts/build-words.mjs), so a synonym or a mistranslation is dropped, never shown.

const MONTHLY_CHARS = 1_500_000;    // of Azure's free 2M, so translating pages keeps working
const PAUSE_MS = 2 * 60_000;        // after a failure, before asking again
const BUSY_MS = 20_000;             // the same after "too many requests", which passes quickly
const MIN_UNALIGNED = 4;            // letters
const BATCH = 50;                   // sentences per request
const CACHE_MAX = 1000;
const CACHE_KEY = "weaveSentences";

// The aligned Icelandic word, in a form listed in `forms` ("hús|húsið|..."), or null.
export function pickForm({ text, proj }, { at, english, kind }, forms, sentence = "") {
    if (!proj || !forms) return null;
    // Verbs are only swapped after "to", where nothing but the infinitive (listed first) is right.
    const known = new Set(kind === "v" ? [forms.split("|")[0]] : forms.split("|"));
    // The first word of a sentence is capitalised, but its form is still the lower-case one.
    const formOf = (word) => [word, word.toLowerCase()].find((w) => known.has(w));
    const last = at + english.length - 1;
    const pairs = proj.split(" ").map((p) => p.split("-").map((range) => range.split(":").map(Number))).filter((p) => p[1]);
    for (const [[from, to], [start, end]] of pairs) {
        const hit = from === at && to === last && formOf(text.slice(start, end + 1));
        if (hit) return hit;
    }
    // Azure often leaves a noun out and gives its Icelandic word to the article: "the ability" is
    // one word, "hæfileikinn". So a single form of ours that is free, or the article's, must be it.
    // Short ones are too often something else ("á": river, on).
    if ((kind !== "n" && kind !== "a") || pairs.some(([[from, to]]) => from <= last && to >= at)) return null;
    // Its own article: "the ability", "the old ability".
    const isArticle = ([from, to]) => /^(the|an?)$/i.test(sentence.slice(from, to + 1))
        && /^\s+(\w+\s+)?$/.test(sentence.slice(to + 1, at));
    const free = [...text.matchAll(/[\p{L}-]+/gu)].filter(({ 0: word, index }) => word.length >= MIN_UNALIGNED && formOf(word)
        && pairs.every(([from, [start, end]]) => start >= index + word.length || end < index || isArticle(from)));
    return free.length === 1 ? formOf(free[0][0]) : null;
}

// All meanings of a word we teach, in its dictionary form: { kind, word } -> { meanings: [String] }
let meanings = null;
export async function meaningsOf({ kind, word }) {
    meanings = meanings || fetch(browser.runtime.getURL("weaveMeanings.json")).then((r) => r.json());
    try {
        return { ok: true, meanings: (await meanings)[`${kind} ${word}`] || [] };
    } catch (e) {
        meanings = null;
        throw e;
    }
}

// align: sentences -> [{ text, proj }], aligned to the input order.
export function createWeave(align) {
    const cache = new Map();        // sentence -> { text, proj }
    // Sentences are what the user reads, so they are kept in memory only, never on disk.
    const session = browser.storage.session;
    let forms = null, usage = null, saveTimer = null;

    const load = async () => {
        const [table, stored, kept] = await Promise.all([
            fetch(browser.runtime.getURL("weaveForms.json")).then((r) => r.json()),
            browser.storage.local.get("weaveUsage"),
            session ? session.get(CACHE_KEY).catch(() => ({})) : {},
        ]);
        for (const [k, v] of Object.entries((kept && kept[CACHE_KEY]) || {})) cache.set(k, v);
        usage = stored.weaveUsage || {};
        forms = table;
    };
    let loading = null;

    function saveCacheSoon() {
        if (!session || saveTimer) return;
        saveTimer = setTimeout(() => {
            saveTimer = null;
            while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
            session.set({ [CACHE_KEY]: Object.fromEntries(cache) }).catch(() => {});
        }, 1000);
    }

    async function ask(sentences) {
        const month = new Date().toISOString().slice(0, 7);
        if (usage.month !== month) usage = { month, chars: 0 };
        if (Date.now() < (usage.pausedUntil || 0)) throw new Error(usage.error);
        const size = sentences.reduce((n, s) => n + s.length, 0);
        if (usage.chars + size > MONTHLY_CHARS) throw new Error("This month's Azure allowance is used up.");
        usage.chars += size;        // before the request, so parallel ones can't overshoot
        try {
            const results = await align(sentences);
            sentences.forEach((s, i) => { if (results[i] && results[i].text) cache.set(s, results[i]); });
            delete usage.error;
            delete usage.pausedUntil;
        } catch (e) {
            usage.chars -= size;
            usage.error = e.message;
            usage.pausedUntil = Date.now() + (/HTTP 429/.test(e.message) ? BUSY_MS : PAUSE_MS);
            throw e;
        } finally {
            browser.storage.local.set({ weaveUsage: usage }).catch(() => {});
        }
        saveCacheSoon();
    }

    // items: [{ text, words: [{ at, english, kind }] }] -> { forms: [[string | null]], error? }
    return async function weave({ items = [] } = {}) {
        loading = loading || load().catch((e) => { loading = null; throw e; });
        await loading;
        const missing = [...new Set(items.map((i) => i.text))].filter((t) => !cache.has(t));
        let error;
        try {
            for (let i = 0; i < missing.length; i += BATCH) await ask(missing.slice(i, i + BATCH));
        } catch (e) { error = e.message; }
        return {
            ok: true, error,
            forms: items.map(({ text, words }) => words.map((w) =>
                cache.has(text) ? pickForm(cache.get(text), w, forms[`${w.kind} ${w.english}`], text) : null)),
        };
    };
}
