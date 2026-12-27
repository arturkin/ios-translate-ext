// content.js — bootstrap. Loads after the helper modules, shows the floating
// "Translate page" button and enables look-up on Icelandic pages (honouring the user's
// defaults from the native app), mixes Icelandic words into the other pages, and listens
// for quick toggles from the toolbar popup.

(() => {
    "use strict";
    const TI = window.__TI__;
    const isTop = window.top === window;

    // Sample up to `limit` chars of text without forcing layout (innerText) or
    // allocating the whole page's text (textContent) — matters on large pages.
    function sampleText(limit) {
        const root = document.body || document.documentElement;
        if (!root) return "";
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let out = "", n;
        while (out.length < limit && (n = walker.nextNode())) {
            const tag = n.parentElement && n.parentElement.tagName;
            if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") continue;
            const t = TI.weave.original(n).trim();
            if (t) out += t + " ";
        }
        return out;
    }

    // Asked for only once the page needs it: every call wakes the background worker and
    // the native handler, which would be wasted on English pages and ad iframes.
    let settings = null;
    function loadSettings() {
        settings = settings || TI.bg.status().catch(() => ({})).then((s) => {
            TI.settings = {
                useWiktionary: s.useWiktionary !== false,
                useBin: s.useBin !== false,
            };
            return { lookUp: s.tapToTranslate !== false, autoTranslate: s.autoTranslate === true };
        });
        return settings;
    }
    TI.loadSettings = loadSettings;    // for the card of a mixed-in word

    // Mixing Icelandic into a page and translating Icelandic out of it can't both run.
    let settled = false;
    let activated = false;             // this is an Icelandic page
    function syncWeave() {
        TI.weave.allow(isTop && settled && !activated && !TI.page.active);
    }

    function translatePage() {
        TI.weave.allow(false);
        TI.page.enable();
    }

    function revertPage() {
        TI.page.revert();
        syncWeave();
    }

    function showFab() {
        if (!isTop) return;            // no button in iframes
        TI.ui.showFab((on) => { if (on) translatePage(); else revertPage(); });
        TI.ui.setFabState(TI.page.active);
    }

    // Turn look-up + the floating button on ONLY for (likely) Icelandic pages, so they
    // stay dormant on English sites like google.com. The popup toggles can
    // still force it on for any page. Runs at most once, so it never overrides a toggle
    // the user has flipped since.
    let lookUpChosen = false;          // the popup toggle was used, so it wins
    async function activateForLanguage() {
        if (activated || !TI.ice.isLikelyIcelandicPage(sampleText(2000))) return;
        activated = true;
        syncWeave();
        const { lookUp, autoTranslate } = await loadSettings();
        if (lookUp && !lookUpChosen) TI.word.setEnabled(true);
        // Iframes have no button to revert with, so only the top frame auto-translates.
        if (autoTranslate && isTop) translatePage();
        showFab();
    }

    activateForLanguage();
    setTimeout(activateForLanguage, 1800); // SPA / lazy content settle

    // Changing text before a framework has hydrated the page can make it re-render.
    const settle = () => setTimeout(() => { settled = true; syncWeave(); }, 500);
    if (document.readyState === "complete") settle();
    else window.addEventListener("load", settle, { once: true });

    // Messages from the popup. Always answer with the current page state so the
    // popup checkboxes can stay in sync.
    browser.runtime.onMessage.addListener((msg) => {
        if (!msg || !msg.command) return;
        switch (msg.command) {
            case "translatePage": translatePage(); showFab(); break;
            case "revertPage": revertPage(); TI.ui.setFabState(false); break;
            case "setTap": lookUpChosen = true; loadSettings(); TI.word.setEnabled(msg.enabled); break;
            case "getState": break;
        }
        return TI.weave.site().then((weaveSite) => ({
            ok: true,
            pageActive: TI.page.active,
            tap: TI.word.enabled,
            weaveSite,
        }));
    });
})();
