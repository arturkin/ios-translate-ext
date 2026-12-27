// services/mymemory.js — keyless fallback backend (MyMemory).
//
// JS port of FallbackTranslationProvider.swift. Used when no Azure key is baked in, so a fresh
// clone with no config still translates. MyMemory takes one text per request; a few run at once so
// a full page batch finishes inside the content script's 20s timeout.

const ENDPOINT = "https://api.mymemory.translated.net/get";
const PARALLEL = 4;

// texts: string[] -> string[] aligned to input order. A text that failed comes back as "", which
// background.js never caches, so it is retried later. Throws only if every text failed.
export async function myMemoryTranslate(texts, from, to) {
    const langpair = `${from}|${to}`;
    const out = new Array(texts.length).fill("");
    let next = 0, failures = 0, lastError;

    async function worker() {
        while (next < texts.length) {
            const i = next++;
            try {
                out[i] = await translateOne(texts[i], langpair);
            } catch (e) {
                failures++;
                lastError = e;
            }
        }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker));

    if (failures && failures === texts.length) throw lastError;
    return out;
}

async function translateOne(text, langpair) {
    const url =
        `${ENDPOINT}?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(langpair)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Translation service returned HTTP ${res.status}`);
    const obj = await res.json().catch(() => null);
    const tr = obj?.responseData?.translatedText;
    if (typeof tr !== "string") {
        throw new Error("Unexpected response from the translation service.");
    }
    // Quota and length errors arrive as HTTP 200 with the message in place of the translation.
    if (Number(obj.responseStatus) !== 200) throw new Error(tr);
    return tr;
}
