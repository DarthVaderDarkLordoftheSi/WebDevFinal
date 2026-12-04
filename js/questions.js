/**
 * questions.js — every question the game can ask.
 *
 * A question is a plain object:
 *   { id, text, query, test?, remoteOnly?, category }
 * - `query` is Scryfall syntax. A "Yes" adds (query), a "No" adds -(query).
 * - `test(card)` answers the same question for a card already downloaded.
 *   Questions without a test (e.g. first-print year) can only be asked
 *   through the API (`remoteOnly`).
 *
 * Every question can be rebuilt from its id (see questionFromId), so the
 * game state only stores ids. That keeps the state plain data, which makes
 * Undo a simple copy.
 */
import {
  typeLine, oracleText, colorsOf, power, toughness, num,
  hasStarPT, keywordsOf, subtypesOf, producedManaOf
} from './cards.js';

/** Applied to every search: real paper Magic cards, no Un-set joke cards. */
export const BASE_QUERY = 'game:paper -is:funny';

export const COLOR_NAMES = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

const PERMANENT_TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];

/** "white", "white or blue", "black, red or green" */
function joinOr(words) {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;
}

const cap = word => word[0].toUpperCase() + word.slice(1);

/* ---------- Builders for each family of question ---------- */

/** Color group, e.g. "WU" → "Is your card white or blue (either one counts)?" */
function colorGroupQuestion(letters) {
  const list = [...letters];
  const names = list.map(l => COLOR_NAMES[l]);
  const anyNote = list.length > 1 ? ` (${list.length === 2 ? 'either' : 'any'} one counts)` : '';
  return {
    id: `col:${letters}`,
    category: 'color',
    text: `Is your card ${joinOr(names)}${anyNote}?`,
    query: list.map(l => `c:${l.toLowerCase()}`).join(' OR '),
    test: card => colorsOf(card).some(c => list.includes(c))
  };
}

/**
 * Land mana, asked instead of color once the card is known to be a land.
 * Every land's color is colorless, so lands are told apart by the mana
 * they make (Scryfall's `produces:` search and `produced_mana` field).
 *   pm:any     — "any color" lands (Command Tower, City of Brass)
 *   pm:colored — makes colored mana at all (No = colorless-only or no mana)
 *   pm:WU      — group question, same binary search as colors
 */
function landManaQuestion(value) {
  if (value === 'any') {
    return {
      id: 'pm:any', category: 'mana',
      text: 'Can your land make mana of any color (like Command Tower)?',
      query: 'o:"mana of any color"',
      test: card => oracleText(card).includes('mana of any color')
    };
  }
  const letters = value === 'colored' ? Object.keys(COLOR_NAMES) : [...value];
  const query = letters.map(l => `produces:${l.toLowerCase()}`).join(' OR ');
  const test = card => producedManaOf(card).some(m => letters.includes(m));
  if (value === 'colored') {
    return {
      id: 'pm:colored', category: 'mana',
      text: 'Does your land make colored mana (not just colorless, or none)?',
      query, test
    };
  }
  const names = letters.map(l => COLOR_NAMES[l]);
  const anyNote = letters.length > 1 ? ` (${letters.length === 2 ? 'either' : 'any'} one counts)` : '';
  return {
    id: `pm:${value}`, category: 'mana',
    text: `Can your land make ${joinOr(names)} mana${anyNote}?`,
    query, test
  };
}

/** Card type, e.g. "creature" or "permanent". */
function typeQuestion(type) {
  if (type === 'permanent') {
    return {
      id: 'type:permanent', category: 'type',
      text: 'Is your card a permanent (it stays on the battlefield)?',
      query: 'is:permanent',
      test: card => PERMANENT_TYPES.some(t => typeLine(card).includes(t))
    };
  }
  const article = /^[aeiou]/.test(type) ? 'an' : 'a';
  return {
    id: `type:${type}`, category: 'type',
    text: `Is your card ${article} ${type}?`,
    query: `t:${type}`,
    test: card => typeLine(card).includes(type)
  };
}

/** First-print year: "Was your card first printed before 2012?" (API only; see PLAN.md 3.5). */
function yearQuestion(year) {
  return {
    id: `year:${year}`, category: 'year', remoteOnly: true,
    text: `Was your card first printed before ${year}?`,
    query: `year<${year}`
  };
}

/** Numeric threshold: mana value, power or toughness at least n. */
function thresholdQuestion(stat, n) {
  const spec = {
    mv: { label: 'mana value', query: `mv>=${n}`, value: card => card.cmc },
    pow: { label: 'printed power', query: `pow>=${n}`, value: card => num(power(card)) },
    tou: { label: 'printed toughness', query: `tou>=${n}`, value: card => num(toughness(card)) }
  }[stat];
  return {
    id: `${stat}:${n}`, category: stat,
    text: `Is its ${spec.label} ${n} or more?`,
    query: spec.query,
    test: card => { const v = spec.value(card); return v !== null && v !== undefined && v >= n; }
  };
}

/** Keyword template, e.g. "kw:first strike". */
function keywordQuestion(keyword) {
  return {
    id: `kw:${keyword}`, category: 'keyword',
    text: `Does your card have ${keyword}?`,
    query: `keyword:"${keyword}"`,
    test: card => keywordsOf(card).includes(keyword)
  };
}

/** Subtype template, e.g. "sub:elf". */
function subtypeQuestion(subtype) {
  const article = /^[aeiou]/.test(subtype) ? 'an' : 'a';
  return {
    id: `sub:${subtype}`, category: 'subtype',
    text: `Is it ${article} ${cap(subtype)}?`,
    query: `t:${subtype}`,
    test: card => subtypesOf(card).includes(subtype)
  };
}

/**
 * Rules-text word template, e.g. "word:return". A last-resort question for
 * cards that differ only in text no hand-written question covers (Simic
 * Growth Chamber vs. other tapped green-blue lands).
 */
function wordQuestion(word) {
  const pattern = new RegExp(`(^|[^a-z'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z'])`);
  return {
    id: `word:${word}`, category: 'word',
    text: `Does its rules text use the word "${word}"?`,
    query: `o:"${word}"`,
    test: card => pattern.test(textWithoutName(card))
  };
}

/** Rules text with the card's own name removed, so "Wasteland" isn't a clue word. */
function textWithoutName(card) {
  let text = oracleText(card);
  for (const part of (card.name ?? '').toLowerCase().split(' // ')) text = text.split(part).join(' ');
  return text;
}

/** Common words that never tell cards apart. */
const STOPWORDS = new Set(('that this with from into onto your their they them then than when whenever where while ' +
  'each until turn target control controls card cards have have has would could also another other ' +
  'those these only gets enters battlefield mana spell spells player players opponent opponents ' +
  'creature creatures land lands it\'s its was were been being does more less any one two three').split(' '));

/** Distinct words of four or more letters in a card's rules text. */
function wordsOf(card) {
  const words = textWithoutName(card).match(/[a-z][a-z']{3,}/g) ?? [];
  return new Set(words.filter(w => !STOPWORDS.has(w)));
}

/* ---------- Hand-written questions ---------- */

/** Rules-text questions: [id, question text, phrase searched in the rules text]. */
const RULES_TEXT = [
  ['draw', 'Does it draw cards?', 'draw'],
  ['destroy', 'Does it destroy something?', 'destroy'],
  ['destroyall', 'Does it destroy all of something (a board wipe)?', 'destroy all'],
  ['exile', 'Does it exile something?', 'exile'],
  ['counterspell', 'Does it counter spells?', 'counter target'],
  ['token', 'Does it create tokens?', 'token'],
  ['counters', 'Does it use +1/+1 counters?', '+1/+1 counter'],
  ['tutor', 'Does it search your library?', 'search your library'],
  ['lifegain', 'Does it gain you life?', 'gain'],
  ['damage', 'Does it deal damage?', 'damage'],
  ['sacrifice', 'Does it involve sacrificing something?', 'sacrifice'],
  ['graveyard', 'Does it care about graveyards?', 'graveyard'],
  ['discard', 'Does it involve discarding?', 'discard'],
  ['uncounterable', "Can it not be countered?", "can't be countered"],
  ['mana', 'Does it add mana?', 'add {']
];

/**
 * Land questions: [id, question text, rules-text phrases (any one matches)].
 * Written as rules-text searches so the Scryfall query and the local test
 * check exactly the same words.
 */
const LAND_TEXT = [
  ['tapped', 'Can your land enter the battlefield tapped?', ['enters tapped', 'enters the battlefield tapped']],
  ['unless', 'Does it check what else you control (like "unless you control a Plains")?', ['unless you control']],
  ['life', 'Does it cost you life or deal damage to you?', ['pay 1 life', 'pay 2 life', 'damage to you']],
  ['becomes', 'Can it become a creature (a "manland")?', ['becomes a']]
];
// Fetch lands are caught by the "search your library" rules-text question,
// and cycling lands by the keyword template, so neither is repeated here.

const STATIC_QUESTIONS = [
  {
    id: 'land:basic', category: 'land',
    text: 'Is it a basic land?', query: 't:basic',
    test: card => typeLine(card).includes('basic')
  },
  ...LAND_TEXT.map(([id, text, phrases]) => ({
    id: `land:${id}`, category: 'land', text,
    query: phrases.map(p => `o:"${p}"`).join(' OR '),
    test: card => phrases.some(p => oracleText(card).includes(p))
  })),
  {
    id: 'legendary', category: 'type',
    text: 'Is your card legendary?', query: 't:legendary',
    test: card => typeLine(card).includes('legendary')
  },
  {
    id: 'starpt', category: 'pt',
    text: 'Does your card have a * in its power or toughness (like Tarmogoyf)?',
    // Unverified: Scryfall's docs don't say how * works with pow/tou, so this
    // matches the "is equal to" wording every * creature uses (PLAN.md 3.3).
    query: 'o:"power is equal to" OR o:"toughness is equal to" OR o:"are each equal to"',
    test: hasStarPT
  },
  {
    id: 'powgttou', category: 'pt',
    text: 'Is its printed power greater than its toughness?', query: 'pow>tou',
    test: card => { const p = num(power(card)), t = num(toughness(card)); return p !== null && t !== null && p > t; }
  },
  ...RULES_TEXT.map(([id, text, phrase]) => ({
    id: `text:${id}`, category: 'text', text,
    query: `o:"${phrase}"`,
    test: card => oracleText(card).includes(phrase)
  }))
];

const STATIC_BY_ID = new Map(STATIC_QUESTIONS.map(q => [q.id, q]));

/** Threshold questions are generated, not written out by hand. */
const THRESHOLD_IDS = ['mv', 'pow', 'tou'].flatMap(stat =>
  [1, 2, 3, 4, 5, 6, 7].map(n => `${stat}:${n}`));

/** Ids skipped once the player says the card has a * in its power/toughness. */
export const PT_THRESHOLD_PREFIXES = ['pow:', 'tou:', 'powgttou'];

/**
 * Rebuilds any question from its id.
 * @param {string} id e.g. "col:WU", "type:creature", "year:2012", "kw:flying"
 */
export function questionFromId(id) {
  if (STATIC_BY_ID.has(id)) return STATIC_BY_ID.get(id);
  const [prefix, ...rest] = id.split(':');
  const value = rest.join(':');
  switch (prefix) {
    case 'col':
      if (value === 'none') return { id, category: 'color', text: 'Is your card colorless?', query: 'c:c', test: c => colorsOf(c).length === 0 };
      if (value === 'multi') return { id, category: 'color', text: 'Is your card multicolored?', query: 'c:m', test: c => colorsOf(c).length >= 2 };
      return colorGroupQuestion(value);
    case 'pm': return landManaQuestion(value);
    case 'type': return typeQuestion(value);
    case 'year': return yearQuestion(Number(value));
    case 'mv': case 'pow': case 'tou': return thresholdQuestion(prefix, Number(value));
    case 'kw': return keywordQuestion(value);
    case 'sub': return subtypeQuestion(value);
    case 'word': return wordQuestion(value);
    default: throw new Error(`Unknown question id: ${id}`);
  }
}

/**
 * Candidate questions for the scored phase: the fixed bank plus template
 * questions generated from the cards currently in the running.
 * @param {object[]} cards the current sample or pool
 * @param {{words?: boolean}} [options] words: also generate rules-text word
 *   questions (local mode only, where the whole pool is known)
 * @returns {object[]} question objects (all have a `test`)
 */
export function scoredCandidates(cards, { words = false } = {}) {
  const generated = [];
  const tally = new Map();
  for (const card of cards) {
    keywordsOf(card).forEach(k => tally.set(`kw:${k}`, (tally.get(`kw:${k}`) ?? 0) + 1));
    new Set(subtypesOf(card)).forEach(s => tally.set(`sub:${s}`, (tally.get(`sub:${s}`) ?? 0) + 1));
  }
  // Only the 40 most common keyword/subtype values are worth scoring.
  [...tally.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .forEach(([id]) => generated.push(questionFromId(id)));

  if (words) {
    // Words that appear on some but not all of the cards (60 most common).
    const counts = new Map();
    cards.forEach(card => wordsOf(card).forEach(w => counts.set(w, (counts.get(w) ?? 0) + 1)));
    [...counts.entries()]
      .filter(([, n]) => n < cards.length)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .forEach(([w]) => generated.push(questionFromId(`word:${w}`)));
  }

  return [...STATIC_QUESTIONS, ...THRESHOLD_IDS.map(questionFromId), ...generated];
}
