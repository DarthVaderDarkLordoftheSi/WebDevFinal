/**
 * app.js — connects the page to the game. It only reads game.view() and
 * forwards clicks/keys to the game; all decisions live in game.js.
 */
import * as scryfall from './scryfall.js';
import { Game } from './game.js';
import { imageOf } from './cards.js';

const game = new Game(scryfall);
window.game = game; // handy for testing from the browser console

const $ = id => document.getElementById(id);
let started = false;
let busy = false;

const ANSWER_LABELS = {
  yes: 'Yes', no: 'No', dontKnow: "Don't know", probably: 'Probably', probablyNot: 'Probably not'
};
const STAGE_LABELS = {
  phase1: 'Phase 1: color and type (answers stored, no API calls yet)',
  year: 'Year: binary search on first-print year',
  scored: 'Scored questions',
  guess: 'Guessing',
  won: 'Won',
  stumped: 'Stumped'
};
const MODE_LABELS = {
  none: '',
  remote: ' · remote mode (each answer narrows the Scryfall search)',
  local: ' · local mode (all remaining cards downloaded; answers shift probabilities)'
};

/**
 * Runs a game action with the buttons disabled, and shows any error
 * instead of leaving the page frozen.
 */
async function run(action) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  $('error').hidden = true;
  try {
    await action();
  } catch (err) {
    console.error(err);
    $('error').textContent = `${err.message} You can press Undo, or try again.`;
    $('error').hidden = false;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    document.querySelectorAll('button').forEach(b => { b.disabled = false; });
    render();
  }
}

/** Shows exactly one of the main screens. */
function showScreen(id) {
  for (const s of ['screen-start', 'screen-question', 'screen-guess', 'screen-end']) $(s).hidden = s !== id;
}

const pct = x => `${Math.round(x * 100)}%`;

function render() {
  const v = game.view();
  document.querySelectorAll('.undo-btn').forEach(b => { b.disabled = busy || !v.canUndo; });

  if (!started) showScreen('screen-start');
  else if (v.phase === 'guess') {
    showScreen('screen-guess');
    $('guess-img').src = imageOf(v.guess.card) ?? '';
    $('guess-img').alt = v.guess.card.name;
    $('guess-line').textContent = v.guessLine;
  } else if (v.phase === 'won' || v.phase === 'stumped') {
    showScreen('screen-end');
    const won = v.phase === 'won';
    $('end-title').textContent = won ? `Got it in ${v.questionsAsked} questions!` : "I'm stumped.";
    $('end-text').textContent = won
      ? (v.wrongGuesses.length ? `(After ${v.wrongGuesses.length} wrong guess${v.wrongGuesses.length > 1 ? 'es' : ''}.)` : 'First try.')
      : `No card I know matches every answer${v.wrongGuesses.length ? ` (wrong guesses: ${v.wrongGuesses.join(', ')})` : ''}. Undo an answer you weren't sure of, or play again.`;
    $('end-img').hidden = !won;
    if (won) { $('end-img').src = imageOf(v.guess.card) ?? ''; $('end-img').alt = v.guess.card.name; }
  } else if (v.question) {
    showScreen('screen-question');
    $('question-number').textContent = `Question ${v.questionNumber}`;
    $('cards-left').textContent = v.total ? `≈ ${v.total.toLocaleString()} cards left` : '';
    $('question-text').textContent = v.question;
    $('confidence').textContent = v.confidence === null ? '' : `Top card ${pct(v.confidence)} likely (I guess at ${pct(v.guessAt)})`;
  }

  renderSidebar(v);
  renderThinking(v);
}

function renderSidebar(v) {
  const list = $('top-list');
  list.replaceChildren();
  if (!v.top.length) {
    $('top-note').textContent = started ? 'Still narrowing down… (no searches until color and type are known)' : 'Start a game to see my guesses.';
    return;
  }
  $('top-note').textContent = v.mode === 'local'
    ? 'Most likely cards right now.'
    : `Most popular of the ${v.total.toLocaleString()} cards that still match.`;
  for (const { card, chance } of v.top) {
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.src = imageOf(card, 'small') ?? '';
    img.alt = card.name;
    img.loading = 'lazy';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = card.name;
    if (chance !== null) {
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.style.width = pct(chance);
      name.append(bar);
    }
    const p = document.createElement('span');
    p.className = 'pct';
    p.textContent = chance === null ? '' : pct(chance);
    li.append(img, name, p);
    list.append(li);
  }
}

function renderThinking(v) {
  $('t-stage').textContent = started ? STAGE_LABELS[v.phase] + MODE_LABELS[v.mode] : 'Not started';
  $('t-total').textContent = v.total === null ? 'Unknown until the first search' : v.total.toLocaleString();
  $('t-conf').textContent = v.confidence === null
    ? `Not measured until 175 or fewer cards remain. I keep asking until one card is ${pct(v.guessAt)} likely.`
    : `${pct(v.confidence)} for the top card. I keep asking until it reaches ${pct(v.guessAt)}.`;
  $('t-api').textContent = `${scryfall.stats.requests} requests this session, ${scryfall.stats.cacheHits} answered from cache`;
  $('t-query').textContent = v.query;

  const rows = $('t-candidates');
  rows.replaceChildren();
  v.candidates.forEach((c, i) => {
    const tr = document.createElement('tr');
    if (i === 0) tr.className = 'chosen';
    const q = document.createElement('td'); q.textContent = c.text;
    const s = document.createElement('td'); s.textContent = pct(c.split);
    tr.append(q, s);
    rows.append(tr);
  });
  if (!v.candidates.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 2;
    td.textContent = 'Phase 1 questions follow a fixed order, so nothing is scored yet.';
    tr.append(td);
    rows.append(tr);
  }

  $('t-notes').replaceChildren(...v.notes.map(n => Object.assign(document.createElement('li'), { textContent: n })));
  $('t-log').replaceChildren(...v.log.map(entry => {
    const li = document.createElement('li');
    const ans = Object.assign(document.createElement('span'), { className: 'ans', textContent: ANSWER_LABELS[entry.answer] });
    li.append(`${entry.text} `, ans);
    return li;
  }));
}

/* ---------- Event wiring ---------- */

const startGame = () => run(async () => { started = true; await game.start(); });

$('start-btn').addEventListener('click', startGame);
$('again-btn').addEventListener('click', startGame);
document.querySelectorAll('.btn-answer').forEach(btn =>
  btn.addEventListener('click', () => run(() => game.answer(btn.dataset.answer))));
$('guess-yes').addEventListener('click', () => run(() => game.guessResult(true)));
$('guess-no').addEventListener('click', () => run(() => game.guessResult(false)));
document.querySelectorAll('.undo-btn').forEach(btn =>
  btn.addEventListener('click', () => { if (!busy) { game.undo(); render(); } }));

$('test-form').addEventListener('submit', event => {
  event.preventDefault();
  const form = new FormData(event.target);
  const selection = {
    colors: form.getAll('color'),
    colorless: form.has('colorless'),
    exactColors: form.has('exact'),
    types: form.getAll('type')
  };
  run(async () => { started = true; await game.startFrom(selection); });
});

/** Keyboard shortcuts: Y/N/D/P/O answer, U undoes. Ignored while typing in a form. */
document.addEventListener('keydown', event => {
  if (busy || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, textarea, select')) return;
  const key = event.key.toLowerCase();
  const v = game.view();
  if (key === 'u' && v.canUndo) { game.undo(); render(); return; }
  if (v.phase === 'guess') {
    if (key === 'y') run(() => game.guessResult(true));
    if (key === 'n') run(() => game.guessResult(false));
    return;
  }
  const answer = { y: 'yes', n: 'no', d: 'dontKnow', p: 'probably', o: 'probablyNot' }[key];
  if (answer && v.question) run(() => game.answer(answer));
});

render();
