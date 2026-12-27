// content.js — bootstrap. Loads after the helper modules, shows the floating
// "Translate page" button and enables look-up on Icelandic pages (honouring the user's
// defaults from the native app), and listens for quick toggles from the toolbar popup.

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
            const t = n.nodeValue.trim();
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

    function showFab() {
        if (!isTop) return;            // no button in iframes
        TI.ui.showFab((on) => { if (on) TI.page.enable(); else TI.page.revert(); });
        TI.ui.setFabState(TI.page.active);
    }

    // Turn look-up + the floating button on ONLY for (likely) Icelandic pages, so the
    // extension stays dormant on English sites like google.com. The popup toggles can
    // still force it on for any page. Runs at most once, so it never overrides a toggle
    // the user has flipped since.
    let activated = false;
    let lookUpChosen = false;          // the popup toggle was used, so it wins
    async function activateForLanguage() {
        if (activated || !TI.ice.isLikelyIcelandicPage(sampleText(2000))) return;
        activated = true;
        const { lookUp, autoTranslate } = await loadSettings();
        if (lookUp && !lookUpChosen) TI.word.setEnabled(true);
        // Iframes have no button to revert with, so only the top frame auto-translates.
        if (autoTranslate && isTop) TI.page.enable();
        showFab();
    }

    activateForLanguage();
    setTimeout(activateForLanguage, 1800); // SPA / lazy content settle

    // Messages from the popup. Always answer with the current page state so the
    // popup checkboxes can stay in sync.
    browser.runtime.onMessage.addListener((msg) => {
        if (!msg || !msg.command) return;
        switch (msg.command) {
            case "translatePage": TI.page.enable(); showFab(); break;
            case "revertPage": TI.page.revert(); TI.ui.setFabState(false); break;
            case "setTap": lookUpChosen = true; loadSettings(); TI.word.setEnabled(msg.enabled); break;
            case "getState": break;
        }
        return Promise.resolve({
            ok: true,
            pageActive: TI.page.active,
            tap: TI.word.enabled,
        });
    });
})();
