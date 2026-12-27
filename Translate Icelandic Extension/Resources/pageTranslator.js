// pageTranslator.js — full-page "read it in English" mode.
//
// Walks visible text nodes, keeps the ones that look Icelandic, and replaces them
// in place (originals are kept so the toggle can revert). Two observers keep it
// fast and quota-friendly:
//   • IntersectionObserver — only translate text once it scrolls near the viewport.
//   • MutationObserver     — pick up text injected later (infinite feeds, Facebook).
// We replace Text-node values only (never element markup), so page event handlers
// and layout survive untouched.
//
// Per-node bookkeeping is weak: an infinite feed discards nodes constantly, and a
// strong reference here would pin every one of them for the life of the page.

(() => {
    "use strict";
    const TI = (window.__TI__ = window.__TI__ || {});

    const SKIP = new Set([
        "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION",
        "CODE", "PRE", "KBD", "SAMP", "TITLE"
    ]);
    const CHUNK = 40;          // max text nodes per translate request
    const MAX_CHARS = 9000;    // max chars per request (well under the API's 50k cap)
    const FLUSH_MS = 150;      // debounce before sending a batch
    const MUTATE_MS = 400;     // debounce for re-scanning mutated DOM
    const RETRY_MS = 2000;     // delay before the one automatic retry after a failure
    const MAX_ROOTS = 400;     // more changed subtrees than this → one full re-scan

    let enabled = false;
    let session = 0;                        // bumped on revert, so late responses are dropped
    let io = null, mo = null;
    let flushTimer = null, mutateTimer = null;
    let failing = false;                    // last request failed (already reported + retried)
    let pendingRoots = [];                  // subtrees added/changed since last re-scan
    let pendingFull = false;                // coalesce a mutation storm into one full scan
    const queued = new Set();               // TextNode pending translation
    const inFlight = new Set();             // TextNode in a request right now
    const translated = new WeakMap();       // TextNode -> { source, english }
    let waiting = new WeakMap();            // Element -> Set<TextNode> waiting to be seen

    // The page may rewrite a node we translated (React reuses them); it then no longer
    // holds our English and counts as fresh text.
    function isTranslated(node) {
        const t = translated.get(node);
        return !!t && t.english === node.nodeValue;
    }

    function isCandidate(node) {
        if (queued.has(node) || inFlight.has(node) || isTranslated(node)) return false;
        const p = node.parentElement;
        if (!p || SKIP.has(p.tagName)) return false;
        // isContentEditable can force a style recalc, so it goes last.
        return TI.ice.isLikelyIcelandic(node.nodeValue) && !p.isContentEditable;
    }

    function scan(root) {
        if (root.nodeType === Node.TEXT_NODE) {
            if (isCandidate(root)) observeNode(root);
            return;
        }
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) if (isCandidate(n)) observeNode(n);
    }

    function observeNode(node) {
        const el = node.parentElement;
        let set = waiting.get(el);
        if (!set) { set = new Set(); waiting.set(el, set); io.observe(el); }
        set.add(node);
    }

    function onIntersect(entries) {
        for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue;
            io.unobserve(target);
            const set = waiting.get(target);
            waiting.delete(target);
            if (!set) continue;
            for (const node of set) if (isCandidate(node)) queued.add(node);
        }
        if (queued.size) scheduleFlush();
    }

    function scheduleFlush() {
        if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
    }

    // Take up to CHUNK nodes AND ~MAX_CHARS off the front of `batch`, so a page of long
    // paragraphs never exceeds the translation API's per-request limit.
    function takeChunk(batch) {
        let count = 0, chars = 0;
        while (count < batch.length && count < CHUNK) {
            chars += batch[count].nodeValue.length;
            if (count && chars > MAX_CHARS) break;
            count++;
        }
        return batch.splice(0, count);
    }

    async function flush() {
        flushTimer = null;
        const mySession = session;
        const batch = [...queued].filter((n) => n.isConnected);
        queued.clear();
        for (const n of batch) inFlight.add(n);

        while (batch.length) {
            const jobs = takeChunk(batch).map((node) => {
                const source = node.nodeValue;
                const [, lead, core, trail] = source.match(/^(\s*)([\s\S]*?)(\s*)$/);
                return { node, source, lead, core, trail };
            });
            let translations = [], error;
            try {
                ({ translations, error } = await TI.bg.translate(jobs.map((j) => j.core)));
            } catch (err) {
                error = err.message;
            }
            if (mySession !== session) return; // toggled off mid-flight — don't re-apply English

            const missed = [];
            jobs.forEach((job, i) => {
                if (error && !translations[i]) missed.push(job.node);
                else apply(job, translations[i]);
            });
            if (error) {
                requeue([...missed, ...batch]);
                reportFailure(error);
                return;
            }
            failing = false;
        }
    }

    // Put nodes back so a later pass retries instead of losing the text permanently.
    function requeue(nodes) {
        for (const n of nodes) {
            inFlight.delete(n);
            queued.add(n);
        }
    }

    // One toast and one automatic retry per outage, not per request.
    function reportFailure(message) {
        if (failing) return;
        failing = true;
        TI.ui.toast("Translation failed: " + message, "err");
        setTimeout(() => { if (enabled) scheduleFlush(); }, RETRY_MS);
    }

    function apply({ node, source, lead, core, trail }, text) {
        inFlight.delete(node);
        if (!node.isConnected) return;
        // The page changed it while we were waiting: translate what it says now.
        if (node.nodeValue !== source) { scan(node); return; }
        // Skip empties and no-op/fallback results (translation === source): leave the
        // node unmarked so a later pass can retry it.
        if (!text || text === core) return;
        const english = lead + text + trail;
        translated.set(node, { source, english });   // mark before edit so MO skips it
        node.nodeValue = english;
    }

    function onMutations(records) {
        // Collect just the added/changed subtrees, not the whole document — this is
        // critical on infinite feeds (Facebook) that mutate constantly.
        for (const r of records) {
            if (pendingFull) break;
            if (r.type === "characterData") pendingRoots.push(r.target);
            else for (const n of r.addedNodes) pendingRoots.push(n);
            // A mutation storm → coalesce into one whole-document re-scan rather than
            // thousands of overlapping subtree walks.
            if (pendingRoots.length > MAX_ROOTS) { pendingFull = true; pendingRoots = []; }
        }
        if ((pendingRoots.length || pendingFull) && !mutateTimer) {
            mutateTimer = setTimeout(rescan, MUTATE_MS);
        }
    }

    function rescan() {
        mutateTimer = null;
        const roots = pendingFull ? [document.body] : pendingRoots;
        pendingRoots = [];
        pendingFull = false;
        for (const root of roots) if (root.isConnected) scan(root);
    }

    function enable() {
        if (enabled) return;
        enabled = true;
        failing = false;
        io = new IntersectionObserver(onIntersect, { rootMargin: "200px" });
        mo = new MutationObserver(onMutations);
        scan(document.body);
        mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    function revert() {
        if (!enabled) return;
        enabled = false;
        session++;
        io.disconnect();
        mo.disconnect();
        io = mo = null;
        clearTimeout(flushTimer);
        clearTimeout(mutateTimer);
        flushTimer = mutateTimer = null;
        queued.clear();
        inFlight.clear();
        waiting = new WeakMap();
        pendingRoots = [];
        pendingFull = false;

        // From the root, not <body>: pages may have moved a translated node out of it.
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
            if (isTranslated(n)) n.nodeValue = translated.get(n).source;
            translated.delete(n);
        }
    }

    TI.page = { enable, revert, get active() { return enabled; } };
})();
