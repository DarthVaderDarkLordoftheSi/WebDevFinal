# Spellseer — the Magic card guesser

Think of any Magic: The Gathering card, and Spellseer asks yes/no questions until it guesses it, Akinator-style. Plain HTML/CSS/JavaScript on the [Scryfall API](https://scryfall.com/docs/api). There's no backend: the browser calls Scryfall directly.

**Status: v0.1 prototype.** The full game loop works, along with a checkbox test panel and card images. See [PLAN.md](PLAN.md) for the design and what's next.

## Running it

ES modules don't load from `file://`, so serve the folder:

- VS Code: open the folder and use **Live Server**, or
- `npx serve` / `python3 -m http.server` in this folder, then open the printed address.

It also runs on GitHub Pages as is (Settings → Pages → deploy from `main`, root folder).

Offline logic tests (no network needed; they use a fake Scryfall):

```
node tests/play-test.mjs
```

## How it works

1. **Phase 1: card type, then color.** Answers are stored with no API calls. Colors use binary-search group questions ("Is it white or blue, either one counts?"). A "No" rules out a whole group, and when only one color can be left it's inferred without asking.
   - **Lands** are all colorless with mana value 0, so once the card is known to be a land, the color questions are replaced by the same search over **the mana it makes** (Scryfall's `produces:` and `produced_mana`): "any color?", "colored mana at all?", then "white or blue mana?" and so on. Land-specific questions (basic, enters tapped, "unless you control…", life payment, manland) join the scored phase.
2. **First-print year.** A binary search using Scryfall counts. `year<Y` matches a card if any printing is older than Y, which is the same as "first printed before Y", so reprints don't break the search.
3. **Scored questions.** Every candidate question gets a "Yes share", and the game asks one of the questions closest to 50/50. Keyword and subtype questions are **generated from the cards still in the running**, not written by hand.
   - **Remote mode** (more than 175 matches): each answer becomes part of the Scryfall query. Splits are estimated from the 175 most popular matches, which come back free with every search.
   - **Local mode** (175 or fewer): the whole pool is downloaded once. Answers now shift each card's probability instead of removing cards (a simple Bayesian update), so one wrong answer doesn't lose the card.
4. **Guess** only once a card reaches 60% likelihood: "I think it's X. I'm 78% confident." Until then it keeps asking, including first-print year questions in local mode (Scryfall says which remaining cards match each cut year). It guesses below 60% only if no question is left that could help, or after 40 questions. Each card starts with a popularity prior from its EDHREC rank, and the current confidence is shown under each question.

The **How I'm thinking** panel shows the live Scryfall query, the questions considered and their splits, API call counts, and notes on every decision. The **Top guesses** sidebar shows the most likely cards with images.

## Files

| File | Job |
|---|---|
| `index.html`, `css/style.css` | Page and desktop layout |
| `js/scryfall.js` | All API calls: 100 ms request queue, memory + 24 h localStorage cache, 404 → 0 cards, one retry |
| `js/cards.js` | Helpers for card fields, including double-faced cards |
| `js/questions.js` | Question bank, generated threshold questions, keyword/subtype templates |
| `js/game.js` | Game state and decisions (no DOM code) |
| `js/app.js` | Draws the screens and wires up buttons and keys |
| `tests/` | Mini Scryfall stand-in, test cards, and a script that plays a game for every test card |

## Controls

Y = yes, N = no, D = don't know, P = probably, O = probably not, U = undo.

## Known limits (v0.1)

- **Not yet checked against the live API** (the build environment couldn't reach Scryfall; logic was tested with the offline stand-in). The first thing to do on the live site is confirm these searches: `-(c:w OR c:u)`, `-(year<2012)`, `o:"add {"`, `produces:g` (land mana), and the `*` power/toughness query (PLAN.md 3.3).
- Set/debut-set templates, the "What was your card?" contradiction explainer, and keyboard focus polish are still to come.

## Credits

Card data and images from [Scryfall](https://scryfall.com). Not affiliated with Wizards of the Coast. Portions of the materials used are property of Wizards of the Coast.
