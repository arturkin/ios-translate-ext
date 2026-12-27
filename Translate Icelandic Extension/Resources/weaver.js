// weaver.js — learn while reading: swaps a few words of English text for Icelandic,
// keeping the original behind them: "a new hús (house)".
//
// Words that never change ("og", "ekki") are swapped right here. For the rest the form depends on
// the sentence, so the background asks Azure (weaveContext.js); without an answer they stay English.
// The list unlocks gradually, because repetition is what teaches: START words at first, then one
// more per UNLOCK_EVERY sightings. A sentence with too few of them borrows locked ones. A word seen REVIEW_AT times comes back at growing
// intervals and without its English: "a new hús". A tap shows the English and starts it over.
//
// Like pageTranslator.js we only rewrite Text-node values, never markup, and keep
// per-node state weak. The underline is a CSS highlight, which needs no elements either.

(() => {
    "use strict";
    const TI = (window.__TI__ = window.__TI__ || {});

    const UNLOCK_EVERY = 10;   // sightings of any word, so rare words never hold up new ones
    const REVIEW_AT = 10;      // sightings before a word is checked from memory
    const REVIEW_DAYS = [0, 1, 3, 7, 16, 35, 80];
    const DAY = 86_400_000;
    const FORGOTTEN_MS = 10 * 60_000;
    const START = 400;         // words unlocked from the beginning
    // `per` swaps in one of `every` sentences; a long sentence counts as several.
    const LEVELS = {
        fewer: { every: 2, per: 1 }, normal: { every: 1, per: 1 },
        more: { every: 1, per: 2 }, most: { every: 1, per: Infinity },
    };
    const LONG = 15;           // words
    const GAP = 3;             // at least this many words from one swap to the next
    const MIN_WORDS = 6;       // shorter text is mostly UI labels
    const NEARBY = 300;        // characters around a piece of a paragraph that tell if it is English prose
    const QUIET_MS = 800;     // leave text alone until the page stops changing it
    const SAVE_MS = 3000;
    const MAX_PENDING = 400;   // more changed subtrees than this → one full re-scan
    const FLUSH_MS = 100;      // collect the visible text into one request
    const MAX_SENTENCE = 600;  // longer ones are not sent
    const BLOCK = "p,li,td,th,dd,dt,h1,h2,h3,h4,h5,h6,blockquote,figcaption,div,section,article,main,aside,body";
    const BREAK = BLOCK + ",br,hr";
    const EDITOR = "textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]";
    const LINK = "a,[role=link]";
    const MAX_REWRITES = 3;   // countdowns and the like: give up instead of flickering
    const HIGHLIGHT = "ti-weave";

    const SKIP = "script,style,noscript,textarea,select,title,code,pre,kbd,samp,svg,math,"
        + "button,label,nav,[role=button],[role=navigation],[role=menu],[role=tab],[role=textbox],"
        + "[translate=no],.notranslate";

    // Other languages share many short words with English, but not these.
    const ENGLISH = /\b(the|and|you|your|that|this|with|have|has|from|they|what|would|which|their|there|been|about|it's|don't|i'm)\b/i;
    // Whole words only: no hyphenated compounds, possessives, URLs, handles or file names.
    const WORD = /(?<![^\s"“‘—–])[A-Za-z]+(?=[.,!?;:"”’)…]*(?:\s|$))/g;
    // Fixed phrases where the word-for-word translation is wrong.
    const PHRASES = /\b(ice cream|hot dogs?|high school|(?:other|first|second|on|at|by) hand|hand side|room for|day one|next door|good (?:morning|night|evening|luck)|state of the art|on air|as good as|no big deal|as well|black (?:hole|box)|white house|big deal|real estate|real time|or so|not only|dry run|cold war|red flags?|green light|short term|now that|go to sleep|as soon as|social media|open source|to have to|the very|be (?:\w+ )?\w+(?:ing|ed))\b/gi;
    // After these a noun is really a verb: "to book", "you name it".
    const BEFORE_VERB = new Set(["to", "will", "can", "could", "would", "should", "must", "may",
        "might", "cannot", "i", "you", "we", "they", "he", "she", "it", "who", "please", "let's"]);
    // Phrases we teach only where they stand on their own; see standsAlone.
    const ADVERBIAL = /^(this|last|every|yesterday|tomorrow|good|by the way|no problem|three times|at first|at the moment|for the moment|in advance)\b/i;
    const CONTRACTION = /('ll|'d|n't)$/;
    // "to find out" is not "finna".
    const PARTICLE = /^\s+(out|up|down|off|on|over|away|back|in|into|through|apart)\b/i;

    const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
    let lookup = null;         // English form -> [{ kind, key, index, icelandic }]
    let phrases = null;        // matches any English phrase we teach
    let inflected = null;      // "x" words whose form depends on the sentence
    function buildLookup() {
        lookup = new Map();
        inflected = new Set(TI.weaveInflected.split(" "));
        TI.weaveWords().forEach(({ kind, key, forms }, index) => {
            for (const en of Object.keys(forms)) {
                const list = lookup.get(en) || [];
                list.push({ kind, key, index, icelandic: forms[en] });
                lookup.set(en, list);
            }
        });
        const longestFirst = [...lookup.keys()].filter((en) => en.includes(" ")).sort((a, b) => b.length - a.length);
        phrases = new RegExp(`(?<![^\\s"“‘—–(])(?:${longestFirst.join("|")})(?=[.,!?;:"”’)…]*(?:\\s|$))`, "gi");
    }

    function sightings(seen) {
        let sum = 0, reviewed = 0;
        for (const k of Object.keys(seen)) {
            sum += seen[k];
            if (seen[k] >= REVIEW_AT) reviewed++;   // appears rarely from now on, so another word takes its place
        }
        return { sum, reviewed };
    }

    function fits(kind, before, after) {
        if (kind === "v") return before === "to" && !PARTICLE.test(after);
        // "more popular" is one word in Icelandic: "vinsælli".
        if (kind === "a" && /^(more|most|less|least)$/.test(before)) return false;
        return kind !== "n" || !(BEFORE_VERB.has(before) || CONTRACTION.test(before));
    }

    // "This year was great", "the best of last year", "by the way it moves": no adverbs, other Icelandic.
    const standsAlone = (source, start, end) => /^\s*([.,!?;:)…"”—–]|$)/.test(source.slice(end))
        && !/\b(of|for|from|since|than|by|until|till|in|during|to|a|an|the|and|or)\s+$/i.test(source.slice(0, start));

    // --- when a word comes back ----------------------------------------------------
    // A word is new until it was seen REVIEW_AT times. After that it returns at growing intervals,
    // for a check from memory: read past it and the interval grows, look it up and it starts over.

    const isNew = (key, seen, memory) => !memory[key] && (seen[key] || 0) < REVIEW_AT;
    const isDue = (key, memory, now) => !memory[key] || memory[key][1] <= now;

    // A word tested on this page must not show up with its English further down.
    const tested = new Set();
    const givesAway = (key, memory, now) => tested.has(key) && !isDue(key, memory, now);

    const remembered = ([step] = [0], now) => {
        const next = Math.min(step + 1, REVIEW_DAYS.length - 1);
        return [next, now + REVIEW_DAYS[next] * DAY];
    };
    const forgotten = (now) => [0, now + FORGOTTEN_MS];

    // For the word list: "learned", "new" or the time of the next review.
    function progress(key, { seen = {}, memory = {}, known = {} }) {
        if (Object.hasOwn(known, key)) return "learned";
        if (isNew(key, seen, memory)) return "new";
        return memory[key] ? memory[key][1] : 0;
    }

    // Every word in the text that could be swapped, in its dictionary form.
    // `known` holds the words marked as learned: never used again, each unlocks another one.
    // `context`: the paragraph, when the text is only a part of it. `borrow`: also the words still locked, for sentences with too few others.
    function candidates(source, seen, limit, { known = {}, memory = {}, now = Date.now(), borrow = false, context = source } = {}) {
        const total = (context.match(/\S+/g) || []).length;
        if (total < MIN_WORDS || !ENGLISH.test(context) || TI.ice.isLikelyIcelandic(source)) return [];
        if (!lookup) buildLookup();

        const { sum, reviewed } = sightings(seen);
        if (limit === undefined) limit = START + Math.floor(sum / UNLOCK_EVERY) + reviewed + Object.keys(known).length;
        const sentences = [...segmenter.segment(source.replace(/\s/g, " "))].map(({ index, segment }) =>
            ({ end: index + segment.length, room: Math.max(1, Math.round((segment.match(/\S+/g) || []).length / LONG)) }));
        const usable = (o) => (borrow || o.index < limit) && !Object.hasOwn(known, o.key) && !givesAway(o.key, memory, now);
        const found = [];
        const take = (o, english, at) => found.push({
            at, english, kind: o.kind, icelandic: o.icelandic, base: o.icelandic, key: o.key,
            inflects: o.kind !== "x" || inflected.has(english),
            review: !isNew(o.key, seen, memory) && isDue(o.key, memory, now),
            familiar: !isNew(o.key, seen, memory),
            locked: o.index >= limit && isNew(o.key, seen, memory),
            index: o.index,
            position: (source.slice(0, at).match(/\S+/g) || []).length,
            sentence: sentences.find((s) => at < s.end),
            // Offset by the length, so that of many one-sentence texts every other one is odd.
            odd: (sentences.findIndex((s) => at < s.end) + source.length) % 2,
        });

        // Phrases first. Their words are never swapped one by one, not even while the phrase is locked.
        let text = source;
        for (const m of source.replace(/\s/g, " ").matchAll(phrases)) {
            const [option] = lookup.get(m[0].toLowerCase());
            const capital = /^[A-Z][a-z ]+$/.test(m[0]);
            if (usable(option) && (capital || /^[a-z ]+$/.test(m[0]))
                && (!ADVERBIAL.test(m[0]) || standsAlone(source, m.index, m.index + m[0].length))) {
                take(option, source.slice(m.index, m.index + m[0].length), m.index);
                if (capital) found.at(-1).icelandic = option.icelandic[0].toUpperCase() + option.icelandic.slice(1);
            }
            text = text.slice(0, m.index) + "_".repeat(m[0].length) + text.slice(m.index + m[0].length);
        }
        text = text.replace(PHRASES, (m) => "_".repeat(m.length));

        for (const m of text.matchAll(WORD)) {
            const options = lookup.get(m[0]);
            if (!options) continue;
            const before = ((text.slice(0, m.index).match(/(\S+)\s+$/) || [])[1] || "").toLowerCase().replace("’", "'");
            const after = text.slice(m.index + m[0].length);
            const hit = options.find((o) => usable(o) && fits(o.kind, before, after));
            if (hit) take(hit, m[0], m.index);
        }
        return found;
    }

    // Words due for review first, then the new ones, least-seen first, so common ones don't crowd out
    // the rest. Familiar words that aren't due only fill the gaps, with their English. Locked words
    // come last, the most common first, and only where a sentence would have fewer than `per`.
    function choose(found, seen, { every, per }) {
        const chosen = [];
        for (const f of [...found].sort((a, b) => b.review - a.review || a.locked - b.locked || a.familiar - b.familiar
            || (a.locked ? a.index - b.index : (seen[a.key] || 0) - (seen[b.key] || 0)) || a.at - b.at)) {
            if (every > 1 && f.odd) continue;
            const here = chosen.filter((c) => c.sentence === f.sentence).length;
            if (here < (f.locked ? per : per * f.sentence.room)
                && chosen.every((c) => c.key !== f.key && Math.abs(c.position - f.position) >= GAP)) chosen.push(f);
        }
        return chosen.sort((a, b) => a.at - b.at);
    }

    // What follows the Icelandic word; nothing for one that is to be remembered.
    const tail = (mark) => mark.hidden ? "" : ` (${mark.english})`;

    // `hide`: show words that are up for review without their English.
    function render(source, chosen, hide) {
        let out = "", from = 0;
        const marks = [];
        for (const { at, english, icelandic, base, key, kind, inflects, review } of chosen) {
            out += source.slice(from, at);
            const mark = { start: out.length, end: out.length + icelandic.length, key, english, base, kind, inflects,
                review, hidden: !!hide && review };
            marks.push(mark);
            out += icelandic + tail(mark);
            from = at + english.length;
        }
        return { text: out + source.slice(from), marks };
    }

    // Pure, for the tests: the swaps for one piece of text, all in their dictionary form.
    function plan(source, seen, limit, { level = LEVELS.normal, hide = false, ...state } = {}) {
        const chosen = choose(candidates(source, seen, limit, state), seen, level);
        return chosen.length ? render(source, chosen, hide) : null;
    }

    // --- page side ---------------------------------------------------------------

    let allowed = false;                    // content.js: this page may be woven
    let wanted = false;                     // the user's switch, from storage
    let running = false;
    let seen = {}, unsaved = {};
    let known = {};                         // words marked as learned
    let memory = {}, unsavedMemory = {};    // word -> [step in REVIEW_DAYS, time of the next review]
    let recall = true;                      // the popup switch: hide the English at a review
    let level = LEVELS.more;
    let saveTimer = null, settleTimer = null;
    let io = null, mo = null;
    let woven = new WeakMap();              // TextNode -> { source, text, rewrites, marks, ranges }
    const counted = new WeakMap();          // TextNode -> words already counted in it
    let waiting = new WeakMap();           // TextNode -> its text, while the background is asked
    let queue = [], flushTimer = null;
    const pending = new Map();              // changed subtree -> time of its last change
    const canHighlight = typeof Highlight === "function" && !!CSS.highlights;
    const highlight = canHighlight ? new Highlight() : null;
    const hiddenHighlight = canHighlight ? new Highlight() : null;   // words without their English

    function isFresh(node) {
        const w = woven.get(node);
        // A page that put its own text back wins; weaving again could loop forever.
        return !w || (w.rewrites <= MAX_REWRITES && node.nodeValue !== w.text && node.nodeValue !== w.source);
    }

    function scan(root) {
        const consider = (n) => {
            const el = n.parentElement;
            if (el && n.nodeValue.length > 20 && isFresh(n) && !el.closest(SKIP)) io.observe(el);
        };
        if (root.nodeType === Node.TEXT_NODE) return consider(root);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) consider(n);
    }

    function onIntersect(entries) {
        for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue;
            io.unobserve(target);
            // closest() as well, for the non-editable chips inside an editor.
            if (target.isContentEditable || target.closest(EDITOR)) continue;
            for (const n of [...target.childNodes]) {
                if (n.nodeType === Node.TEXT_NODE && isFresh(n)) weave(n);
            }
        }
    }

    // The page may have appended to its text, either to our version or to its own copy of the
    // original: then the swaps already there stay and only the new part is looked at.
    function split(node) {
        const value = node.nodeValue;
        const w = woven.get(node);
        const start = w && [w.text, w.source].find((t) => value.startsWith(t));
        // Streamed text that stopped inside a word: "the car" + "pet". Start over with all of it.
        if (start !== undefined && /\w$/.test(w.source) && /^\w/.test(value.slice(start.length))) {
            return { w: { source: "", text: "", marks: [], ranges: [] }, added: original(node), rewrites: w.rewrites };
        }
        return start === undefined
            ? { w: { source: "", text: "", marks: [], ranges: [] }, added: value, rewrites: w ? w.rewrites + 1 : 0 }
            : { w, added: value.slice(start.length), rewrites: w.rewrites };
    }

    function weave(node) {
        const value = node.nodeValue;
        if (waiting.get(node) === value) return;
        const { w, added, rewrites } = split(node);
        // Links cut a paragraph into short pieces. Elsewhere short pieces are mostly labels.
        let context = added;
        if (node.parentElement.closest("p")) {
            const { text, at } = surroundings(node);
            context = text.slice(Math.max(0, at - NEARBY), at + value.length + NEARBY);
        }
        const found = rewrites <= MAX_REWRITES ? candidates(added, seen, undefined, { known, memory, borrow: true, context }) : [];
        // Only sentences we would use get sent, but then with every word we could use in them.
        const asks = new Map();             // sentence -> { text, words: [{ at, found }] }
        if (choose(found, seen, level).some((f) => f.inflects)) {
            const around = surroundings(node);
            const sentence = (f) => sentenceAt(around, around.at + w.source.length + f.at);
            for (const f of choose(found, seen, level)) {
                const s = f.inflects && sentence(f);
                if (s) asks.set(s.start, { text: s.text, words: [] });
            }
            for (const f of found) {
                if (!f.inflects) continue;
                f.icelandic = null;         // until confirmed
                const s = sentence(f);
                if (s && asks.has(s.start)) asks.get(s.start).words.push({ at: s.at, found: f });
            }
        }
        if (!asks.size) return apply(node, found);
        waiting.set(node, value);
        queue.push({ node, value, found, asks: [...asks.values()] });
        if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
    }

    async function flush() {
        flushTimer = null;
        const batch = queue, mine = waiting;
        queue = [];
        const asks = batch.flatMap((q) => q.asks);
        let forms = [];
        try {
            ({ forms } = await TI.bg.weave(asks.map(({ text, words }) => ({
                text, words: words.map(({ at, found }) => ({ at, english: found.english, kind: found.kind })),
            }))));
        } catch (_) { /* then only the words that never change are used */ }
        asks.forEach(({ words }, i) => words.forEach(({ found }, j) => {
            found.icelandic = (forms[i] && forms[i][j]) || null;
        }));
        if (mine !== waiting) return;       // stopped or restarted meanwhile
        for (const { node, value, found } of batch) {
            if (waiting.get(node) === value) waiting.delete(node);
            if (node.isConnected && node.nodeValue === value) apply(node, found);
        }
    }

    // The text of the paragraph around a node, because links and bold text split its sentences.
    // Kept until the current run of weave() calls is over, for blocks with many text nodes.
    let blocks = new Map();                 // block -> { text, starts: TextNode -> index, lines }
    function surroundings(node) {
        const block = node.parentElement.closest(BLOCK) || node.parentElement;
        if (!blocks.size) queueMicrotask(() => { blocks = new Map(); });
        if (!blocks.has(block)) blocks.set(block, readBlock(block));
        const { text, starts, lines } = blocks.get(block);
        return { text, lines, at: starts.get(node) };
    }

    function readBlock(block) {
        // What the user types is never sent, so editors only leave a break behind.
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => {
            if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
            if (n.matches("script,style,noscript")) return NodeFilter.FILTER_REJECT;
            if (!n.matches(EDITOR)) return NodeFilter.FILTER_ACCEPT;
            text += "\n";
            return NodeFilter.FILTER_REJECT;
        });
        const starts = new Map();
        let text = "", n;
        while ((n = walker.nextNode())) {
            if (n.nodeType === Node.ELEMENT_NODE) {
                if (n.matches(BREAK)) text += "\n";
                continue;
            }
            starts.set(n, text.length);
            text += original(n).replace(/[\r\n\t]/g, " ");  // a line break in the source is no break on the page
        }
        return { text, starts, lines: new Map() };
    }

    function sentenceAt({ text: all, lines }, position) {
        const from = all.lastIndexOf("\n", position - 1) + 1;
        if (!lines.has(from)) {
            const to = all.indexOf("\n", from);
            lines.set(from, [...segmenter.segment(all.slice(from, to < 0 ? undefined : to))]
                .map(({ index, segment }) => ({ index: index + from, segment })));
        }
        const s = lines.get(from).find((x) => position >= x.index && position < x.index + x.segment.length);
        if (!s) return null;
        const start = s.index + s.segment.length - s.segment.trimStart().length;
        const text = s.segment.trim();
        return text.length <= MAX_SENTENCE ? { start, text, at: position - start } : null;
    }

    function apply(node, found) {
        const value = node.nodeValue;
        const { w, added, rewrites } = split(node);
        // Checked again: another text may have used the word since.
        const now = Date.now();
        const usable = found.filter((f) => f.icelandic && !Object.hasOwn(known, f.key)
            && (!f.review || isDue(f.key, memory, now)) && !givesAway(f.key, memory, now));
        // A tap on a link can't show the English, so it stays visible there.
        const chosen = choose(usable, seen, level);
        const hide = recall && canHighlight && chosen.some((f) => f.review) && !opensLink(node);
        const result = render(added, chosen, hide);
        const fresh = result.marks.map((m) => ({ ...m, start: m.start + w.text.length, end: m.end + w.text.length }));
        const marks = [...w.marks, ...fresh];
        if (!found.length && !marks.length && !woven.has(node)) return;

        const text = w.text + result.text;
        if (text !== value) node.nodeValue = text;
        w.ranges.forEach(unmark);
        woven.set(node, { source: w.source + added, text, rewrites, marks, ranges: marks.map((m) => mark(node, m)) });

        // Only once per text: switching off and on again is no new reading.
        if (!counted.has(node)) counted.set(node, new Set());
        const before = counted.get(node);
        for (const { key, review, hidden } of result.marks) {
            if (before.has(key)) continue;
            before.add(key);
            seen[key] = (seen[key] || 0) + 1;
            unsaved[key] = (unsaved[key] || 0) + 1;
            // Remembered, unless it gets tapped. With its English shown it was no test: same step again.
            if (hidden) {
                tested.add(key);
                remember(key, remembered(memory[key], now));
            } else if (review) remember(key, [memory[key]?.[0] || 0, now + DAY]);
        }
        if (result.marks.length) saveSoon();
    }

    // Also where a link lies over the text, as on many cards.
    function opensLink(node) {
        if (node.parentElement.closest(LINK)) return true;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        // The middle of the part on screen: elementFromPoint finds nothing elsewhere.
        const middle = (from, to, size) => (Math.max(from, 0) + Math.min(to, size)) / 2;
        const top = document.elementFromPoint(middle(r.left, r.right, innerWidth), middle(r.top, r.bottom, innerHeight));
        return !!top && !!top.closest(LINK);
    }

    function remember(key, state) {
        memory[key] = unsavedMemory[key] = state;
        saveSoon();
    }

    function saveSoon() {
        if (!saveTimer) saveTimer = setTimeout(save, SAVE_MS);
    }

    function mark(node, { start, end, hidden }) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        if (canHighlight) (hidden ? hiddenHighlight : highlight).add(range);
        return range;
    }

    function unmark(range) {
        if (!canHighlight) return;
        highlight.delete(range);
        hiddenHighlight.delete(range);
    }

    // Rewrites the swaps of a text: `change` returns the new mark, or null for plain English.
    function remark(node, w, change) {
        const rest = node.nodeValue.slice(w.text.length);
        const marks = [];
        let text = "", from = 0;
        for (const m of w.marks) {
            text += w.text.slice(from, m.start);
            from = m.end + tail(m).length;
            const next = change(m);
            if (next) {
                const icelandic = w.text.slice(m.start, m.end);
                marks.push({ ...next, start: text.length, end: text.length + icelandic.length });
                text += icelandic + tail(next);
            } else {
                text += m.english;
            }
        }
        text += w.text.slice(from);
        node.nodeValue = text + rest;
        w.ranges.forEach(unmark);
        woven.set(node, { ...w, text, marks, ranges: marks.map((m) => mark(node, m)) });
    }

    function eachWoven(fn) {
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) if (woven.has(n)) fn(n, woven.get(n));
    }

    // Puts the English back for words that were just marked as learned; other swaps stay.
    function dropKnown() {
        eachWoven((node, w) => {
            if (!node.nodeValue.startsWith(w.text) || !w.marks.some((m) => Object.hasOwn(known, m.key))) return;
            remark(node, w, (m) => Object.hasOwn(known, m.key) ? null : m);
        });
    }

    // Hiding was switched off: show the English everywhere, without counting it as forgotten.
    function showHidden() {
        eachWoven((node, w) => {
            if (!node.nodeValue.startsWith(w.text) || !w.marks.some((m) => m.hidden)) return;
            remark(node, w, (m) => ({ ...m, hidden: false }));
        });
    }

    // Shows the English of a word that was up for review, which means it was forgotten.
    // Returns how to take that back.
    function reveal(node, hit) {
        const before = memory[hit.key];
        remark(node, woven.get(node), (m) => m.start === hit.start ? { ...m, hidden: false } : m);
        remember(hit.key, forgotten(Date.now()));
        return () => remember(hit.key, before || remembered(undefined, Date.now()));
    }

    // --- tapping a swapped word --------------------------------------------------
    // Pointer events, because iOS sends no click for a tap on plain text. Links keep their tap.

    let down = null, swallowUntil = 0;
    function onDown(e) {
        down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, at: Date.now() } : null;
    }

    function onUp(e) {
        const d = down;
        down = null;
        if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || Date.now() - d.at > 500) return;
        if (!(e.target instanceof Element) || e.target.closest("a,[role=link]")) return;
        const hit = wordAt(e.target, e.clientX, e.clientY);
        if (!hit) return;
        swallowUntil = Date.now() + 400;
        showWord(hit, hit.hidden ? reveal(hit.node, hit) : null);
    }

    // The page must not also react to the tap, e.g. by collapsing the comment.
    function onClick(e) {
        if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); }
        swallowUntil = 0;
    }

    function wordAt(el, x, y) {
        for (const node of el.childNodes) {
            const w = woven.get(node);
            if (!w || !node.nodeValue.startsWith(w.text)) continue;
            for (const m of w.marks) {
                const range = document.createRange();
                range.setStart(node, m.start);
                range.setEnd(node, m.end + tail(m).length);
                const rect = [...range.getClientRects()].find((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
                if (rect) return { ...m, node, rect, icelandic: w.text.slice(m.start, m.end) };
            }
        }
        return null;
    }

    // `takeBack`: only for a word that was up for review, undoes that looking it up counts as forgotten.
    function showWord({ rect, key, english, icelandic, base, kind, inflects }, takeBack) {
        const { body, reposition } = TI.ui.open(rect);
        const line = (cls, text) => {
            const el = document.createElement("div");
            el.className = cls;
            el.textContent = text;
            return el;
        };
        const button = (label, run) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "action";
            b.textContent = label;
            b.addEventListener("click", run);
            return b;
        };
        const action = (label, learned, then) => button(label, async () => {
            try { await setKnown(key, learned); then(); } catch (_) { TI.ui.toast("Couldn't save that", "err"); }
        });
        const ask = () => {
            body.replaceChildren(line("headword", icelandic),
                line("lemma", base === icelandic.toLowerCase() ? "" : "from " + base), line("gloss", english));
            if (takeBack) body.append(button("I remembered it", () => { takeBack(); TI.ui.hide(); }));
            body.append(action("I know this word", true, done));
            const word = base.replace(/\u00a0/g, " ");
            const slot = document.createElement("div");
            body.append(slot);
            reposition();
            TI.loadSettings().then(() => {      // the app can switch both parts off
                if (slot.parentNode !== body) return;
                if (inflects && TI.settings.useBin) {
                    const wordClass = line("lemma", "");
                    TI.word.addInflections(body, word, wordClass, reposition, { n: "noun", v: "verb", a: "adjective" }[kind]);
                    body.lastElementChild.append(wordClass);
                }
                TI.word.addDictionary(body, word);
                reposition();
            });
            TI.bg.meanings(kind, word).then(({ meanings }) => {
                if (!meanings.length) return;
                const list = document.createElement("ul");
                list.className = "meanings";
                for (const m of meanings) list.append(Object.assign(document.createElement("li"), { textContent: m }));
                TI.word.section(slot, `Meanings of ${word}`).append(list);
                reposition();
            }).catch(() => { /* the rest of the card is still useful */ });
        };
        const done = () => {
            body.replaceChildren(line("headword", icelandic), line("gloss", "Learned. It won't be mixed in again."),
                action("Undo", false, ask));
            reposition();
        };
        ask();
    }

    // Every tab, this one included, follows through storage.onChanged.
    async function setKnown(key, learned) {
        const { weaveKnown = {} } = await browser.storage.local.get("weaveKnown");
        if (learned) weaveKnown[key] = 1; else delete weaveKnown[key];
        await browser.storage.local.set({ weaveKnown });
    }

    // Ranges hold their node strongly, so drop the ones whose text is gone.
    function pruneMarks() {
        if (!canHighlight) return;
        for (const r of [...highlight, ...hiddenHighlight]) if (r.collapsed || !r.startContainer.isConnected) unmark(r);
    }

    // Adds to what is stored instead of overwriting it: other tabs count too.
    async function save() {
        clearTimeout(saveTimer);
        saveTimer = null;
        const add = unsaved, reviews = unsavedMemory;
        unsaved = {};
        unsavedMemory = {};
        if (!Object.keys(add).length && !Object.keys(reviews).length) return;
        try {
            const { weaveSeen = {}, weaveMemory = {} } = await browser.storage.local.get(["weaveSeen", "weaveMemory"]);
            for (const k of Object.keys(add)) weaveSeen[k] = (weaveSeen[k] || 0) + add[k];
            await browser.storage.local.set({ weaveSeen, weaveMemory: { ...weaveMemory, ...reviews } });
        } catch (_) { /* extension reloaded; losing a few counts is fine */ }
    }

    function onMutations(records) {
        const now = Date.now();
        for (const r of records) {
            if (r.type === "characterData") pending.set(r.target, now);
            else for (const n of r.addedNodes) pending.set(n, now);
        }
        if (pending.size > MAX_PENDING) {
            // Keep the first time, or a page that never rests would never be scanned.
            const since = pending.get(document.body) ?? now;
            pending.clear();
            pending.set(document.body, since);
        }
        if (!settleTimer) settleTimer = setTimeout(settle, QUIET_MS);
    }

    function settle() {
        settleTimer = null;
        const now = Date.now();
        for (const [root, changed] of pending) {
            if (now - changed < QUIET_MS) continue;
            pending.delete(root);
            if (root.isConnected) scan(root);
        }
        pruneMarks();
        if (pending.size) settleTimer = setTimeout(settle, QUIET_MS);
    }

    function start() {
        running = true;
        if (canHighlight) {
            CSS.highlights.set(HIGHLIGHT, highlight);
            CSS.highlights.set(HIGHLIGHT + "-hidden", hiddenHighlight);
        }
        io = new IntersectionObserver(onIntersect);
        mo = new MutationObserver(onMutations);
        scan(document.body);
        // Not <body>: some sites replace it to navigate.
        mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
        document.addEventListener("pointerdown", onDown, true);
        document.addEventListener("pointerup", onUp, true);
        document.addEventListener("click", onClick, true);
    }

    function stop() {
        running = false;
        io.disconnect();
        mo.disconnect();
        io = mo = null;
        clearTimeout(settleTimer);
        settleTimer = null;
        pending.clear();
        clearTimeout(flushTimer);
        flushTimer = null;
        queue = [];
        waiting = new WeakMap();
        document.removeEventListener("pointerdown", onDown, true);
        document.removeEventListener("pointerup", onUp, true);
        document.removeEventListener("click", onClick, true);
        if (canHighlight) { highlight.clear(); hiddenHighlight.clear(); }
        eachWoven((node) => { node.nodeValue = original(node); });
        woven = new WeakMap();
    }

    function original(node) {
        const w = woven.get(node);
        return w && node.nodeValue.startsWith(w.text)
            ? w.source + node.nodeValue.slice(w.text.length) : node.nodeValue;
    }

    // Mail and chat are off unless switched on in the popup: their text is too private to send.
    const PRIVATE = /(^|\.)(mail\.google|outlook\.(live|office|office365)|mail\.yahoo|mail\.proton|app\.fastmail|icloud|chat\.google|docs\.google|messages\.google|web\.whatsapp|messenger|discord|teams\.(microsoft|live)|app\.slack)\.(com|me)$|^(outlook|teams)\.cloud\.microsoft$|^web\.telegram\.org$/;
    let sites = {};                         // host -> true/false, chosen in the popup
    const siteOn = () => sites[location.hostname] ?? !PRIVATE.test(location.hostname);

    function sync() {
        const on = allowed && wanted && siteOn() && !!document.body;
        if (on && !running) start();
        else if (!on && running) stop();
    }

    let loaded = null;
    function load() {
        loaded = loaded || browser.storage.local.get(["weaveOff", "weaveSeen", "weaveKnown", "weaveLevel", "weaveSites",
            "weaveMemory", "weaveRecallOff"]).then((s) => {
            memory = s.weaveMemory || {};
            recall = s.weaveRecallOff !== true;
            sites = s.weaveSites || {};
            wanted = s.weaveOff !== true;
            known = s.weaveKnown || {};
            level = LEVELS[s.weaveLevel] || LEVELS.more;
            seen = s.weaveSeen || {};
            browser.storage.onChanged.addListener((changes, area) => {
                if (area !== "local") return;
                if (changes.weaveSeen) {
                    seen = { ...changes.weaveSeen.newValue };
                    for (const k of Object.keys(unsaved)) seen[k] = (seen[k] || 0) + unsaved[k];
                }
                if (changes.weaveMemory) memory = { ...changes.weaveMemory.newValue, ...unsavedMemory };
                if (changes.weaveRecallOff) {
                    recall = changes.weaveRecallOff.newValue !== true;
                    if (!recall && running) showHidden();
                }
                if (changes.weaveKnown) {
                    known = changes.weaveKnown.newValue || {};
                    if (running) dropKnown();
                }
                if (changes.weaveLevel) {
                    level = LEVELS[changes.weaveLevel.newValue] || LEVELS.more;
                    if (running) { stop(); start(); }
                }
                if (changes.weaveSites) { sites = changes.weaveSites.newValue || {}; sync(); }
                if (changes.weaveOff) { wanted = changes.weaveOff.newValue !== true; sync(); }
            });
            document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
        }).catch(() => {});
        return loaded;
    }

    // Reverting is synchronous, so page translation can start right after allow(false).
    function allow(on) {
        allowed = on;
        if (on) load().then(sync);
        else sync();
    }

    // For the popup, which may ask before allow() has loaded anything.
    const site = () => load().then(() => ({ host: location.hostname, on: siteOn() }));

    TI.weave = { allow, original, plan, site, progress, LEVELS };
})();
