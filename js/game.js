/**
 * game.js — game state and decision logic. No DOM code lives here, so the
 * whole game can be played from the console or a test script.
 *
 * Flow (broad to specific, see PLAN.md):
 *   1. Phase 1 — card type first, then color (or, for a land, the colors
 *      of mana it makes). Answers are only stored; no API calls yet.
 *      Colors use binary-search group questions.
 *   2. Year — binary search on first-print year, using Scryfall counts.
 *   3. Scored — the question that best splits the remaining cards.
 *      While more than 175 cards remain ("remote mode") every answer becomes
 *      part of the Scryfall query. Once the whole pool fits in one page,
 *      it is downloaded and answers become probabilities ("local mode").
 *   4. Guess — when one card is clearly most likely.
 */
import {
  BASE_QUERY, COLOR_NAMES, questionFromId, scoredCandidates, PT_THRESHOLD_PREFIXES
} from './questions.js';
import { popularityRank } from './cards.js';

export const ANSWERS = ['yes', 'no', 'dontKnow', 'probably', 'probablyNot'];

/** [chance of this answer if the card matches, chance if it doesn't] — used in local mode. */
const LIKELIHOOD = {
  yes: [0.95, 0.05],
  no: [0.05, 0.95],
  probably: [0.75, 0.25],
  probablyNot: [0.25, 0.75]
};

const DEFAULTS = {
  localLimit: 175,       // one Scryfall page; at or below this the pool is downloaded
  maxQuestions: 40,      // safety cap: after this the game must guess
  maxWrongGuesses: 5,
  guessConfidence: 0.6,  // keep asking until one card reaches this probability
  maxYearQuestions: 4,
  wordQuestions: true,   // generate rules-text word questions in local mode
  firstYear: 1993
};

const isYes = a => a === 'yes' || a === 'probably';
const isSoft = a => a === 'probably' || a === 'probablyNot';
const sum = arr => arr.reduce((t, x) => t + x, 0);

/** Starting likelihood of a card before any answers: popular cards are more likely. */
export const prior = card => 1 / Math.sqrt(popularityRank(card));

/** Progress of one color search (card colors, or a land's mana colors). */
function newColorSearch() {
  return {
    colorless: null, multi: null,
    known: { W: null, U: null, B: null, R: null, G: null },
    pending: null           // queue of color groups still to test
  };
}

/** A fresh, plain-data game state (plain data so Undo can copy it). */
function newState(rng, opts) {
  return {
    phase: 'phase1',        // phase1 | year | scored | guess | won | stumped
    mode: 'none',           // none (no API calls yet) | remote | local
    // Type comes first so the game knows whether the card is a land before
    // asking about color: every land is colorless, so lands are asked about
    // the mana they make instead.
    phase1Order: ['type', 'color'],
    color: newColorSearch(),
    landMana: { ...newColorSearch(), anyColor: null, multi: 'skip' },
    type: { answers: {} },
    year: { lo: opts.firstYear, hi: new Date().getFullYear() + 1, asked: 0, done: false },
    yearMatches: {},        // local mode: year question id → names of pool cards it matches
    constraints: [],        // { id, query, positive, soft, ignored }
    excludedNames: [],      // wrong guesses made in remote mode
    asked: [],              // question ids already used
    dontKnowByCategory: {},
    starPT: null,
    questionCount: 0,
    current: null,          // id of the question on screen
    total: null,            // cards matching the current query
    sample: [],             // remote mode: first page of matches (most popular)
    pool: null,             // local mode: every remaining card
    weights: null,          // local mode: likelihood of each pool card
    guess: null,
    wrongGuesses: [],
    candidates: [],         // last scoring results, for the "How I'm thinking" panel
    notes: [],
    log: []                 // { text, answer } for every question answered
  };
}

/** Builds the Scryfall query from every answer so far. */
export function buildQuery(state) {
  const parts = [BASE_QUERY];
  for (const c of state.constraints) {
    if (!c.ignored) parts.push(c.positive ? `(${c.query})` : `-(${c.query})`);
  }
  for (const name of state.excludedNames) parts.push(`-!"${name.replace(/"/g, '')}"`);
  return parts.join(' ');
}

/* ---------------- Phase 1: colors (binary-search groups) ----------------
 * Ask "colorless?" then "multicolored?". Then test groups of colors:
 * [WU] and [BRG]. A "Yes" to a group means at least one color in it, so
 * the group is split in half and tested again; a "No" rules the whole
 * group out. If the first half of a split is "No", the second half must
 * contain a color, so a single remaining color can be inferred without
 * asking. For a mono-colored card, the first confirmed color ends it.
 *
 * Lands reuse the same search with the prefix "pm" (produced mana):
 * "any color?" first, then "colored mana at all?" in place of
 * "colorless?", and no multicolored question (many lands make two colors). */

function setColor(c, letter, value) {
  c.known[letter] = value;
  if (value === true && c.multi === false) {
    for (const l of Object.keys(c.known)) if (c.known[l] === null) c.known[l] = false;
  }
}

/** Tells the sibling of a split group whether it must contain a color. */
function settleGroup(c, item, foundColor) {
  if (!item.pairId) return;
  const sibling = c.pending.find(p => p.pairOf === item.pairId);
  if (sibling) sibling.must = !foundColor;
}

/**
 * Next color question id, or null when colors are settled.
 * @param {object} c the color search (state.color or state.landMana)
 * @param {'col'|'pm'} prefix card colors, or a land's mana colors
 */
function nextColorQuestion(c, prefix) {
  if (prefix === 'pm') {
    if (c.anyColor === null) return 'pm:any';
    if (c.anyColor === true) return null;
  }
  if (c.colorless === null) return prefix === 'pm' ? 'pm:colored' : 'col:none';
  if (c.colorless === true) return null;
  if (c.multi === null) return 'col:multi';
  if (!c.pending) c.pending = [{ group: 'WU', pairId: 'root' }, { group: 'BRG', pairOf: 'root', must: false }];

  while (c.pending.length) {
    const item = c.pending[0];
    const letters = [...item.group];
    const open = letters.filter(l => c.known[l] === null);
    const found = letters.some(l => c.known[l] === true);
    if (open.length === 0) { c.pending.shift(); settleGroup(c, item, found); continue; }
    if (item.must && !found && open.length === 1) {
      setColor(c, open[0], true);            // inferred: no question needed
      c.pending.shift(); settleGroup(c, item, true); continue;
    }
    if (item.must && !found) {
      // The group is known to contain a color, so asking about the whole
      // group would waste a question: split it straight away.
      c.pending.shift();
      settleGroup(c, item, true);
      c.pending.unshift(...splitGroup(open));
      continue;
    }
    return `${prefix}:${open.join('')}`;
  }
  return null;
}

function applyColorAnswer(c, id, answer) {
  const dontKnow = answer === 'dontKnow';
  if (id === 'col:none') { c.colorless = dontKnow ? 'skip' : isYes(answer); return; }
  if (id === 'col:multi') { c.multi = dontKnow ? 'skip' : isYes(answer); return; }
  if (id === 'pm:any') { c.anyColor = dontKnow ? 'skip' : isYes(answer); return; }
  // "Does it make colored mana?" — a No means colorless-only (or no mana).
  if (id === 'pm:colored') { c.colorless = dontKnow ? 'skip' : !isYes(answer); return; }

  const letters = [...id.slice(id.indexOf(':') + 1)];
  const item = c.pending.shift();
  if (dontKnow) { settleGroup(c, item, true); return; }  // unknown: don't force the sibling
  if (!isYes(answer)) {
    letters.forEach(l => setColor(c, l, false));
    settleGroup(c, item, false);
    return;
  }
  settleGroup(c, item, true);
  if (letters.length === 1) { setColor(c, letters[0], true); return; }
  c.pending.unshift(...splitGroup(letters));
}

/** Splits a group known to hold a color into two halves; the second must hold one if the first doesn't. */
function splitGroup(letters) {
  const half = Math.ceil(letters.length / 2);
  const pairId = `pair:${letters.join('')}:${Math.random()}`;
  return [
    { group: letters.slice(0, half).join(''), pairId },
    { group: letters.slice(half).join(''), pairOf: pairId, must: false }
  ];
}

/* ---------------- Phase 1: card type ----------------
 * Permanent? → if not: instant (otherwise sorcery).
 * If permanent: creature? → if not: land, artifact, enchantment,
 * planeswalker, stopping at the first "Yes". */

function nextTypeQuestion(t) {
  const a = t.answers;
  if (!('type:permanent' in a)) return 'type:permanent';
  if (a['type:permanent'] === false) return 'type:instant' in a ? null : 'type:instant';
  if (!('type:creature' in a)) return 'type:creature';
  if (a['type:creature'] === true || a['type:permanent'] === 'skip') return null;
  for (const id of ['type:land', 'type:artifact', 'type:enchantment', 'type:planeswalker']) {
    if (!(id in a)) return id;
    if (a[id] === true) return null;
  }
  return null;
}

function applyTypeAnswer(t, id, answer) {
  t.answers[id] = answer === 'dontKnow' ? 'skip' : isYes(answer);
}

/* ---------------- The game ---------------- */

export class Game {
  /**
   * @param {{search: Function, count: Function}} api the Scryfall module (or a fake in tests)
   * @param {object} [options] overrides for DEFAULTS, plus `rng` for tests
   */
  constructor(api, options = {}) {
    this.api = api;
    this.opts = { ...DEFAULTS, ...options };
    this.rng = options.rng ?? Math.random;
    this.history = [];
    this.state = newState(this.rng, this.opts);
  }

  /** Starts a normal game at phase 1. */
  async start() {
    this.state = newState(this.rng, this.opts);
    this.history = [];
    await this.advance();
  }

  /**
   * Starts from test-panel checkboxes instead of phase 1.
   * @param {{colors: string[], colorless: boolean, exactColors: boolean, types: string[]}} sel
   */
  async startFrom(sel) {
    this.state = newState(this.rng, this.opts);
    this.history = [];
    const s = this.state;
    const add = (id, positive) => {
      s.constraints.push({ id, query: questionFromId(id).query, positive, soft: false, ignored: false });
      s.asked.push(id);
    };
    // For a land the color boxes mean the mana it makes, since lands are colorless.
    const prefix = sel.types.includes('land') ? 'pm' : 'col';
    if (sel.colorless) add(prefix === 'pm' ? 'pm:colored' : 'col:none', prefix !== 'pm');
    else {
      sel.colors.forEach(l => add(`${prefix}:${l}`, true));
      if (sel.exactColors) {
        Object.keys(COLOR_NAMES).filter(l => !sel.colors.includes(l)).forEach(l => add(`${prefix}:${l}`, false));
      }
    }
    sel.types.forEach(t => add(t === 'legendary' ? 'legendary' : `type:${t}`, true));
    s.phase = 'year';
    s.notes.push('Started from the test panel, so phase 1 was skipped.');
    if (await this.refresh()) await this.advance();
  }

  /** Saves a copy of the state so the next action can be undone. */
  pushHistory() { this.history.push(structuredClone(this.state)); }

  /** Goes back one step. */
  undo() {
    if (this.history.length) this.state = this.history.pop();
  }

  /**
   * Records an answer to the current question and moves on.
   * @param {'yes'|'no'|'dontKnow'|'probably'|'probablyNot'} answer
   */
  async answer(answer) {
    const s = this.state;
    if (!s.current || !ANSWERS.includes(answer)) return;
    this.pushHistory();
    const id = s.current;
    const q = questionFromId(id);
    const dontKnow = answer === 'dontKnow';
    s.current = null;
    s.questionCount++;
    s.asked.push(id);
    s.log.push({ text: q.text, answer });
    if (dontKnow) s.dontKnowByCategory[q.category] = (s.dontKnowByCategory[q.category] ?? 0) + 1;
    if (id === 'starpt' && !dontKnow) s.starPT = isYes(answer);

    if (s.phase === 'phase1') {
      if (q.category === 'color') applyColorAnswer(s.color, id, answer);
      else if (q.category === 'mana') applyColorAnswer(s.landMana, id, answer);
      else applyTypeAnswer(s.type, id, answer);
      if (!dontKnow) this.addConstraint(id, q, answer);
    } else if (s.mode === 'remote') {
      if (q.category === 'year') this.applyYearAnswer(id, answer);
      if (!dontKnow) {
        this.addConstraint(id, q, answer);
        if (!(await this.refresh())) return;
      }
    } else {
      if (q.category === 'year') this.applyYearAnswer(id, answer);
      if (!dontKnow) this.updateWeights(id, q, answer);
    }
    await this.advance();
  }

  /**
   * Local mode: shift each card's likelihood instead of removing cards.
   * Year questions have no card test (a card holds one printing), so they
   * use the names Scryfall returned for that year (see prepareLocalYears).
   */
  updateWeights(id, q, answer) {
    const s = this.state;
    const test = q.test ?? (card => (s.yearMatches[id] ?? []).includes(card.name));
    const [ifMatch, ifNot] = LIKELIHOOD[answer];
    s.weights = s.weights.map((w, i) => w * (test(s.pool[i]) ? ifMatch : ifNot));
    const total = sum(s.weights);
    if (total > 0) s.weights = s.weights.map(w => w / total);
  }

  addConstraint(id, q, answer) {
    this.state.constraints.push({
      id, query: q.query, positive: isYes(answer), soft: isSoft(answer), ignored: false
    });
  }

  applyYearAnswer(id, answer) {
    const y = this.state.year;
    y.asked++;
    if (answer === 'dontKnow') { y.done = true; return; }
    const year = Number(id.slice(5));
    if (isYes(answer)) y.hi = year; else y.lo = year;
  }

  /**
   * Re-runs the Scryfall search for the current answers. If nothing matches,
   * the newest "probably" answer is set aside and the search is retried.
   * @returns {Promise<boolean>} false if the game is stumped
   */
  async refresh() {
    const s = this.state;
    for (;;) {
      const result = await this.api.search(buildQuery(s));
      if (result.total > 0) {
        s.total = result.total;
        if (result.total <= this.opts.localLimit) this.enterLocalMode(result.cards);
        else { s.mode = 'remote'; s.sample = result.cards; }
        return true;
      }
      const soft = [...s.constraints].reverse().find(c => c.soft && !c.ignored);
      if (!soft) {
        s.phase = 'stumped'; s.total = 0; s.current = null;
        s.notes.push('No card matches every answer.');
        return false;
      }
      soft.ignored = true;
      s.notes.push(`Nothing matched, so I set aside your "probably" answer to: ${questionFromId(soft.id).text}`);
    }
  }

  /** The whole pool fits in one page: keep it and switch to probabilities. */
  enterLocalMode(cards) {
    const s = this.state;
    if (s.mode === 'local') return;
    s.mode = 'local';
    s.pool = cards;
    const weights = cards.map(prior);
    const total = sum(weights);
    s.weights = weights.map(w => w / total);
    s.sample = [];
    s.notes.push(`${cards.length} cards left, so I downloaded them all. No more API calls needed.`);
  }

  /** Decides what happens next: another question or a guess. */
  async advance() {
    const s = this.state;
    if (s.phase === 'phase1') {
      for (const category of s.phase1Order) {
        const isLand = s.type.answers['type:land'] === true;
        const id = category === 'type' ? nextTypeQuestion(s.type)
          : isLand ? nextColorQuestion(s.landMana, 'pm')
          : nextColorQuestion(s.color, 'col');
        if (id) return this.ask(id, 'Phase 1: built-in properties, stored without any API calls.');
      }
      s.phase = 'year';
      if (!(await this.refresh())) return;
    }
    if (s.phase === 'stumped' || s.phase === 'won') return;
    if (s.questionCount >= this.opts.maxQuestions) return this.makeGuess('Question limit reached.');

    if (s.phase === 'year') {
      const id = s.mode === 'remote' ? await this.pickYearQuestion() : null;
      if (id) return this.ask(id, 'Binary search on first-print year (counts from Scryfall).');
    }
    s.phase = 'scored';

    // Keep asking until one card reaches the confidence threshold (60%).
    const goal = Math.round(this.opts.guessConfidence * 100);
    if (s.mode === 'local' && this.topConfidence() >= this.opts.guessConfidence) {
      return this.makeGuess(`One card reached ${goal}% likely, so I'm guessing.`);
    }
    const local = s.mode === 'local';
    const cards = local ? s.pool : s.sample;
    const weights = local ? s.weights : s.sample.map(prior);
    const extra = local ? await this.prepareLocalYears() : [];
    const pick = this.pickScored(cards, weights, extra);
    if (!pick) {
      return this.makeGuess(local
        ? `No question left can raise my confidence to ${goal}%, so I'm guessing early.`
        : 'No remaining question splits the cards.');
    }
    const source = s.mode === 'local'
      ? 'Best split of the remaining cards, weighted by likelihood.'
      : `Best split, estimated from the ${cards.length} most popular matches.`;
    this.ask(pick.id, source);
  }

  ask(id, note) {
    this.state.current = id;
    this.state.notes.push(note);
  }

  /** Cut years to try: 30%, 50% and 70% of the way through the current range. */
  yearCuts() {
    const s = this.state;
    const y = s.year;
    if (y.done || y.asked >= this.opts.maxYearQuestions || y.hi - y.lo <= 2) return [];
    const span = y.hi - y.lo;
    return [...new Set([0.3, 0.5, 0.7].map(f => y.lo + Math.round(span * f)))]
      .filter(yr => yr > y.lo && yr < y.hi && !s.asked.includes(`year:${yr}`));
  }

  /**
   * Local mode: year questions can still help, but a local card holds only
   * one printing. So for each cut year, ask Scryfall which pool cards were
   * first printed before it (one search each, cached), and give the question
   * a test based on those names. Returns question objects for pickScored.
   */
  async prepareLocalYears() {
    const s = this.state;
    const base = buildQuery(s);
    const questions = [];
    for (const yr of this.yearCuts()) {
      const id = `year:${yr}`;
      if (!s.yearMatches[id]) {
        const result = await this.api.search(`${base} (year<${yr})`);
        s.yearMatches[id] = result.cards.map(c => c.name);
      }
      const names = s.yearMatches[id];
      questions.push({ ...questionFromId(id), test: card => names.includes(card.name) });
    }
    return questions;
  }

  /** Tries a few first-print years and keeps the one closest to a 50/50 split. */
  async pickYearQuestion() {
    const s = this.state;
    const y = s.year;
    const years = this.yearCuts();
    const base = buildQuery(s);
    const scored = [];
    for (const yr of years) {
      const matches = await this.api.count(`${base} (year<${yr})`);
      const split = matches / s.total;
      scored.push({ id: `year:${yr}`, text: questionFromId(`year:${yr}`).text, split, score: Math.abs(0.5 - split) });
    }
    scored.sort((a, b) => a.score - b.score);
    s.candidates = scored;
    if (!scored.length || scored[0].score > 0.4) { y.done = true; return null; }
    return scored[0].id;
  }

  /**
   * Scores every candidate question by how evenly it splits the cards'
   * total weight, then picks randomly among the best few so games vary.
   * @param {object[]} extra additional questions (local-mode year questions)
   */
  pickScored(cards, weights, extra = []) {
    const s = this.state;
    const total = sum(weights);
    if (!cards.length || !total) return null;
    const blocked = q =>
      s.asked.includes(q.id) ||
      (s.dontKnowByCategory[q.category] ?? 0) >= 2 ||
      (s.starPT === true && PT_THRESHOLD_PREFIXES.some(p => q.id.startsWith(p)));

    const scored = [];
    // A question is useless if almost everything (or almost nothing) says Yes.
    // Local splits are exact, so even a 0.5% slice is worth asking about when
    // nothing better is left; remote splits are estimates from a sample.
    const floor = s.mode === 'local' ? 0.005 : 0.02;
    const local = s.mode === 'local';
    for (const q of [...extra, ...scoredCandidates(cards, { words: local && this.opts.wordQuestions })]) {
      if (blocked(q)) continue;
      let yesWeight = 0;
      cards.forEach((card, i) => { if (q.test(card)) yesWeight += weights[i]; });
      const split = yesWeight / total;
      if (split < floor || split > 1 - floor) continue;
      // Rules-text word questions are a last resort: they only win when they
      // split clearly better than every regular question.
      const penalty = q.category === 'word' ? 0.15 : 0;
      scored.push({ id: q.id, text: q.text, split, score: Math.abs(0.5 - split) + penalty });
    }
    scored.sort((a, b) => a.score - b.score);
    s.candidates = scored.slice(0, 6);
    if (!scored.length) return null;
    const near = scored.filter(x => x.score <= scored[0].score + 0.05).slice(0, 3);
    return near[Math.floor(this.rng() * near.length)];
  }

  /** Probability of the most likely card (local mode), otherwise 0. */
  topConfidence() {
    const s = this.state;
    return s.mode === 'local' ? Math.max(...s.weights) / sum(s.weights) : 0;
  }

  /** Ranked cards with their probability (null in remote mode, where only a sample is known). */
  ranking() {
    const s = this.state;
    if (s.mode === 'local') {
      const total = sum(s.weights);
      return s.pool
        .map((card, i) => ({ card, index: i, chance: s.weights[i] / total }))
        .filter(r => r.chance > 0)
        .sort((a, b) => b.chance - a.chance);
    }
    if (s.mode === 'remote') return s.sample.map((card, i) => ({ card, index: i, chance: null }));
    return [];
  }

  makeGuess(reason) {
    const s = this.state;
    const ranked = this.ranking();
    if (!ranked.length) { s.phase = 'stumped'; s.current = null; return; }
    let first = ranked[0].chance;
    let second = ranked[1]?.chance ?? 0;
    if (s.mode === 'remote') {
      // Only a sample is known: share of the sample's weight, scaled by sample size / total.
      const weights = ranked.map(r => prior(r.card));
      const scale = ranked.length / s.total / sum(weights);
      first = weights[0] * scale;
      second = (weights[1] ?? 0) * scale;
    }
    s.guess = {
      index: ranked[0].index,
      card: ranked[0].card,
      confidence: Math.min(first, 0.99),
      runnerUp: ranked[1] ? { name: ranked[1].card.name, confidence: second } : null
    };
    s.phase = 'guess';
    s.current = null;
    s.notes.push(reason);
  }

  /** The player says whether the guess was right. */
  async guessResult(correct) {
    const s = this.state;
    if (s.phase !== 'guess') return;
    this.pushHistory();
    if (correct) { s.phase = 'won'; return; }
    const name = s.guess.card.name;
    s.wrongGuesses.push(name);
    if (s.mode === 'local') s.weights[s.guess.index] = 0;
    else s.excludedNames.push(name);
    s.guess = null;
    s.phase = 'scored';
    if (s.wrongGuesses.length >= this.opts.maxWrongGuesses || (s.mode === 'local' && sum(s.weights) === 0)) {
      s.phase = 'stumped';
      return;
    }
    if (s.mode === 'remote' && !(await this.refresh())) return;
    await this.advance();
  }

  /** Everything the page needs to draw the current screen. */
  view() {
    const s = this.state;
    const question = s.current ? questionFromId(s.current) : null;
    const ranked = this.ranking();
    return {
      phase: s.phase,
      mode: s.mode,
      question: question?.text ?? null,
      questionNumber: s.questionCount + 1,
      questionsAsked: s.questionCount,
      total: s.total,
      confidence: s.mode === 'local' ? this.topConfidence() : null,
      guessAt: this.opts.guessConfidence,
      top: ranked.slice(0, 10),
      guess: s.guess,
      guessLine: s.guess ? formatGuess(s.guess, s.wrongGuesses.length > 0) : null,
      wrongGuesses: s.wrongGuesses,
      query: buildQuery(s),
      candidates: s.candidates,
      notes: s.notes.slice(-6),
      log: s.log,
      canUndo: this.history.length > 0
    };
  }
}

/** "I think it's X. I'm 78% confident." — wording depends on the confidence. */
export function formatGuess(guess, afterWrongGuess = false) {
  const name = guess.card.name;
  const pct = Math.round(guess.confidence * 100);
  let line;
  if (pct >= 90) line = `${afterWrongGuess ? 'Then it must be' : "It's"} ${name}. I'm ${pct}% confident.`;
  else if (pct >= 60) line = `${afterWrongGuess ? 'Then I think' : 'I think'} it's ${name}. I'm ${pct}% confident.`;
  else line = `My best guess is ${name}, but I'm only ${pct}% confident.`;
  if (guess.runnerUp && guess.runnerUp.confidence >= 0.2) {
    line += ` (Runner-up: ${guess.runnerUp.name}, ${Math.round(guess.runnerUp.confidence * 100)}%.)`;
  }
  return line;
}
