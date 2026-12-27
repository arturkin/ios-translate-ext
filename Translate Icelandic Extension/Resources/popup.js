// popup.js — toolbar popup. Shows the active translation backend and offers
// per-session toggles for the current tab (full-page translate, tap-to-look-up).
// Persistent defaults live in the app; this just drives the current page. The exception is
// word mixing: its switch is saved here and every open tab follows it (see weaver.js).

const weaveBox = document.getElementById("weave");
const siteRow = document.getElementById("siteRow");
const siteBox = document.getElementById("site");
const hostEl = document.getElementById("host");
const usageEl = document.getElementById("usage");
const recallBox = document.getElementById("recall");
const levelBox = document.getElementById("level");
const progressEl = document.getElementById("progress");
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
    if (available && state.weaveSite) {
        siteRow.hidden = false;
        hostEl.textContent = state.weaveSite.host;
        siteBox.checked = state.weaveSite.on;
    }
    return available;
}

pageBox.addEventListener("change", () => {
    tellTab(pageBox.checked ? "translatePage" : "revertPage").catch(() => {});
});

tapBox.addEventListener("change", () => {
    tellTab("setTap", { enabled: tapBox.checked }).catch(() => {});
});

async function showWeave() {
    const { weaveOff, weaveSeen = {}, weaveKnown = {}, weaveLevel = "normal", weaveUsage, weaveRecallOff } =
        await browser.storage.local.get(["weaveOff", "weaveSeen", "weaveKnown", "weaveLevel", "weaveUsage", "weaveRecallOff"]);
    recallBox.checked = weaveRecallOff !== true;
    if (weaveUsage) {
        usageEl.textContent = weaveUsage.error ? "Only words that never change: " + weaveUsage.error
            : weaveUsage.month === new Date().toISOString().slice(0, 7)
                ? `${weaveUsage.chars.toLocaleString("en")} characters sent to Azure this month` : "";
    }
    weaveBox.checked = weaveOff !== true;
    levelBox.value = weaveLevel;
    const met = Object.keys(weaveSeen).length;
    progressEl.textContent = met ? `${met} words met, ${Object.keys(weaveKnown).length} learned` : "";
}

siteBox.addEventListener("change", async () => {
    const { weaveSites = {} } = await browser.storage.local.get("weaveSites");
    weaveSites[hostEl.textContent] = siteBox.checked;
    await browser.storage.local.set({ weaveSites });
});

recallBox.addEventListener("change", () => {
    browser.storage.local.set({ weaveRecallOff: !recallBox.checked }).catch(() => {});
});

document.getElementById("words").addEventListener("click", (e) => {
    e.preventDefault();
    browser.tabs.create({ url: browser.runtime.getURL("words.html") }).then(() => window.close());
});

levelBox.addEventListener("change", () => {
    browser.storage.local.set({ weaveLevel: levelBox.value }).catch(() => {});
});

weaveBox.addEventListener("change", () => {
    browser.storage.local.set({ weaveOff: !weaveBox.checked }).catch(() => {});
});

showWeave().catch(() => { weaveBox.disabled = levelBox.disabled = recallBox.disabled = true; });

Promise.all([backendLabel(), refreshPageState()]).then(([backend, available]) => {
    statusEl.textContent = available ? backend : "Not available on this page";
});
