# MTG Card Guesser — Project Plan

An Akinator-style site: the player thinks of a Magic card, and the site asks yes/no questions until it guesses the card. Built with plain HTML/CSS/JS on the Scryfall API and hosted on GitHub Pages.

Repo: https://github.com/DarthVaderDarkLordoftheSi/WebDevFinal

---

## 1. Core idea

Every question is a Scryfall search filter. For example, "Is it a creature?" maps to `t:creature`.

- **Yes** adds the filter: `t:creature`
- **No** adds its negation: `-t:creature`
- **Don't know** adds nothing

The set of cards that could still be the answer is one Scryfall query built from all the answers so far:

```
game:paper -is:funny t:creature -c:r mv>=3 ...
```

Scryfall does the narrowing, so the game logic only has to choose the next question.

## 2. Choosing the best question

A good question splits the remaining cards close to 50/50, so each answer cuts the pool roughly in half. There are about 30,000 cards, which is about 2^15, so perfect splits would need about 15 questions.

Each turn:

1. Pick a few candidate questions that haven't been asked yet (5–6, not the whole bank).
2. For each one, ask Scryfall how many cards match `currentQuery + candidate`, using `total_cards` from the response.
3. Compute `p = matches / currentTotal`. The best question is the one with `p` closest to 0.5, so pick the smallest `|0.5 - p|`.
4. Ask that question. If a candidate gives `p = 0` or `p = 1`, mark it dead and never check it again.

### Two phases (the key optimization)

The search endpoint returns 175 cards per page. Once the pool is **175 cards or fewer**, fetch it once and switch to **local mode**:

- **Remote mode** (pool > 175): count splits with Scryfall queries, as described above.
- **Local mode** (pool ≤ 175): every question also has a JavaScript `test(card)` function. Score every remaining question instantly in the browser, with no more API calls.

This is why each question in the bank needs both a Scryfall string and a JS test (see section 4).

## 3. When to guess

- In local mode, fetch with `order=edhrec`. The pool comes sorted by popularity, so better-known cards get guessed first, the same way Akinator does it.
- Guess when one of these happens: only one card is left, no remaining question splits the pool, or you hit a question cap (about 25).
- **Wrong guess:** add `-!"Card Name"` to the query (or filter it out locally) and keep asking.
- **Pool reaches 0** (the player answered something wrong): see section 6.

## 4. Question bank (`questions.js`)

The bank is one array of plain objects:

```js
{
  id: "creature",
  text: "Is your card a creature?",
  query: "t:creature",
  test: card => typeLine(card).includes("creature"),
  needs: []              // ids that must not be answered "No"
}
```

`needs` lets you skip questions that can't apply. For example, power questions have `needs: ["creature"]`, so they never come up once the player says the card isn't a creature. That saves wasted API calls.

Suggested categories:

| Category | Query examples | Local test uses |
|---|---|---|
| Color | `c:w` `c:u` `c:b` `c:r` `c:g` `c:c` `c:m` | `card.colors` |
| Card type | `t:creature` `t:instant` `t:sorcery` `t:artifact` `t:enchantment` `t:land` `t:planeswalker` `t:legendary` | `card.type_line` |
| Subtype | `t:human` `t:elf` `t:goblin` `t:zombie` `t:dragon` `t:wizard` `t:equipment` `t:aura` `t:vehicle` | `card.type_line` |
| Mana value | `mv=0` `mv>=2` … `mv>=7` | `card.cmc` |
| Power/toughness | `pow>=3` `tou>=5` | `card.power` / `card.toughness` (parse them; `*` never matches) |
| Keywords | `keyword:flying` `keyword:trample` `keyword:haste` `keyword:flash` `keyword:lifelink` | `card.keywords` |
| Rules text | `o:"draw a card"` `o:"destroy target"` `o:"counter target"` `o:token` `o:"+1/+1 counter"` `o:exile` `o:"search your library"` | `card.oracle_text` |
| Format legality | `legal:standard` `legal:modern` `legal:pioneer` | `card.legalities.modern === "legal"` |
| Era | `year<=2003` ("Has it been around since before 2004?") | *remote only* |

**Remote-only questions:** `year` and rarity filters match *any* printing of a card, but local mode holds only one printing. Leave `test` undefined for these questions and skip them in local mode.

**Double-faced cards:** for transform cards and MDFCs, `colors`, `oracle_text`, `power` and `image_uris` are stored on each entry of `card.card_faces`. Write small helpers (`typeLine`, `oracleText`, `colorsOf`, `imageOf`) that check the top level first and then combine the faces, and use them in every `test`.

## 5. File structure

```
index.html          markup: start, question, guess and result screens
css/style.css       layout, theme, responsive rules
js/scryfall.js      fetch wrapper: request queue, delay, caching, error handling
js/questions.js     question bank + card helper functions
js/game.js          game state + logic (no DOM code)
js/app.js           DOM: renders screens, wires up buttons, calls game.js
README.md           what it is, how the algorithm works, live link, credits
```

Load the scripts with `<script type="module">`. Modules don't load from `file://`, so test locally with VS Code Live Server (or `npx serve`). GitHub Pages serves them correctly with no changes.

Keep **game.js free of DOM code**. You can then test the logic from the console, and it makes the code easier to read (part of Robustness).

## 6. Game state

```js
state = {
  constraints: [],   // { questionId, query, test, answer: "yes"|"no"|"probably"|"probablyNot", soft: bool }
  excluded: [],      // names of wrong guesses
  asked: Set,        // question ids already asked or dead
  pool: null,        // card array once in local mode
  poolFetchedAt: 0,  // constraints.length when the pool was fetched
  total: null,       // current pool size
  history: []        // snapshots for Undo
}
```

- **Building the query:** always build it from `constraints` + `excluded`, so the query can't fall out of sync with the state.
- **Undo:** pop the last snapshot. If `constraints.length` drops below `poolFetchedAt`, set `pool = null` to go back to remote mode.
- **Probably / Probably not:** apply these like Yes/No but mark them `soft: true`. If the pool ever reaches 0, drop the most recent soft constraint and recount before giving up. This allows for answers the player wasn't sure of.
- **Stumped:** if the pool reaches 0 and no soft answers are left, show "I'm stumped" with Undo and a "What was your card?" box. Then run each constraint's `test` against the card the player names and show which answer didn't match.

## 7. Scryfall API notes

- **Endpoint:** `GET https://api.scryfall.com/cards/search?q=...&unique=cards&order=edhrec`
  - `unique=cards` returns one result per card instead of one per printing. Without it, the counts are inflated.
  - Pass `q` through `encodeURIComponent`. Queries can be up to 1000 characters.
- **Response (List object):** `total_cards` is the count used to score splits, and `data` holds up to 175 cards. Check these field names against Scryfall's List docs.
- **No results** comes back as an HTTP 404 with an error object. Treat it as `total = 0`, not as a crash. A malformed query returns a 4xx error with a `details` field; log it.
- **Rate limit:** Scryfall asks for a 50–100 ms delay between requests (about 10 per second on average), and sending too many can get you 429 errors or an IP ban. Route every call through one queue that waits about 100 ms between requests.
- **Caching:** store counts in a `Map` keyed by query string, so Undo and repeated candidates cost no requests.
- **Other endpoints:** `GET /cards/named?fuzzy=NAME` for the "What was your card?" box, and `GET /cards/autocomplete?q=` for type-ahead suggestions.
- **Images** come from `cards.scryfall.io` (`image_uris.normal`), which isn't rate-limited.
- **Base query:** `game:paper -is:funny` excludes digital-only cards and Un-cards. Tokens and other extras are left out by default.
- **Attribution** (put this in the footer): "Card data and images from Scryfall. Not affiliated with Wizards of the Coast. Portions of the materials used are property of Wizards of the Coast."

## 8. UI and screens

1. **Start:** an original character or theme (don't use Akinator's genie), "Think of a card…", and a Start button.
2. **Question:** the question text, five answer buttons (Yes / No / Don't know / Probably / Probably not), Undo, a question counter, and a "≈ N cards left" readout.
3. **Guess:** card image and name, "Is this your card?", and Yes / No buttons.
4. **Result:** "Got it in N questions!" or the stumped flow, plus Play again.
5. **Loading state:** remote turns take about 0.5–1 s of API calls, so disable the buttons and show a spinner while scoring.
6. **"How I'm thinking" panel** (collapsible, see section 11): the current Scryfall query, the cards left, and each candidate question's split percentage this turn, so the algorithm is visible in the app itself.

Accessibility and polish:

- Real `<button>`s
- Keyboard shortcuts (Y/N/D)
- `alt` text set to the card name
- An `aria-live` region that announces each new question
- A responsive layout that works down to phone width

## 9. Build order (rubric-adjusted)

1. **Deploy first.** Put a "hello world" `index.html` on GitHub Pages and confirm the live URL works. Hosting is 20 points plus a multiplier on everything else, so get it working on day one and redeploy with every milestone.
2. **Scryfall wrapper:** queue, delay, cache, and 404 → 0. Test it on the *live* site in the console with `count("t:creature")`.
3. **Question bank:** start with about 20 easy questions (colors, types, mana value).
4. **Remote-mode loop:** pick the best question, answer, recount. Test it in the console.
5. **Minimal UI:** the question screen with buttons wired to the game. **This is the first playable version; push it live.**
6. **Local mode:** fetch the pool at ≤ 175 cards, add `test` functions, score locally.
7. **Guessing:** guess logic, wrong-guess exclusion, result screen.
8. **Robustness pass:** error states, disabled buttons while loading, Undo, soft answers, the stumped flow.
9. **"How I'm thinking" panel + README.**
10. **Styling, responsiveness, accessibility.**
11. **Grow the question bank.** Play many games and add questions wherever the game gets stuck.
12. **Record a backup demo video** of the live site, in case hosting fails on presentation day.

## 10. Stretch ideas (only after 1–11 are done)

- Format mode: "only Commander-legal cards" or "only Standard" (adds `legal:X` to the base query)
- Stats in `localStorage`: games played, average number of questions
- A "Hard mode" that drops popularity ordering
- Weighted random question picking, so games don't always open with the same questions

## 11. Rubric alignment

**Hosted (20 pts + a multiplier on everything else):** this category has the highest stakes.

- Use GitHub Pages: Settings → Pages → deploy from `main`, root folder. The repo is already public.
- Deploy on day one (milestone 1), and test the live URL after every push, not just Live Server. Module paths are case-sensitive on Pages even when they work on your machine.
- Scryfall is called straight from the browser, so there's no backend to keep running and nothing to go down except Scryfall itself.
- Keep a short demo video as insurance. It caps the grade at 79%, but that's far better than the 0.7 penalty for an unusable site with no video.

**Value (30 pts): "new tools, APIs, frameworks, or features as evidenced in the app."** Make every contribution beyond the class material visible on screen:

- **External API:** Scryfall's search syntax used as a query language.
- **Algorithm:** picking the question with the best split (information-gain style), plus the remote → local phase switch.
- **Async engineering:** a rate-limited request queue, response caching, `async/await`, and ES modules.
- **The "How I'm thinking" panel:** this is what turns invisible work into evidence. A grader can open it and watch the split percentages and the query change live.
- **The contradiction explainer** in the stumped flow.
- A README "How it works" section and a short About link in the site footer that spell all of this out.

**Achievement (30 pts): complete, functional, consistent effort.**

- A finished core loop is worth more than half-built stretch features, so nothing from section 10 until milestones 1–11 are done.
- A large question bank (60+) is visible work, and it directly improves how often the game guesses right.
- Commit small and often. The commit history is evidence of consistent effort.
- If this is a group project, give each person a clear area, since the rubric grades "the areas for which you were primarily responsible." A natural split: (a) Scryfall layer + algorithm, (b) UI, styling and accessibility, (c) question bank, testing and README.

**Robustness (20 pts): runs smoothly, handles input well, polished, good comments, self-documenting code.**

- **Network:** handle 404 as 0 results, show "Scryfall is busy, retrying…" on 429 or a network error with one retry, and show a friendly error screen after that, never a frozen page.
- **Input:** disable the answer buttons during loading so double-clicks can't send two answers, make Undo safe at question 0, and validate the "What was your card?" box with fuzzy lookup that handles "not found."
- **Edge cases to test:** double-faced cards, `*` power, contradictory answers, Undo across the remote → local boundary, many wrong guesses in a row, and phone-width screens.
- **Code:** a JSDoc comment on every function in `scryfall.js` and `game.js`, a header comment on each file saying what it owns, clear names (`scoreCandidates`, `buildQuery`, `switchToLocalMode`), and no logic inside `app.js` event handlers beyond calling `game.js`.
