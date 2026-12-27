// popup.js — toolbar popup. Shows the active translation backend and offers
// per-session toggles for the current tab (full-page translate, tap-to-look-up).
// Persistent defaults live in the app; this just drives the current page.

const pageBox = document.getElementById("page");
const tapBox = document.getElementById("tap");
const statusEl = document.getElementById("status");
const hintEl = document.getElementById("hint");

async function activeTab() {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    return tabs[0];
}

async function tellTab(command, extra) {
    const tab = await activeTab();
    if (!tab) throw new Error("no active tab");
    // Target the top frame only — with all_frames the message would otherwise fan
    // out to every iframe and the popup could bind to/drive an arbitrary subframe.
    return browser.tabs.sendMessage(tab.id, Object.assign({ command }, extra), { frameId: 0 });
}

async function backendLabel() {
    try {
        const s = await browser.runtime.sendMessage({ type: "status" });
        if (!s || !s.ok) return "Backend unavailable";
        const azure = s.provider === "azure" && s.hasKey;
        hintEl.hidden = azure;
        if (!azure) return "Backend: free fallback (MyMemory)";
        return "Backend: Azure" + (s.region ? " (" + s.region + ")" : "");
    } catch (_) {
        return "Backend unavailable";
    }
}

// Sync the checkboxes with the page. False when there is no content script to talk to
// (restricted page, or permission not granted).
async function refreshPageState() {
    let state = null;
    try { state = await tellTab("getState"); } catch (_) { /* no content script */ }
    const available = !!(state && state.ok);
    pageBox.checked = available && state.pageActive;
    tapBox.checked = available && state.tap;
    pageBox.disabled = tapBox.disabled = !available;
    return available;
}

pageBox.addEventListener("change", () => {
    tellTab(pageBox.checked ? "translatePage" : "revertPage").catch(() => {});
});

tapBox.addEventListener("change", () => {
    tellTab("setTap", { enabled: tapBox.checked }).catch(() => {});
});

Promise.all([backendLabel(), refreshPageState()]).then(([backend, available]) => {
    statusEl.textContent = available ? backend : "Not available on this page";
});
