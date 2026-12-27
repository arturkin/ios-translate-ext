// services/inflection.js — BÍN inflection tables via the ylhyra API.
//
// JS port of InflectionService.swift. Two-step flow: search the word to get its lemma + BÍN id,
// then fetch the full paradigm by id. Falls back to a BÍN page link when the API has nothing.
//
// Note: the Swift version sends a descriptive User-Agent. `User-Agent` is a forbidden header for
// fetch() in the browser (silently dropped), and ylhyra only blocks blank/library agents, not the
// browser's own UA, so it is simply omitted here.

const API = "https://ylhyra.is/api/inflection";
const binLink = (w) => `https://bin.arnastofnun.is/leit/${encodeURIComponent(w)}`;

// wordClass ("noun", "verb", "adjective") is optional and settles homographs.
export async function binInflect(word, wordClassHint) {
    const w = (word || "").trim();
    if (!w) return { ok: true, lemma: "", wordClass: "", forms: [], sourceUrl: "" };

    // Step 1 — resolve lemma + BIN_id.
    const search = await api({ search: w, type: "flat" });
    const results = Array.isArray(search?.results) ? search.results : [];
    // With a hint the word is a dictionary form: "vera" is then not a form of "ver". Without one it
    // can be any form ("fer" is mostly "fara"), so the API's order stands.
    const rank = (r) => !wordClassHint ? 0
        : (r.base_word === w ? 2 : 0) + (r.word_categories?.includes(wordClassHint) ? 1 : 0);
    const first = results.filter((r) => typeof r?.BIN_id === "number").sort((a, b) => rank(b) - rank(a))[0];
    if (!first) {
        // No structured match — still hand back a BÍN link the user can open.
        return { ok: true, lemma: w, wordClass: "", forms: [], sourceUrl: binLink(w) };
    }
    const lemma = first.base_word || w;
    const wordClass = Array.isArray(first.word_categories) ? first.word_categories.join(" · ") : "";

    // Step 2 — full paradigm by id.
    const paradigm = await api({ id: String(first.BIN_id), type: "flat" });
    const rows = Array.isArray(paradigm?.results) ? paradigm.results : [];
    const seen = new Set();
    const forms = [];
    for (const r of rows) {
        const form = r?.inflectional_form;
        const cats = r?.inflectional_form_categories;
        if (!form || !Array.isArray(cats)) continue;
        const label = cats.filter((c) => typeof c === "string").join(" · "); // drops the variant number
        const key = label + "" + form;
        if (seen.has(key)) continue;
        seen.add(key);
        forms.push({ label, form });
    }

    return { ok: true, lemma, wordClass, forms, sourceUrl: binLink(lemma) };
}

async function api(params) {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${API}?${qs}`, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error("Unexpected response from the inflection service.");
    return res.json();
}
