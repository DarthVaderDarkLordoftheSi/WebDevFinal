/**
 * play-test.mjs — plays a full game for every test card against the mock
 * Scryfall and checks that the game guesses it. Run with:
 *   node tests/play-test.mjs
 */
import { Game } from '../js/game.js';
import { questionFromId } from '../js/questions.js';
import { mockApi, matches } from './mock-scryfall.mjs';
import { TEST_CARDS } from './test-cards.mjs';

/** Seeded random numbers so test runs are repeatable. */
function seeded(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

/** Answers every question honestly for `target`; `lie` can force one wrong answer. */
async function play(target, { localLimit, seed = 1, lieOnQuestion = -1, log = false, start } = {}) {
  const api = mockApi(TEST_CARDS);
  const game = new Game(api, { localLimit, rng: seeded(seed) });
  if (start) await game.startFrom(start); else await game.start();
  for (let step = 0; step < 80; step++) {
    const s = game.state;
    if (s.phase === 'won' || s.phase === 'stumped') break;
    if (s.phase === 'guess') {
      const right = s.guess.card.name === target.name;
      if (log) console.log(`   guess: ${game.view().guessLine} → ${right ? 'yes' : 'no'}`);
      await game.guessResult(right);
      continue;
    }
    const q = questionFromId(s.current);
    let truth = matches(`(${q.query})`, target);
    if (s.questionCount === lieOnQuestion) truth = !truth;
    if (log) console.log(`   Q${s.questionCount + 1} [${s.mode}] ${q.text} → ${truth ? 'yes' : 'no'}`);
    await game.answer(truth ? 'yes' : 'no');
  }
  return { phase: game.state.phase, questions: game.state.questionCount, wrong: game.state.wrongGuesses.length, requests: api.stats.requests, game };
}

let failures = 0;
const check = (ok, label) => { if (!ok) { failures++; console.log(`FAIL: ${label}`); } };

for (const localLimit of [175, 1]) {
  console.log(`\n== localLimit ${localLimit} (${localLimit === 1 ? 'exercises remote mode + year search' : 'local after phase 1'}) ==`);
  for (const target of TEST_CARDS) {
    const r = await play(target, { localLimit });
    console.log(`${r.phase.padEnd(8)} ${String(r.questions).padStart(2)} questions, ${r.wrong} wrong guesses, ${String(r.requests).padStart(2)} API calls  ${target.name}`);
    check(r.phase === 'won', `${target.name} (localLimit ${localLimit})`);
  }
}

console.log('\n== Supreme Verdict, full path (remote mode) ==');
await play(TEST_CARDS[0], { localLimit: 1, log: true });

console.log('\n== Lands are asked about the mana they make, not color ==');
{
  const fountain = TEST_CARDS.find(c => c.name === 'Hallowed Fountain');
  const r = await play(fountain, { localLimit: 1, log: true });
  const askedColor = r.game.state.log.some(e => /^Is your card (colorless|multicolored|white|blue|black|red|green)/.test(e.text));
  check(r.phase === 'won', 'Hallowed Fountain is guessed');
  check(!askedColor, 'no card-color questions for a land');
}

console.log('\n== Lookalike lands: rules-text word questions break the tie ==');
{
  // Same mana, year and popularity; only the rules text differs.
  const land = (name, text) => ({ name, type_line: 'Land', colors: [], cmc: 0, first_year: 2006, edhrec_rank: 1500,
    keywords: [], produced_mana: ['G', 'U'], oracle_text: `${name} enters tapped.\n${text}\n{T}: Add {G}{U}.` });
  const lookalikes = [
    land('Simic Growth Chamber', "When Simic Growth Chamber enters, return a land you control to its owner's hand."),
    land('Lookalike Shore', 'When Lookalike Shore enters, you gain 1 life.'),
    land('Lookalike Cove', 'When Lookalike Cove enters, scry 1.'),
    land('Lookalike Reef', 'When Lookalike Reef enters, draw a card, then discard a card.'),
    land('Lookalike Delta', 'When Lookalike Delta enters, surveil 1.'),
    land('Lookalike Marsh', 'When Lookalike Marsh enters, tap target creature an opponent controls.'),
    land('Lookalike Bay', 'Lookalike Bay has no further text worth mentioning.')
  ];
  const game = new Game(mockApi(lookalikes), { rng: seeded(2) });
  await game.startFrom({ colors: ['G', 'U'], colorless: false, exactColors: true, types: ['land'] });
  let firstGuess = null;
  for (let step = 0; step < 40 && !['won', 'stumped'].includes(game.state.phase); step++) {
    if (game.state.phase === 'guess') {
      firstGuess ??= game.state.guess;
      await game.guessResult(game.state.guess.card.name === 'Simic Growth Chamber');
      continue;
    }
    const q = questionFromId(game.state.current);
    await game.answer(matches(`(${q.query})`, lookalikes[0]) ? 'yes' : 'no');
  }
  console.log(`first guess: ${firstGuess.card.name} at ${Math.round(firstGuess.confidence * 100)}%`);
  check(firstGuess.card.name === 'Simic Growth Chamber' && firstGuess.confidence >= 0.6, 'lookalike lands reach 60% before guessing');
}

console.log('\n== One wrong answer in local mode still recovers ==');
const lie = await play(TEST_CARDS[0], {
  localLimit: 175, lieOnQuestion: 0, log: true,
  start: { colors: ['W', 'U'], colorless: false, exactColors: true, types: [] }
});
check(lie.phase === 'won', 'recovers from one wrong local answer');

console.log('\n== Starting from test-panel checkboxes (W+U exactly, sorcery) ==');
const seededGame = await play(TEST_CARDS[0], {
  localLimit: 175, log: true,
  start: { colors: ['W', 'U'], colorless: false, exactColors: true, types: ['sorcery'] }
});
check(seededGame.phase === 'won', 'checkbox start');

console.log('\n== Undo ==');
{
  const game = new Game(mockApi(TEST_CARDS), { rng: seeded(3) });
  await game.start();
  const firstQuestion = game.state.current;
  await game.answer('yes');
  game.undo();
  check(game.state.current === firstQuestion && game.state.questionCount === 0, 'undo restores the first question');
  console.log(firstQuestion, '→ after undo →', game.state.current);
}

console.log('\n== Contradiction with a "probably" answer is set aside ==');
{
  const game = new Game(mockApi(TEST_CARDS), { localLimit: 2, rng: seeded(5) });
  await game.startFrom({ colors: [], colorless: true, exactColors: false, types: [] });
  // Colorless cards in the test set have no "destroy all" text, so this empties the pool...
  game.state.current = 'text:destroyall';
  await game.answer('probably');
  check(game.state.phase !== 'stumped', 'soft answer set aside instead of stumping');
  console.log(game.view().notes.at(-2));
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
