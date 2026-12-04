# MTG Card Guesser — Project Plan

An Akinator-style site: the player thinks of a Magic card, and the site asks yes/no questions until it guesses the card. Built with plain HTML/CSS/JS on the Scryfall API and hosted on GitHub Pages. Desktop only.

Repo: https://github.com/DarthVaderDarkLordoftheSi/WebDevFinal

---

## 1. Core idea

Every question is a Scryfall search filter. For example, "Is it a creature?" maps to `t:creature`.

- **Yes** adds the filter: `t:creature`
- **No** adds its negation: `-t:creature`
- **Don't know** adds nothing (see section 3.4)

The set of cards that could still be the answer is one Scryfall query built from all the answers so far:

```
game:paper -is:funny t:creature -c:r pow>=3 ...
```

Scryfall does the narrowing, so the game logic only has to choose the next question.

## 2. Game flow

**Overall shape: broad to specific.** The game starts with easy hard-coded questions (color, type, legality). As the pool shrinks, it moves to narrower questions generated from templates (section 3.5), such as a specific set, subtype or exact stats. This also fits the math: only broad questions can split 30,000 cards evenly, while a narrow question like "Was it in Modern Horizons 2?" can split a 40-card pool in half.

### Phase 1: built-in properties (no API calls)

Phase 1 covers **color, card type and format legality**. Players can answer these questions confidently, and each answer is a clean yes/no.

- **Shuffle the order of the categories** each game (color first in one game, legality first in the next), so games feel different.
- **Within each category, use a fixed order with skip rules** (section 3) to keep phase 1 to about 6–10 questions.
- **Store the answers and don't call the API yet.** These questions get asked in every game, so there's nothing to score. When phase 1 ends, make one batch query with all the stored answers, for example `c:u -c:r t:instant legal:modern`.
- If the batch query returns 0 cards (contradictory answers), go to the stumped / soft-answer flow (section 8).

### Phase 2: scored questions (remote mode, pool > 175)

Everything else (P/T, mana value, keywords, rules text, subtypes, era) is chosen by **split scoring** (section 4). The game asks whichever question splits the remaining cards closest to 50/50.

### Phase 3: local mode (pool ≤ 175)

The search endpoint returns 175 cards per page. Once the pool is that small, fetch it once and score every question in the browser with each question's `test(card)` function. No more API calls are needed.

### Guess

See section 5.

## 3. Question design

### 3.1 Binary-search (grouped) questions

Instead of asking about each value one at a time, ask about a **group** of values. Scryfall supports OR, so a grouped question is just another entry in the bank:

- Yes: `(c:u OR c:r OR c:b)`
- No: `-(c:u OR c:r OR c:b)`
- Local test: `colorsOf(card).some(c => ["U","R","B"].includes(c))`

**Color order:**

1. "Is it colorless?" A Yes skips every other color question.
2. "Is it multicolored?"
3. **Mono-colored:** binary search over the five colors. Counterspell: multicolored? No → blue, red or black? Yes → blue or red? Yes → blue? Yes. That's 4 questions in total, and never more for any single color.
4. **Multicolored:** a Yes to a group means "at least one of these," not "only these." Use groups to narrow it down, then single-color questions to confirm exactly which colors.

Wording for groups: "Is your card blue, red, or black (any of them)?"

**Type order:**

1. "Is it a permanent?" → `is:permanent`
2. If No: "Is it an instant?" (otherwise it's a sorcery)
3. If Yes: creature, then artifact, enchantment, land

Types overlap (artifact creature), so after the group questions, ask single types. Skip rules: a Yes to creature skips instant, sorcery and land.

**Legality order:**

- Ask Modern before Pioneer. A No to Modern makes a Pioneer Yes unlikely, so it's often worth skipping.
- Skip Commander. Nearly every card is legal there, so it doesn't split anything.
- Wording: "Is it legal in Modern **right now**?" `legal:modern` leaves out banned cards, so a banned card counts as not legal.
- Graders may not know legality, so add a short hint under these questions: "Not sure? Hit Don't know."

### 3.2 Numeric threshold questions (power, toughness, mana value)

These are ordered numbers, so binary search just uses thresholds:

- "Is its printed power 3 or greater?" → `pow>=3`
- Yes → `pow>=5`. No → `pow>=2`. That takes about 3 questions per stat.

**Split at the median, not the numeric middle.** Most creatures have power 1–4, so "6 or more?" is a wasted opener. The scorer handles this automatically.

**Generate these questions in code** instead of writing each one by hand:

```js
for (let n = 1; n <= 8; n++) {
  bank.push({
    id: `pow${n}`,
    text: `Is its printed power ${n} or greater?`,
    query: `pow>=${n}`,
    test: card => num(power(card)) >= n,
    needs: ["creature"],
    excludedBy: ["starPT"]
  });
}
```

The same loop pattern covers toughness and mana value.

**Bonus question:** "Is its power higher than its toughness?" → `pow>tou`. Scryfall can compare these two values directly.

**Vehicles** have P/T but aren't creatures, so their `needs` should be creature *or* vehicle.

### 3.3 `*` P/T gate question

**Rule:** a number printed on the card counts as fixed, even if it changes during a game. That means **Death's Shadow (13/13) and Moonshadow count as fixed**. Only a `*` printed in the corner (Tarmogoyf, Lhurgoyf) counts as variable, because those cards have no value outside a game. This matches Scryfall, which stores printed values.

> "Does your card have a * in its power or toughness?"

- **Yes:** skip every P/T threshold question. That small group of cards is already a strong clue.
- **No:** ask the threshold questions as normal, with no special cases.

Local test:

```js
const hasStarPT = card => /\*/.test(power(card) + toughness(card));
```

Run it through the face helpers so double-faced cards work.

**The Scryfall query is unverified.** The syntax docs don't say how `*` behaves with `pow`/`tou`. Try these in the Scryfall search bar before building on them: `pow=*`, `pow:*`, and `t:creature pow>=0` (to see whether Tarmogoyf shows up).

**Fallback:** every `*` creature has an ability that sets its power and toughness using the words "is equal to":

```
(o:"power is equal to" OR o:"toughness is equal to" OR o:"are each equal to")
```

Check that this fallback finds the same cards as the local test.

### 3.4 "Don't know"

- It adds no filter, but **mark the question as asked anyway**. Otherwise the scorer picks it again on the next turn.
- It counts toward the question limit, so someone who keeps answering "Don't know" still gets a guess.
- **Groups:** tag related questions (for example `group: "legality"`). After two "Don't know" answers in the same group, skip the rest of that group.
- Show it in the "How I'm thinking" panel: "Skipped: you weren't sure."

### 3.5 Question templates (narrow questions)

A template is one definition with a slot for a value. Swap in any set, subtype, keyword or number, and it produces a normal question that scoring, caching and the panel handle unchanged.

```js
{
  id: "set",
  text: v => `Has your card ever been printed in ${v.name}?`,
  query: v => `in:${v.code}`,
  values: pool => uniqueSets(pool),   // where the values come from
  remoteOnly: true                    // see below
}
```

When a template is expanded, each value becomes its own question with an id like `set:mh2`, `subtype:elf` or `kw:flying`. Once a value has been asked, it goes into `asked` like any other question.

**Values come from the current pool, not fixed lists.** Instead of choosing from all ~700 sets, only offer values that actually appear among the cards still in the running:

- **Local mode:** use the pool you already have.
- **Remote mode:** use the `data` page from the current query (the 175 most popular matching cards). It's a sample, but it's free.
- **Extractors:** `uniqueSets(pool)` (`card.set` / `card.set_name`), `uniqueSubtypes(pool)` (the part of the type line after "—"), and `uniqueKeywords(pool)` (`card.keywords`).
- Keep the 5–10 values whose share of the sample is closest to 50%, then score them as normal.

So "Is it an Elf?" never has to be written by hand. The template produces it whenever Elves are actually in the pool.

| Template | Question | Query | Local test? |
|---|---|---|---|
| Set | "Has it ever been printed in {set}?" | `in:CODE` | No (remote only) |
| Subtype | "Is it a {type}?" | `t:TYPE` | Yes, from the type line |
| Keyword | "Does it have {keyword}?" | `keyword:"KW"` | Yes, from `card.keywords` |
| Exact mana value | "Is its mana value exactly {n}?" | `mv=N` | Yes, from `card.cmc` |
| Exact P/T | "Is it a {p}/{t}?" | `pow=P tou=T` | Yes, from the face helpers |
| Era | "Was it printed before {year}?" | `year<YEAR` | No (remote only) |

**Sets need the API even in local mode.** With `unique=cards`, each pool card holds one printing, but `in:CODE` matches a card if *any* of its printings is in the set, so the local pool can't answer it. Mark set templates `remoteOnly`. In local mode, count the few best set values with API calls. The pool is small, so only a handful of values are worth checking. Check in the Scryfall search bar that `in:` works this way first.

**When templates start appearing:** let scoring decide. Include template questions as candidates from phase 2 onward, and they'll win naturally once the pool is small enough for a narrow question to split it well. If you'd rather keep explicit phases, add them once the pool is under ~2,000 cards.

### 3.6 Color vs. color identity (open decision)

Breeding Pool's color is colorless, but its identity is green-blue, so players often answer "green." Pick one:

- `c:g` → "Is your card green?" Put colorless and land questions early.
- `id:g` → "Does your card have green in its color identity?" Commander players read this naturally.

## 4. Choosing questions in phase 2 (split scoring)

A good question splits the remaining cards close to 50/50. About 30,000 cards ≈ 2^15, so perfect splits would need about 15 questions. Split scoring is generalized binary search. Grouped questions sit in the bank next to single ones, and the scorer often picks them because they split better.

Each turn:

1. Choose 5–6 candidate questions that haven't been asked and aren't skipped by `needs` or `excludedBy`.
2. For each candidate, get `total_cards` for `currentQuery + candidate`.
3. Compute `p = matches / currentTotal` and score it as `|0.5 - p|` (lower is better).
4. **Pick randomly from the best few** instead of always taking the single best, so games vary.
5. If a candidate gives `p = 0` or `p = 1`, mark it dead.

### Using fewer API calls

1. **Precomputed base splits.** Run each phase-2 question once against the full card pool and hard-code its split in `questions.js` (for example `baseSplit: 0.52`). Use those numbers to choose the first candidates instead of making API calls.
2. **Cross-game cache in `localStorage`.** Key it by query string with a 24-hour expiry (Scryfall asks that data be cached for at least 24 hours). The opening queries repeat every game, so after the first game they cost nothing.
3. **In-memory `Map` cache** for the current game, so Undo and repeated candidates cost nothing.

Expected cost: about 10–20 real API calls per game.

## 5. When to guess

- In local mode, fetch with `order=edhrec`, so the pool comes sorted by popularity and better-known cards get guessed first.
- Guess when one card is left, when no remaining question splits the pool, or when the question cap is reached (about 25).
- **Wrong guess:** add `-!"Card Name"` to the query (or filter it out locally) and keep asking.

## 6. Question bank (`questions.js`)

```js
{
  id: "creature",
  text: "Is your card a creature?",
  query: "t:creature",
  test: card => typeLine(card).includes("creature"),
  phase: 1,              // 1 = built-in property, 2 = scored
  category: "type",      // used for shuffling and phase-1 ordering
  group: "type",         // used for "Don't know" skipping
  needs: [],             // ids that must not be answered "No"
  excludedBy: [],        // ids whose "Yes" makes this question pointless
  baseSplit: 0.52        // precomputed fraction of all cards matching
}
```

| Category | Query examples | Local test uses |
|---|---|---|
| Color (phase 1) | `c:c` `c:m` `(c:u OR c:r OR c:b)` `c:w` | `card.colors` |
| Type (phase 1) | `is:permanent` `t:creature` `t:instant` `t:artifact` `t:enchantment` `t:land` `t:planeswalker` | `card.type_line` |
| Legality (phase 1) | `legal:modern` `legal:pioneer` `legal:standard` | `card.legalities.modern === "legal"` |
| `*` P/T gate | see 3.3 | `hasStarPT(card)` |
| Power/toughness | `pow>=N` `tou>=N` `pow>tou` (generated) | `card.power` / `card.toughness` |
| Mana value | `mv>=N` `mv=0` (generated) | `card.cmc` |
| Supertype/subtype | `t:legendary` `t:human` `t:elf` `t:goblin` `t:dragon` `t:equipment` `t:aura` `t:vehicle` | `card.type_line` |
| Keywords | `keyword:flying` `keyword:trample` `keyword:haste` `keyword:flash` | `card.keywords` |
| Rules text | `o:"draw a card"` `o:"destroy target"` `o:"counter target"` `o:token` `o:exile` | `card.oracle_text` |
| Era | `year<=2003` | *remote only* |

**Remote-only questions:** `year` and rarity filters match *any* printing of a card, but local mode holds only one printing. Leave `test` undefined for these questions and skip them in local mode.

**Double-faced cards:** `colors`, `oracle_text`, `power` and `image_uris` are stored on `card.card_faces`. Write helpers (`typeLine`, `oracleText`, `colorsOf`, `power`, `toughness`, `imageOf`) that check the top level first and then the faces, and use them in every `test`.

## 7. File structure

```
index.html          markup: start, question, guess and result screens + sidebar
css/style.css       layout and theme (desktop)
js/scryfall.js      fetch wrapper: request queue, delay, Map + localStorage cache, errors
js/questions.js     question bank, generated threshold questions, card helpers
js/game.js          game state + logic: phases, scoring, guessing (no DOM code)
js/app.js           DOM: renders screens, sidebar and panel, wires buttons
README.md           what it is, how it works, tricky cards, live link, credits
```

Load the scripts with `<script type="module">`. Modules don't load from `file://`, so test locally with VS Code Live Server (or `npx serve`). GitHub Pages serves them correctly with no changes.

## 8. Game state

```js
state = {
  phase: 1,
  phase1Queue: [],   // shuffled category order with questions inside each category
  constraints: [],   // { questionId, query, test, answer: "yes"|"no"|"probably"|"probablyNot", soft: bool }
  excluded: [],      // names of wrong guesses
  asked: Set,        // question ids asked, dead, or skipped
  dontKnowByGroup: {},
  pool: null,        // card array once in local mode
  poolFetchedAt: 0,  // constraints.length when the pool was fetched
  total: null,       // current pool size (null during phase 1)
  topCards: [],      // first 10 of the current results, for the sidebar
  history: []        // snapshots for Undo
}
```

- **Building the query:** always build it from `constraints` + `excluded`, so the query can't fall out of sync with the state.
- **Undo:** pop the last snapshot. If `constraints.length` drops below `poolFetchedAt`, set `pool = null` to go back to remote mode.
- **Probably / Probably not:** apply these like Yes/No but mark them `soft: true`. If the pool reaches 0, drop the most recent soft constraint and recount.
- **Stumped:** if the pool reaches 0 and no soft answers are left, show "I'm stumped" with Undo and a "What was your card?" box. Run each constraint's `test` against the named card and show which answer didn't match.

## 9. Scryfall API notes

- **Endpoint:** `GET https://api.scryfall.com/cards/search?q=...&unique=cards&order=edhrec`
  - `unique=cards` returns one result per card instead of one per printing, so counts aren't inflated.
  - Pass `q` through `encodeURIComponent`. Queries can be up to 1000 characters.
- **Response (List object):** `total_cards` is the count used for scoring, and `data` holds up to 175 cards, sorted by popularity with `order=edhrec`. Check these field names against the List docs.
- **No results** comes back as an HTTP 404 with an error object. Treat it as `total = 0`. A malformed query returns a 4xx error with a `details` field; log it.
- **Rate limit:** Scryfall asks for a 50–100 ms delay between requests (about 10 per second). Route every call through one queue that waits about 100 ms between requests.
- **Other endpoints:** `/cards/named?fuzzy=NAME` for the "What was your card?" box, and `/cards/autocomplete?q=` for type-ahead suggestions.
- **Syntax:** `OR` with parentheses for grouped questions, `~` stands in for the card's own name in `o:` searches, and `pow`/`tou`/`pt` support `> < = >= <= !=` and comparisons with each other.
- **Images** come from `cards.scryfall.io` (`image_uris.normal`), which isn't rate-limited.
- **Base query:** `game:paper -is:funny`.
- **Attribution** (put this in the footer): "Card data and images from Scryfall. Not affiliated with Wizards of the Coast. Portions of the materials used are property of Wizards of the Coast."

## 10. UI

**Desktop only.** The project has a single main user, and graders will use a laptop. Still check the layout at about 1280px wide and when zoomed in (projector demo, half-screen window). Use flexbox or grid with a sensible `min-width` so the sidebar never overlaps the question area.

Screens:

1. **Start:** an original character or theme (not Akinator's genie), "Think of a card…", and a Start button.
2. **Question:** question text, Yes / No / Don't know / Probably / Probably not, Undo, a question counter, and "≈ N cards left" (shown after phase 1).
3. **Guess:** card image and name, "Is this your card?", Yes / No.
4. **Result:** "Got it in N questions!" or the stumped flow, plus Play again.
5. **Loading:** disable the buttons and show a spinner while API calls run.

**Top-10 sidebar:** the 10 most popular cards that match the answers so far. It costs no extra API calls, because it's `data.slice(0, 10)` from the current-query response, or the first 10 cards of the local pool. During phase 1 there are no calls, so show "Still narrowing down…" until the batch query runs. Use names with a card image on hover. It shows the algorithm working as the list narrows toward the player's card, which counts toward Value.

**"How I'm thinking" panel** (collapsible): the current Scryfall query, the cards left, each candidate question's split percentage this turn, the chosen question and why, and "Skipped: you weren't sure" notes.

**Debug mode (`?debug=1`):** phase-1 checkboxes (colors, types, formats) for jumping straight to a narrowed pool when testing phase 2, local mode and guessing. Show them only when the URL flag is present. The real game stays strictly yes/no.

Accessibility and polish:

- Real `<button>`s
- Keyboard shortcuts (Y/N/D)
- `alt` text set to the card name
- An `aria-live` region that announces each new question

## 11. Build order

1. **Deploy first.** Put a placeholder `index.html` on GitHub Pages (Settings → Pages → `main`, root) and confirm the live URL works. Redeploy with every milestone.
2. **Scryfall wrapper:** queue, delay, caches, and 404 → 0. Test it on the live site with `count("t:creature")`.
3. **Check syntax in the Scryfall search bar:** how `*` P/T behaves (3.3), whether `~` works in `o:` searches, and that the OR groups return what you expect.
4. **Phase-1 bank:** color, type and legality questions with fixed order and skip rules. Pick color vs. identity (3.6).
5. **Phase-1 flow + batch query**, tested in the console.
6. **Minimal UI** wired to the game. **This is the first playable version; push it live.**
7. **Phase-2 bank:** generated P/T and mana value thresholds, the `*` gate, and hard-coded rules-text questions, with precomputed `baseSplit` values.
8. **Split scoring + remote mode.**
9. **Local mode** at ≤ 175 cards.
10. **Question templates** (3.5): subtype, keyword and exact-stat templates first (local tests), then set and era templates (remote only).
11. **Guessing:** guess logic, wrong-guess exclusion, result screen.
12. **Top-10 sidebar.**
13. **Robustness pass:** errors, disabled buttons while loading, Undo, soft answers, "Don't know" groups, the stumped flow.
14. **"How I'm thinking" panel + debug mode + README.**
15. **Styling and accessibility.**
16. **Grow the question bank** (60+). Play a lot and add questions wherever the game gets stuck.
17. **Record a backup demo video** of the live site.

## 12. Stretch ideas (only after the build order is done)

- Format mode: limit the whole game to Commander-legal or Standard cards
- Stats in `localStorage`: games played, average number of questions
- A "Hard mode" without popularity ordering

## 13. Rubric alignment

**Hosted (20 pts + a multiplier on everything else):**

- Deploy on day one and test the live URL after every push. Module paths are case-sensitive on Pages even when they work on your machine.
- There's no backend. Scryfall is called straight from the browser.
- Keep a demo video as insurance. It caps the grade at 79%, while an unusable site with no video caps it at 50%.

**Value (30 pts), "new tools, APIs, frameworks, or features as evidenced in the app":**

- **External API:** Scryfall's search syntax used as a query language, including OR groups and P/T comparisons.
- **Algorithms:** binary-search grouped questions, generated threshold questions, split scoring (information-gain style), and the phase 1 → remote → local pipeline.
- **Data-driven questions:** templates whose values come from the current pool, so set, subtype and keyword questions are generated rather than hard-coded. Show this in the panel, e.g. "Generated from pool: Is it a Merfolk? (48% split)".
- **Async engineering:** a rate-limited queue, two-level caching (Map + localStorage), `async/await`, and ES modules.
- **Visible evidence:** the top-10 sidebar and the "How I'm thinking" panel let graders watch the algorithm work.
- **Tools:** the contradiction explainer and debug mode.
- Spell all of this out in a README "How it works" section and an About link in the footer.

**Achievement (30 pts):**

- A finished core loop comes before any stretch ideas.
- Aim for a 60+ question bank. It's visible work, and it improves accuracy.
- Commit small and often.
- If this is a group project, give each person a clear area: (a) Scryfall layer + algorithm, (b) UI and styling, (c) question bank, testing and README.

**Robustness (20 pts):**

- **Network:** treat a 404 as 0 cards, retry once with "Scryfall is busy…" on a 429 or network error, then show a friendly error screen.
- **Input:** disable answer buttons while loading, make Undo safe at question 0, and handle "not found" in the "What was your card?" box.
- **Edge cases:** double-faced cards, `*` P/T, multicolor cards in grouped color questions, contradictory phase-1 answers, Undo across phase boundaries, many wrong guesses in a row.
- **README "Tricky cards" section:** the `*` rule (Tarmogoyf vs. Death's Shadow), color vs. identity, banned cards and legality, and double-faced cards.
- **Code:** a JSDoc comment on every function in `scryfall.js` and `game.js`, a header comment on each file, clear names (`scoreCandidates`, `buildQuery`, `runPhase1Batch`, `switchToLocalMode`), and no logic in `app.js` event handlers beyond calling `game.js`.

## 14. Open decisions

- **Color vs. color identity** for color questions (3.6).
- **Scryfall query for `*` P/T** (3.3): which syntax works, or use the fallback.
- **Set templates:** check that `in:CODE` matches cards with any printing in that set (3.5).
- **When templates start appearing:** scoring decides from phase 2 on, or an explicit threshold such as a pool under ~2,000 cards.
- **Top-10 during phase 1:** keep the placeholder (no calls), or make one call per answer to keep it updated.
