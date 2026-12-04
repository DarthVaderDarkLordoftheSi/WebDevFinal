/**
 * mock-scryfall.mjs — a tiny offline stand-in for the Scryfall API, used by
 * tests/play-test.mjs. It understands only the search syntax this game
 * produces: c:, t:, is:permanent, produces:, year<, mv/pow/tou comparisons, pow>tou,
 * keyword:, o:"...", !"name", OR, parentheses and "-" for negation.
 */
import { typeLine, oracleText, colorsOf, power, toughness, num, keywordsOf, producedManaOf } from '../js/cards.js';

/** Splits a query into tokens: ( ) - OR and terms (quoted parts kept whole). */
function tokenize(q) {
  const tokens = [];
  let i = 0;
  while (i < q.length) {
    const ch = q[i];
    if (ch === ' ') { i++; continue; }
    if (ch === '(' || ch === ')') { tokens.push(ch); i++; continue; }
    if (ch === '-' && (i === 0 || ' ('.includes(q[i - 1]))) { tokens.push('-'); i++; continue; }
    let term = '';
    while (i < q.length && !' ()'.includes(q[i])) {
      if (q[i] === '"') {
        const end = q.indexOf('"', i + 1);
        term += q.slice(i, end + 1);
        i = end + 1;
      } else term += q[i++];
    }
    tokens.push(term);
  }
  return tokens;
}

const unquote = s => s.replace(/^"|"$/g, '');
const PERMANENT = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];

/** Evaluates one search term against one card. */
function matchTerm(term, card) {
  if (term === 'game:paper') return true;
  if (term === 'is:funny') return false;
  if (term === 'is:permanent') return PERMANENT.some(t => typeLine(card).includes(t));
  if (term.startsWith('!')) return card.name === unquote(term.slice(1));
  if (term === 'pow>tou') {
    const p = num(power(card)), t = num(toughness(card));
    return p !== null && t !== null && p > t;
  }
  let m;
  if ((m = term.match(/^c:([wubrgcm])$/))) {
    const colors = colorsOf(card);
    if (m[1] === 'c') return colors.length === 0;
    if (m[1] === 'm') return colors.length >= 2;
    return colors.includes(m[1].toUpperCase());
  }
  if ((m = term.match(/^produces:([wubrgc])$/))) return producedManaOf(card).includes(m[1].toUpperCase());
  if ((m = term.match(/^t:(.+)$/))) return typeLine(card).includes(unquote(m[1]).toLowerCase());
  if ((m = term.match(/^year<(\d+)$/))) return card.first_year < Number(m[1]);
  if ((m = term.match(/^(mv|pow|tou)(>=|=)(\d+)$/))) {
    const v = m[1] === 'mv' ? card.cmc : num(m[1] === 'pow' ? power(card) : toughness(card));
    if (v === null || v === undefined) return false;
    return m[2] === '>=' ? v >= Number(m[3]) : v === Number(m[3]);
  }
  if ((m = term.match(/^keyword:(.+)$/))) return keywordsOf(card).includes(unquote(m[1]).toLowerCase());
  if ((m = term.match(/^o:(.+)$/))) {
    const phrase = unquote(m[1]).toLowerCase();
    // A single word matches whole words only, the way the word questions are meant.
    if (/^[a-z']+$/.test(phrase)) {
      const text = oracleText(card);
      return new RegExp(`(^|[^a-z'])${phrase}($|[^a-z'])`).test(text.split((card.name ?? '').toLowerCase()).join(' '));
    }
    return oracleText(card).includes(phrase);
  }
  throw new Error(`Mock Scryfall does not understand: ${term}`);
}

/** Recursive-descent parser: or := and (OR and)* ; and := unary+ ; unary := - unary | ( or ) | term */
function compile(query) {
  const tokens = tokenize(query);
  let pos = 0;
  const parseOr = () => {
    const parts = [parseAnd()];
    while (tokens[pos] === 'OR') { pos++; parts.push(parseAnd()); }
    return card => parts.some(p => p(card));
  };
  const parseAnd = () => {
    const parts = [];
    while (pos < tokens.length && tokens[pos] !== ')' && tokens[pos] !== 'OR') parts.push(parseUnary());
    return card => parts.every(p => p(card));
  };
  const parseUnary = () => {
    const t = tokens[pos++];
    if (t === '-') { const inner = parseUnary(); return card => !inner(card); }
    if (t === '(') { const inner = parseOr(); pos++; return inner; }
    return card => matchTerm(t, card);
  };
  return parseOr();
}

/** True when a card matches a query (used by tests to answer questions honestly). */
export function matches(query, card) {
  return compile(query)(card);
}

/** Builds a fake `search`/`count` API over a fixed list of cards. */
export function mockApi(cards) {
  const stats = { requests: 0 };
  const search = async query => {
    stats.requests++;
    const test = compile(query);
    const hits = cards.filter(test).sort((a, b) => (a.edhrec_rank ?? 50000) - (b.edhrec_rank ?? 50000));
    return { total: hits.length, cards: hits.slice(0, 175) };
  };
  return { search, count: async q => (await search(q)).total, stats };
}
