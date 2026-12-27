#!/usr/bin/env node
// Validates the extension's JavaScript without a browser:
//   1. Syntax-checks every content/background/popup script (`node --check`).
//   2. Executes icelandic.js (pure, DOM-free) in a sandbox and asserts the
//      Icelandic detector behaves correctly — the logic that decides what gets
//      sent to the metered translation API.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const RES = join(HERE, "..", "..", "Translate Icelandic Extension", "Resources");

const JS_FILES = [
  "messaging.js", "icelandic.js", "ui.js", "pageTranslator.js",
  "wordLookup.js", "weaveWordsMore.js", "weaveWords.js", "weaver.js", "content.js", "background.js", "popup.js",
];

let pass = 0, fail = 0;
const ok = (m) => { console.log("  ✓ " + m); pass++; };
const bad = (m) => { console.log("  ✗ " + m); fail++; };
const eq = (label, got, want) =>
  JSON.stringify(got) === JSON.stringify(want)
    ? ok(`${label} → ${JSON.stringify(got)}`)
    : bad(`${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

console.log("JS syntax:");
for (const f of JS_FILES) {
  try {
    execFileSync(process.execPath, ["--check", join(RES, f)], { stdio: "pipe" });
    ok(f);
  } catch (e) {
    const msg = e.stderr ? e.stderr.toString().split("\n").find(Boolean) : e.message;
    bad(`${f} — ${msg}`);
  }
}

console.log("icelandic.js logic:");
try {
  const code = readFileSync(join(RES, "icelandic.js"), "utf8");
  const sandbox = { window: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: "icelandic.js" });
  const ice = sandbox.window.__TI__ && sandbox.window.__TI__.ice;
  if (!ice) throw new Error("TI.ice was not exported onto window.__TI__");

  // Detector: real Icelandic → true, English → false.
  eq("isLikelyIcelandic('Þetta er íslenskur texti.')", ice.isLikelyIcelandic("Þetta er íslenskur texti."), true);
  eq("isLikelyIcelandic('Ég ætla að fara í búðina.')", ice.isLikelyIcelandic("Ég ætla að fara í búðina."), true);
  eq("isLikelyIcelandic('og að er ekki það')", ice.isLikelyIcelandic("og að er ekki það"), true);
  eq("isLikelyIcelandic('This is plain English text.')", ice.isLikelyIcelandic("This is plain English text."), false);
  eq("isLikelyIcelandic('a')", ice.isLikelyIcelandic("a"), false);
  eq("isLikelyIcelandic('')", ice.isLikelyIcelandic(""), false);

  // Page gate: requires a DENSITY of Icelandic, so a stray þ/accent on an English
  // page must NOT qualify (this is the fix for "the button shows on English sites").
  const isPara = "Þetta er frétt um veðrið á Íslandi. Það verður mjög kalt í dag og á morgun, "
    + "en helgin verður betri. Margir fara til útlanda þegar veturinn kemur. Við þurfum að "
    + "muna eftir því að klæða okkur vel áður en við förum út í kuldann.";
  const enPara = "This is an English news article about travel. Our writer Þóra visited a lovely "
    + "café in the city and wrote about her favorite art. The weather was great and everyone "
    + "had fun during the summer festival downtown this year while the var name stayed put.";
  eq("isLikelyIcelandicPage(real Icelandic paragraph)", ice.isLikelyIcelandicPage(isPara), true);
  eq("isLikelyIcelandicPage(English + stray þ/accent)", ice.isLikelyIcelandicPage(enPara), false);
  eq("isLikelyIcelandicPage('Þetta er gott.')", ice.isLikelyIcelandicPage("Þetta er gott."), false); // too short to judge a page
  eq("isLikelyIcelandicPage('')", ice.isLikelyIcelandicPage(""), false);

  // Single-word selections only need to be word-like.
  eq("isWordLike('hestur')", ice.isWordLike("hestur"), true);
  eq("isWordLike('ÞÓ')", ice.isWordLike("ÞÓ"), true);
  eq("isWordLike('2026')", ice.isWordLike("2026"), false);
} catch (e) {
  bad("icelandic.js load/exec: " + e.message);
}

console.log("weaver.js logic:");
try {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  for (const f of ["icelandic.js", "weaveWordsMore.js", "weaveWords.js", "weaver.js"]) {
    vm.runInContext(readFileSync(join(RES, f), "utf8"), sandbox, { filename: f });
  }
  const weave = sandbox.window.__TI__.weave;
  const weaveWords = sandbox.window.__TI__.weaveWords();
  // Only the first 330 words, so the sentences below hold no more matches than intended.
  const text = (s, seen = {}, limit = 330) => (weave.plan(s, seen, limit) || { text: null }).text;

  const forms = weaveWords.flatMap((w) => Object.keys(w.forms).map((en) => w.kind + " " + en));
  eq("duplicate entries", forms.filter((f, i) => forms.indexOf(f) !== i), []);
  eq("malformed entries", weaveWords.filter((w) => !/^[navx]$/.test(w.kind)
    || Object.entries(w.forms).some(([en, is]) => !en || !is)).map((w) => w.key), []);

  // words-evidence.tsv is written by build-words.mjs, which only lists confirmed words.
  const confirmed = new Set(readFileSync(join(HERE, "..", "words-evidence.tsv"), "utf8").split("\n")
    .map((l) => l.split("\t").slice(0, 3).join("\t")));
  const shipped = weaveWords.flatMap((w) => Object.entries(w.forms).map(([en, is]) => [w.kind, en, is.replace(/\u00a0/g, " ")].join("\t")));
  eq("words without confirmation from the dictionaries", shipped.filter((s) => !confirmed.has(s)), []);
  eq("at least 4500 words", weaveWords.length >= 4500, true);

  eq("noun", text("They bought the house from their landlord."), "They bought the hús (house) from their landlord.");
  eq("plural", text("There were houses along the whole coast."), "There were hús (houses) along the whole coast.");
  eq("infinitive", text("Nobody there wanted to read that aloud."), "Nobody there wanted to lesa (read) that aloud.");
  eq("verb without 'to'", text("They read that aloud every single time."), null);
  eq("phrasal verb", text("They wanted to find out what happened."), null);
  eq("noun used as a verb", text("What would they book if asked nicely?"), null);
  eq("noun used as a verb after he / I'll", [text("Afterwards he hands them their keys nicely."),
    text("Afterwards I'll book them their usual nicely.")], [null, null]);
  eq("proper name", text("They work for the White House Press."), null);
  eq("compound", text("That is a house-made thing from the house's cellar.", {}, 100), null);
  eq("URL", text("They posted that on example.com/house yesterday-ish then left."), null);
  eq("fixed phrase", text("They were eating ice cream at the fair-ground."), null);
  eq("'be' as a helper verb", text("I'd hate for that machine to be looking at me like that."), null);
  eq("weekday",text("They said that the vote is Monday."), "They said that the vote is mánudagur (Monday).");
  eq("too short", text("The house and garden"), null);
  eq("short piece of a paragraph", weave.plan("The house and garden", {}, 330, { context: "The house and garden of the old farm." })?.marks.length, 1);
  eq("not English", text("Das ist ein Hand und Wind Problem hier"), null);
  eq("least-seen word wins", text("What about the house and water supply?", { house: 5, and: 5 }),
    "What about the house and vatn (water) supply?");

  const day = 86_400_000, house = "They bought the house from their landlord.";
  const review = (memory, now = 100 * day, seen = { house: 20 }) =>
    (weave.plan(house, seen, 330, { memory, now, hide: true }) || { text: null }).text;
  eq("new word keeps its English", review({}, 0, { house: 1 }), "They bought the hús (house) from their landlord.");
  eq("familiar word hides its English", review({}), "They bought the hús from their landlord.");
  eq("familiar word shows its English when hiding is off", text(house, { house: 20 }), "They bought the hús (house) from their landlord.");
  eq("word that isn't due only shows with its English", review({ house: [2, 101 * day] }), "They bought the hús (house) from their landlord.");
  eq("and gives way to a new one", (weave.plan("What about the house and water supply?", { house: 20, and: 5 }, 330,
    { memory: { house: [2, 101 * day] }, now: 100 * day }) || {}).text, "What about the house and vatn (water) supply?");
  eq("word comes back when due", review({ house: [2, 99 * day] }), "They bought the hús from their landlord.");
  eq("word due for review goes before a new one",
    text("What about the house and water supply?", { house: 20 }), "What about the hús (house) and water supply?");
  eq("progress", [weave.progress("house", { seen: { house: 2 } }), weave.progress("house", { memory: { house: [1, 5] } }),
    weave.progress("house", { known: { house: 1 } })], ["new", 5, "learned"]);

  eq("phrase", text("They stayed inside for example when it rained."), "They stayed inside til\u00a0dæmis (for example) when it rained.");
  eq("phrase that opens a sentence", text("For example they would stay inside when it rained."), "Til\u00a0dæmis (For example) they would stay inside when it rained.");
  eq("phrase in capitals is left alone", text("They stayed inside FOR EXAMPLE when it rained."), null);
  eq("comparative with 'more'", weave.plan("They thought that one was more popular back then.", {}, Infinity, { known: { back: 1, then: 1, thought: 1, one: 1 } })?.text.includes("(popular)") ?? false, false);
  eq("phrase across a line break", text("They stayed inside for\nexample when it rained."), "They stayed inside til\u00a0dæmis (for\nexample) when it rained.");
  eq("words of a locked phrase stay English", text("They would come back and forth, would they?", {}, 1), null);
  eq("time phrase as an adverb", text("They had shown them that last year."), "They had shown them that í\u00a0fyrra (last year).");
  const noAdverb = ["Last year was great for them, they said.", "They said that was the best of last year.",
    "They were judging by the way it moved."];
  eq("time phrase as a noun", noAdverb.map((s) => (text(s) || "").match(/\((last year|by the way)\)/i)), [null, null, null]);
  eq("part of a longer word is no phrase", text("They looked for examples when it rained outside."), "They looked for dæmi (examples) when it rained outside.");

  const long = "They said the house has water, food, money, friends and music for the week. ".repeat(6);
  const { marks, text: woven } = weave.plan(long, {}, Infinity);
  eq("one swap per sentence", marks.length, 6);
  eq("no word twice in one text", new Set(marks.map((m) => m.key)).size, marks.length);
  eq("marks cover the Icelandic words", marks.every((m) => woven.slice(m.end, m.end + 2) === " ("), true);

  const pair = "They said the house has water and food for the week. ";
  const swaps = (level, s) => (weave.plan(s, {}, Infinity, { level: weave.LEVELS[level] }) || { marks: [] }).marks.length;
  eq("swaps in one sentence, by level", ["normal", "more"].map((l) => swaps(l, pair)), [1, 2]);
  eq("'fewer' takes every other sentence", swaps("fewer", long), 3);
  eq("'fewer' also skips texts of one sentence", swaps("fewer", pair) + swaps("fewer", pair + " "), 1);
  eq("'most' gives the most", swaps("most", long) > swaps("normal", long), true);
  eq("a learned word is left alone", weave.plan("They bought the house from their landlord.", {}, 330, { known: { house: 1 } }), null);

  const next = weaveWords[400];
  const sentence = `They xx xx ${next.kind === "v" ? "to " : ""}${next.key} xx xx.`;
  eq(`the first locked word (${next.key}) stays English`, weave.plan(sentence, {}), null);
  eq("unless the sentence has no other", weave.plan(sentence, {}, undefined, { borrow: true }) !== null, true);
  eq("an unlocked word goes before a borrowed one",
    weave.plan("What about the house and water supply?", { house: 5, and: 9 }, weaveWords.findIndex((w) => w.key === "house") + 1, { borrow: true })
      .marks.map((m) => m.key), ["house"]);
  eq("a learned word unlocks another", weave.plan(sentence, {}, undefined, { known: { [weaveWords[0].key]: 1 } }) !== null, true);
  eq("and unlocks after 10 sightings", weave.plan(sentence, { [weaveWords[0].key]: 10 }) !== null, true);
} catch (e) {
  bad("weaver.js load/exec: " + e.message);
}

console.log("weaveContext.js logic:");
try {
  const { pickForm } = await import("data:text/javascript," + encodeURIComponent(readFileSync(join(RES, "weaveContext.js"), "utf8")));
  const confirmed = new Set(readFileSync(join(HERE, "..", "words-evidence.tsv"), "utf8").split("\n")
    .map((l) => l.split("\t").slice(0, 3).join("\t")));
  const table = JSON.parse(readFileSync(join(RES, "weaveForms.json"), "utf8"));
  // Real Azure answers.
  const old = { text: "Þau keyptu gamla húsið í fyrra.", proj: "0:3-0:2 5:10-4:9 16:18-11:15 20:24-17:21 26:29-23:23" };
  eq("inflected noun", pickForm(old, { at: 20, english: "house" }, table["n house"]), "húsið");
  eq("inflected adjective", pickForm(old, { at: 16, english: "old" }, table["a old"]), "gamla");
  eq("another word than the validated one", pickForm({ text: "Hún fór heim með vinkonu.", proj: "21:26-17:23" },
    { at: 21, english: "friend" }, table["n friend"]), null);
  eq("plural for a singular", pickForm({ text: "húsin", proj: "0:4-0:4" }, { at: 0, english: "house" }, table["n house"]), null);
  eq("capitalised first word", pickForm({ text: "Húsið er", proj: "4:8-0:4" }, { at: 4, english: "house" }, table["n house"]), "húsið");
  const arrive = (text) => pickForm({ text, proj: "3:8-0:" + (text.length - 1) }, { at: 3, english: "arrive", kind: "v" }, table["v arrive"]);
  eq("verb: only the infinitive", [arrive("koma"), arrive("kom")], ["koma", null]);
  eq("infinitive listed first", Object.keys(table).filter((k) => k.startsWith("v ")
    && !confirmed.has(`v\t${k.slice(2)}\t${table[k].split("|")[0]}`)), []);
  const loose = (text, proj, kind = "n") => pickForm({ text, proj }, { at: 4, english: "house", kind }, table["n house"]);
  eq("word Azure left unaligned", loose("Gamla húsið brann.", "0:2-0:4"), "húsið");
  eq("unless the form belongs to another word", loose("Gamla húsið brann.", "0:2-6:10"), null);
  eq("or there are two of them", loose("Húsið er húsið.", "0:2-6:7"), null);
  eq("or ours was aligned to something else", loose("Heimilið er húsið.", "4:8-0:7"), null);
  eq("or it is a verb", loose("Gamla húsið brann.", "0:2-0:4", "v"), null);
  eq("noun that Azure gave to its article", pickForm({ text: "Ég meina, gögnin hljóta að koma einhvers staðar frá.",
    proj: "0:0-0:1 2:5-3:7 6:6-8:8 8:10-10:15 17:19-17:22" }, { at: 12, english: "data", kind: "n" }, table["n data"],
    "I mean, the data has to come from somewhere."), "gögnin");
  eq("but not to the article of another noun", pickForm({ text: "Húsið er við hús.", proj: "0:2-0:4" },
    { at: 21, english: "house", kind: "n" }, table["n house"], "The one there is his house."), null);
  eq("nor a part of a compound", loose("Gamla Airbnb-húsið brann.", "0:2-0:4"), null);
  eq("no alignment", pickForm({ text: "húsið", proj: "" }, { at: 0, english: "house" }, table["n house"]), null);
} catch (e) {
  bad("weaveContext.js: " + e.message);
}

console.log(`\nJS checks: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
