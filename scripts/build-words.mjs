#!/usr/bin/env node
// build-words.mjs — validates the vocabulary weaver.js teaches, and generates its long tail.
//
// A word may only ship when trusted sources confirm it:
//   form     every Icelandic form is in BÍN with the right case, number and word class
//   meaning  two of these three agree: the Árni Magnússon Institute's human-checked glossary,
//            Wiktionary, Apertium
//   sense    it is a main translation of the English word, not a marginal one
// Hand-picked words (weaveWords.js) that fail are listed and the build stops. The generated ones
// (weaveWordsMore.js) must also be English words with one dominant meaning (WordNet).
// words-evidence.tsv records the sources of each pair; scripts/qa/check_js.mjs compares it with
// what is actually shipped.
//
// Usage:  node scripts/build-words.mjs <dir>     where <dir> holds
//   bin/SHsnid.csv              https://bin.arnastofnun.is/django/api/nidurhal/?file=SHsnid.csv.zip
//   gloss/IS-EN_glossary.tsv    http://hdl.handle.net/20.500.12537/144  (EN_IS_glossary.zip)
//   is.jsonl                    https://kaikki.org/dictionary/Icelandic/kaikki.org-dictionary-Icelandic.jsonl
//   apertium/isl-eng.dix        github.com/apertium/apertium-isl-eng  apertium-isl-eng.isl-eng.dix
//   en50k.txt                   github.com/hermitdave/FrequencyWords  content/2018/en/en_50k.txt
//   wn/package/                 the unpacked wordnet-db npm package
// Hand corrections: scripts/words-exclude.txt, one "kind english" per line.

import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const DIR = process.argv[2];
if (!DIR) throw new Error("usage: build-words.mjs <dir with the source files>");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const RES = here("../Translate Icelandic Extension/Resources/");
const lines = (p) => readFileSync(p, "utf8").split("\n").filter(Boolean);
const add = (map, key, value) => (map.get(key) || map.set(key, new Set()).get(key)).add(value);

const sandbox = { window: { __TI__: { weaveWordsMore: "" } } };
vm.runInNewContext(readFileSync(join(RES, "weaveWords.js"), "utf8"), sandbox);
const phraseWords = new Map();    // word used in a phrase -> is it in BÍN?
for (const { forms } of sandbox.window.__TI__.weaveWords()) {
  for (const is of Object.values(forms)) if (is.includes("\u00a0")) for (const w of is.split("\u00a0")) phraseWords.set(w, false);
}

// --- BÍN: forms ----------------------------------------------------------------

const NOUN = new Set(["kk", "kvk", "hk"]);
const nominative = { singular: new Set(), plural: new Set() };
const nounById = new Map();       // id -> { lemma, singular, plural }
const lemmasOfPlural = new Map(); // "sokkar" -> "sokkur"
const adjectives = new Set(), infinitives = new Set(), others = new Set();
const pronounLemmas = new Map();  // "allt" -> "allur"
for await (const line of createInterface({ input: createReadStream(join(DIR, "bin", "SHsnid.csv")) })) {
  const [lemma, id, cls, , form, tag] = line.split(";");
  if (phraseWords.has(form)) phraseWords.set(form, true);
  if (NOUN.has(cls)) {
    const number = { NFET: "singular", NFFT: "plural" }[tag.replace(/\d$/, "")];
    if (!number) continue;
    nominative[number].add(form);
    if (!nounById.has(id)) nounById.set(id, { lemma });
    nounById.get(id)[number] ||= form;
    if (number === "plural") add(lemmasOfPlural, form, lemma);   // variants too: hringir, hringar
  } else if (cls === "lo") {
    // "fyrri" and the like only exist in the comparative.
    if (/^F[SV]B-KK-NFET/.test(tag) || (tag === "MST-KK-NFET" && form === lemma)) adjectives.add(form);
    others.add(form);
  } else if (cls === "so") {
    if (/^(GM|MM)-NH/.test(tag)) infinitives.add(form);
  } else {
    others.add(form);
    if (cls === "fn") add(pronounLemmas, form, lemma);
  }
}
// Lemma -> its plural, unless homographs disagree about it.
const pluralOf = new Map();
for (const { lemma, singular, plural } of nounById.values()) {
  if (singular !== lemma || !plural) continue;
  pluralOf.set(lemma, pluralOf.has(lemma) && pluralOf.get(lemma) !== plural ? null : plural);
}

function formOk(kind, form, number) {
  // BÍN has no phrases, but it must have their words; the dictionaries confirm the whole.
  if (form.includes(" ")) return form.split(" ").every((w) => phraseWords.get(w));
  if (kind === "n") return number ? nominative[number].has(form) : nominative.singular.has(form) || nominative.plural.has(form);
  if (kind === "a") return adjectives.has(form);
  if (kind === "v") return infinitives.has(form);
  return others.has(form) || nominative.singular.has(form);   // numerals like "hundrað"
}

// --- dictionaries: meanings ------------------------------------------------------

const EVIDENCE = 3;               // times the glossary's sources produced a pair before its human check
const glossary = new Map();       // "kind english" -> [{ is, score, hits }]
for (const l of lines(join(DIR, "gloss", "IS-EN_glossary.tsv"))) {
  const c = l.split("\t");
  const kind = { Noun: "n", "Proper noun": "n", Verb: "v", Adjective: "a" }[c[2]] || "x";
  const counts = c.slice(5, 11).map(Number);
  const entry = { is: c[0], score: Number(c[12]), hits: counts.reduce((x, y) => x + y) };
  const key = kind + " " + c[1];
  if (glossary.has(key)) glossary.get(key).push(entry); else glossary.set(key, [entry]);
}

const wiktionary = new Map();     // "kind icelandic" -> english words
const definitions = new Map();    // "kind icelandic" -> its Wiktionary senses, whole
const BAD = /obsolete|archaic|dated|rare|vulgar|slang|derogatory|offensive|form-of|alt-of/;
for (const l of lines(join(DIR, "is.jsonl"))) {
  const e = JSON.parse(l);
  const kind = { noun: "n", name: "n", verb: "v", adj: "a" }[e.pos] || "x";
  for (const s of e.senses || []) {
    if (BAD.test((s.tags || []).join()) || s.form_of || s.alt_of || !s.glosses) continue;
    add(definitions, kind + " " + e.word, s.glosses.at(-1).replace(/[.:]$/, ""));
    for (const part of s.glosses.at(-1).replace(/\([^)]*\)/g, "").split(/[,;/]/)) {
      add(wiktionary, kind + " " + e.word, part.trim().replace(/^(to|an?|the) /, "").replace(/[.!]$/, ""));
    }
  }
}

const apertium = new Map();
const dix = readFileSync(join(DIR, "apertium", "isl-eng.dix"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
for (const [, l, r] of dix.matchAll(/<p>\s*<l>(.*?)<\/l>\s*<r>(.*?)<\/r>\s*<\/p>/g)) {
  const tag = (l.match(/<s n="(\w+)"/) || [])[1];
  const kind = { n: "n", np: "n", vblex: "v", vbser: "v", vaux: "v", vbhaver: "v", vbmod: "v", adj: "a" }[tag] || "x";
  const plain = (s) => s.replace(/<b\/>/g, " ").replace(/<[^>]*>/g, "").trim();
  add(apertium, kind + " " + plain(l), plain(r));
}

// Dictionaries list base forms and one spelling: look "socks → sokkar" up as "sock → sokkur",
// and "color" also as "colour".
const SPELLING = [["color", "colour"], ["neighbor", "neighbour"], ["gray", "grey"], ["rumor", "rumour"],
  ["behavior", "behaviour"], ["theater", "theatre"], ["jewelry", "jewellery"], ["harbor", "harbour"],
  ["program", "programme"], ["mom", "mum"], ["tire", "tyre"], ["honor", "honour"], ["favor", "favour"],
  ["humor", "humour"], ["armor", "armour"], ["center", "centre"], ["meter", "metre"], ["liter", "litre"],
  ["defense", "defence"], ["license", "licence"], ["plow", "plough"], ["pajamas", "pyjamas"]];
const singulars = (en) => [en.replace(/ies$/, "y"), en.replace(/ves$/, "f"), en.replace(/es$/, ""), en.replace(/s$/, "")];

function sources(kind, en, is) {
  const spelled = [en, ...SPELLING.filter((p) => p.includes(en)).flat()];
  const pairs = spelled.map((n) => [n, is]);
  if (kind === "n") for (const lemma of lemmasOfPlural.get(is) || []) {
    for (const n of spelled.flatMap((s) => [s, ...singulars(s)])) pairs.push([n, lemma]);
  }
  if (kind === "x") for (const lemma of pronounLemmas.get(is) || []) pairs.push([en, lemma]);
  const kinds = kind === "x" ? ["x", "a", "n"] : is.includes(" ") ? [kind, "x"] : [kind];
  const has = (dict) => kinds.some((k) => pairs.some(([n, i]) => dict.get(k + " " + i)?.has(n)));
  const found = kinds.flatMap((k) => pairs.flatMap(([n, i]) => (glossary.get(k + " " + n) || []).filter((e) => e.is === i)));
  return [found.some((e) => e.hits >= EVIDENCE) && "glossary", has(wiktionary) && "wiktionary",
    has(apertium) && "apertium"].filter(Boolean);
}

// How this translation ranks among all of them, 1 = the most common one.
function dominance(kind, en, is) {
  const all = glossary.get(kind + " " + en) || [];
  const top = Math.max(0, ...all.map((e) => e.score));
  const own = Math.max(0, ...all.filter((e) => e.is === is || lemmasOfPlural.get(is)?.has(e.is)).map((e) => e.score));
  return top ? own / top : 0;
}

// --- hand-picked words -------------------------------------------------------------

const evidence = [];
const taken = new Set();
let bad = 0;
for (const { kind, key, forms } of sandbox.window.__TI__.weaveWords()) {
  const list = Object.entries(forms).map(([en, is]) => [en, is.replace(/\u00a0/g, " ")]);
  const problems = [];
  list.forEach(([en, is], i) => {
    taken.add(en);
    if (!formOk(kind, is, list.length > 1 ? ["singular", "plural"][i] : null)) problems.push(`form "${is}" not in BÍN`);
  });
  const [, is] = list[0];
  if (list[1] && !lemmasOfPlural.get(list[1][1])?.has(is)) problems.push(`"${list[1][1]}" is not the plural of "${is}"`);
  const from = sources(kind, key, is);
  if (from.length < 2) problems.push(`meaning only in: ${from.join(", ") || "none"}`);
  else if (kind !== "x" && from.includes("glossary") && dominance(kind, key, is) > 0 && dominance(kind, key, is) < 0.3) {
    problems.push("not a main translation");
  }
  if (problems.length) {
    const better = (glossary.get(`${kind} ${key}`) || []).sort((a, b) => b.score - a.score).slice(0, 4)
      .map((e) => `${e.is}[${sources(kind, key, e.is).length}]`).join(" ");
    console.log(`  ✗ ${kind} ${key} → ${is}: ${problems.join("; ")}   (${better})`);
    bad++;
  }
  for (const [en, form] of list) evidence.push([kind, en, form, from.join("+")].join("\t"));
}
if (bad) {
  console.log(`\n${bad} hand-picked words failed: fix or remove them in weaveWords.js`);
  process.exit(1);
}

// --- generated long tail --------------------------------------------------------------

const enFreq = new Map(lines(join(DIR, "en50k.txt")).map((l) => [l.split(" ")[0], Number(l.split(" ")[1])]));
const senses = new Map();         // lemma -> { n: [use count per sense], v, a, x }
for (const l of lines(join(DIR, "wn", "package", "dict", "index.sense"))) {
  const [key, , , count] = l.split(" ");
  const [lemma, rest] = key.split("%");
  const kind = { 1: "n", 2: "v", 3: "a", 4: "x", 5: "a" }[rest[0]];
  if (!senses.has(lemma)) senses.set(lemma, {});
  (senses.get(lemma)[kind] ||= []).push(Number(count));
}
const sum = (a = []) => a.reduce((x, y) => x + y + 0.5, 0);   // 0.5: untagged senses still count
function oneMeaning(en, kind) {
  const s = senses.get(en);
  if (!s || !s[kind]) return false;
  // Verbs are only used after "to", which already settles the part of speech.
  if (kind !== "v" && sum(s[kind]) / (sum(s.n) + sum(s.v) + sum(s.a) + sum(s.x)) < 0.8) return false;
  return s[kind].length <= 2 || (Math.max(...s[kind]) + 0.5) / sum(s[kind]) >= 0.6;
}

// Past forms that also exist as nouns or adjectives.
const PAST = new Set(("ate beat bent bit blew bore bound bred broke brought built burnt came cast caught chose clung "
  + "crept dealt did done drew drove dug fed fell felt fled flew forgot fought found froze gave given gone got grew "
  + "ground had heard held hid hung kept knew laid lay led left lent lit lost made meant met paid put ran rang read "
  + "rode rose said sang sank sat saw sent set shone shook shot shown shut slept slid sold sought spent spoke spun "
  + "stole stood struck stuck stung sung swam swept swore swung taken taught thought threw told took tore understood "
  + "went woke won wore wound wrote").split(" "));
const IRREGULAR = { wolf: "wolves", loaf: "loaves", half: "halves", hoof: "hooves", louse: "lice", ox: "oxen", crisis: "crises" };
const plurals = (en) => [IRREGULAR[en], en + "s", en + "es", en.replace(/y$/, "ies")].filter((p) => p && p !== en && enFreq.has(p));

const excluded = new Set(lines(here("words-exclude.txt")).filter((l) => !l.startsWith("#")));
const candidates = [];
for (const [key, list] of glossary) {
  const [kind, en] = [key[0], key.slice(2)];
  if (!/^[a-z]{3,}$/.test(en) || !enFreq.has(en) || taken.has(en) || excluded.has(key)) continue;
  if (kind !== "v" && (/(ing|ed)$/.test(en) || PAST.has(en))) continue;
  if (!oneMeaning(en, kind)) continue;
  const best = list.filter((e) => /^[a-záéíóúýöþðæ]{2,}$/.test(e.is) && e.is !== en && dominance(kind, en, e.is) >= 0.5
    && formOk(kind, e.is, kind === "n" ? "singular" : null) && sources(kind, en, e.is).length >= 2)
    .sort((a, b) => sources(kind, en, b.is).length - sources(kind, en, a.is).length || b.score - a.score)[0];
  if (best) candidates.push({ kind, en, is: best.is });
}

const out = [];
for (const { kind, en, is } of candidates.sort((a, b) => enFreq.get(b.en) - enFreq.get(a.en))) {
  if (taken.has(en)) continue;
  taken.add(en);
  const from = sources(kind, en, is).join("+");
  const plural = kind === "n" && pluralOf.get(is) && plurals(en).find((p) => !taken.has(p));
  evidence.push([kind, en, is, from].join("\t"));
  if (plural) { taken.add(plural); evidence.push([kind, plural, pluralOf.get(is), from].join("\t")); }
  out.push([kind, en, is, ...(plural ? [plural, pluralOf.get(is)] : [])].join(" "));
}

// --- inflected forms, to check what the translator answers for a sentence -----------------
// "n house" -> hús, húsið, húsi, ...   Same number as the English word; verbs without participles.

const wanted = new Map();         // Icelandic form shown -> entries
for (const line of evidence) {
  const [kind, en, is] = line.split("\t");
  if (!is.includes(" ")) add(wanted, is, { kind, en, is });
}
const numbersOf = new Map();      // "n house" -> "singular" when the entry also has a plural
for (const { kind, forms } of [...sandbox.window.__TI__.weaveWords(),
  ...out.map((l) => l.split(" ")).map(([kind, en, is, ens, iss]) => ({ kind, forms: ens ? { [en]: is, [ens]: iss } : { [en]: is } }))]) {
  const keys = Object.keys(forms);
  if (keys.length > 1) keys.forEach((en, i) => numbersOf.set(kind + " " + en, i ? "FT" : "ET"));
}

const formsOf = new Map(), changing = new Map(), fixed = new Set();
function readWord(cls, rows) {
  const noun = NOUN.has(cls);
  for (const [form, tag] of rows) for (const entry of wanted.get(form) || []) {
    const key = entry.kind + " " + entry.en;
    const take = (re, map = formsOf) => { for (const [f, t] of rows) if (re.test(t)) add(map, key, f); };
    if (entry.kind === "n" && noun && /^NF[EF]T\d?$/.test(tag)) {
      const number = tag.slice(2, 4);
      if ((numbersOf.get(key) || number) === number) take(new RegExp(number));
    } else if (entry.kind === "v" && cls === "so" && /^(GM|MM)-NH/.test(tag)) {
      take(new RegExp(`^${tag.slice(0, 2)}-(NH|FH|VH|SAGNB)`));
    } else if (entry.kind === "a" && cls === "lo" && /^(F[SV]B|MST)-KK-NFET/.test(tag)) {
      take(tag.startsWith("MST") ? /^MST/ : /^F[SV]B/);
    } else if (entry.kind === "x") {
      if (["fn", "to", "pfn", "gr"].includes(cls)) take(/./);
      else if (cls === "lo" || noun) take(cls === "lo" ? /^F[SV]B/ : new RegExp(tag.slice(2, 4)), changing);
      else if (cls !== "so") fixed.add(key);
    }
  }
}
let current = null, rows = [], currentClass = "";
for await (const line of createInterface({ input: createReadStream(join(DIR, "bin", "SHsnid.csv")) })) {
  const [, id, cls, , form, tag] = line.split(";");
  if (id !== current) { readWord(currentClass, rows); current = id; currentClass = cls; rows = []; }
  rows.push([form, tag]);
}
readWord(currentClass, rows);
// Adverbs like "hátt" are also adjective forms; only words that are nothing else count as those.
for (const [key, forms] of changing) if (!fixed.has(key) && !formsOf.has(key)) formsOf.set(key, forms);

const table = {}, contextual = [];
for (const [key, forms] of formsOf) {
  if (key[0] === "x") { if (forms.size < 2) continue; contextual.push(key.slice(2)); }
  table[key] = [...forms].join("|");
}
const formless = evidence.map((l) => l.split("\t")).filter(([kind, en, is]) => kind !== "x" && !is.includes(" ") && !table[kind + " " + en]);
if (formless.length) throw new Error("no forms for: " + formless.map((f) => f.join(" ")).join(", "));
writeFileSync(join(RES, "weaveForms.json"), JSON.stringify(table).replaceAll('","', '",\n"') + "\n");
console.log(`${Object.keys(table).length} paradigms → weaveForms.json; depend on context: ${contextual.join(" ")}`);

// --- all meanings of the Icelandic words, for the card behind a tap -------------------------
// Wiktionary's senses; without an entry there, what the glossary and Apertium translate it to.

const translations = new Map();   // "kind icelandic" -> [[english, score]]
for (const [key, list] of glossary) for (const e of list) {
  if (e.hits < EVIDENCE || dominance(key[0], key.slice(2), e.is) < 0.3) continue;
  const k = key[0] + " " + e.is;
  if (!translations.has(k)) translations.set(k, []);
  translations.get(k).push([key.slice(2), e.score]);
}
const meanings = {};
for (const line of evidence) {
  const [kind, , is] = line.split("\t");
  const lemmas = kind === "n" && !definitions.has("n " + is) ? [is, ...(lemmasOfPlural.get(is) || [])] : [is];
  const kinds = kind === "x" ? ["x", "a", "n"] : [kind];
  const find = (map) => kinds.flatMap((k) => lemmas.map((l) => map.get(k + " " + l))).find((v) => v && (v.size || v.length));
  const senses = [...(find(definitions) || [])];
  const list = senses.length ? senses
    : [...new Set([...(find(apertium) || []), ...(find(translations) || []).sort((a, b) => b[1] - a[1]).map(([en]) => en)])];
  if (list.length) meanings[`${kind} ${is}`] = list.slice(0, 6).map((m) => m.length > 120 ? m.slice(0, 117) + "…" : m);
}
writeFileSync(join(RES, "weaveMeanings.json"), JSON.stringify(meanings).replaceAll('],"', '],\n"') + "\n");
console.log(`${Object.keys(meanings).length} words with meanings → weaveMeanings.json`);

writeFileSync(join(RES, "weaveWordsMore.js"), `// Generated by scripts/build-words.mjs. Do not edit: add mistakes to scripts/words-exclude.txt.
// Same line format as weaveWords.js, taught after it. Built from: the English-Icelandic glossary 21.09
// (CC BY 4.0) and BÍN (CC BY-SA 4.0), both The Árni Magnússon Institute for Icelandic Studies;
// cross-checked with Wiktionary and Apertium.

(window.__TI__ = window.__TI__ || {}).weaveWordsMore = \`
${out.join("\n")}
\`;

// "x" words that inflect, so their form depends on the sentence. All other "x" words never change.
window.__TI__.weaveInflected = "${contextual.join(" ")}";
`);
writeFileSync(here("words-evidence.tsv"), evidence.join("\n") + "\n");
console.log(`${out.length} words → weaveWordsMore.js, ${evidence.length} forms → words-evidence.tsv`);
