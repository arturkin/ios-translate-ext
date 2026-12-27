# Privacy Policy — Translate Icelandic

_Last updated: 2026-12-27_

**Translate Icelandic** is a browser extension that translates Icelandic text into
English and lets you look up individual words. This policy explains what the
extension does with your data. The short version: it sends the text you
ask it to translate or look up, and sentences from the English pages you read
while word mixing is on. It does this only to fetch a result, and it keeps
nothing on any server we control.

## What the extension processes

- **Text you choose to translate or look up.** When you translate a page or
  select a word or phrase, the relevant text is sent to a translation or
  dictionary provider to return the result.
- **Sentences from English pages.** To mix Icelandic words into the English text
  you read, the extension looks for words from its built-in list on the pages you
  open. Where the right Icelandic form depends on the sentence, that sentence is
  sent to Microsoft Azure Translator. This happens automatically while you read,
  and can include private text on pages you are signed in to. It is off by default
  on common mail and chat sites, and you can turn it off for any site, or entirely,
  in the extension's popup. Without an Azure key nothing is sent. Text you type is
  never sent. The answers are kept in memory until you close the browser. On your
  device it stores how often you have seen each word, when it is due for review
  and which you marked as learned, not where you saw them.
- **Local settings and cache.** Your feature toggles and a cache of recent
  translations are stored locally in your browser (`storage.local`) so repeated
  lookups are instant. This data stays on your device; it is never uploaded to
  us, and we operate no server that receives it.

## Where text is sent

To perform a translation or lookup, the text is sent directly from your browser
to one of these third-party services, each governed by its own privacy policy:

- **Microsoft Azure Translator** — translation, and the word forms for word mixing.
- **MyMemory (Translated Labs)** — translation, used as a keyless fallback.
- **ylhyra.is / BÍN (The Árni Magnússon Institute)** — Icelandic inflections,
  fetched only when you open a word's inflection table.

These requests are made over HTTPS. We do not add identifiers to them, and we
receive no copy of them. The word look-up panel also offers a link to the
**Glosbe** dictionary (`glosbe.com`); opening that link is an ordinary web page
visit you initiate — the extension does not send your data to Glosbe.

## What the extension does NOT do

- No analytics, telemetry, tracking, or advertising.
- No user accounts, profiles, or sign-in.
- No collection of browsing history: page addresses are never sent or stored,
  except the names of sites you switch word mixing on or off for (on your device).
- No selling, renting, or sharing of your data with anyone.

## Permissions

The extension requests broad host access only so it can offer translation and
mix in Icelandic words on any website you visit, and reach the translation and dictionary services above. It
does not use that access for any other purpose.

## Contact

Questions about this policy: **artur@travelshift.com**
