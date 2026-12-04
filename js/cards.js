/**
 * cards.js — helpers for reading Scryfall card objects.
 *
 * Double-faced cards (transform, MDFC) keep some fields on `card_faces`
 * instead of the top level, so every helper checks the top level first
 * and then falls back to the faces. All game logic reads cards through
 * these helpers, never through raw fields.
 */

/** @param {object} card @returns {object[]} the card's faces, or [] */
const facesOf = card => card.card_faces ?? [];

/** Lower-cased type line, both faces joined with " // ". */
export function typeLine(card) {
  const text = card.type_line ?? facesOf(card).map(f => f.type_line).join(' // ');
  return (text ?? '').toLowerCase();
}

/** Lower-cased rules text of every face. */
export function oracleText(card) {
  const text = card.oracle_text ?? facesOf(card).map(f => f.oracle_text ?? '').join('\n');
  return (text ?? '').toLowerCase();
}

/** Color letters (e.g. ["W","U"]). Empty array means colorless. */
export function colorsOf(card) {
  if (card.colors) return card.colors;
  const all = new Set();
  facesOf(card).forEach(face => (face.colors ?? []).forEach(c => all.add(c)));
  return [...all];
}

/** Printed power as a string ("3", "*", "1+*"), or null if it has none. */
export function power(card) {
  return card.power ?? facesOf(card)[0]?.power ?? null;
}

/** Printed toughness as a string, or null if it has none. */
export function toughness(card) {
  return card.toughness ?? facesOf(card)[0]?.toughness ?? null;
}

/** Turns a printed stat into a number. "*" and missing values give null. */
export function num(value) {
  const n = parseFloat(value);
  return Number.isNaN(n) ? null : n;
}

/** True when a * appears in the printed power or toughness (Tarmogoyf). */
export function hasStarPT(card) {
  return /\*/.test(`${power(card) ?? ''}${toughness(card) ?? ''}`);
}

/**
 * Mana symbols the card can produce, from Scryfall's `produced_mana`
 * (e.g. ["G","U"] for Breeding Pool, ["C"] for Sol Ring). Lands are all
 * colorless, so this is how land questions tell them apart.
 */
export function producedManaOf(card) {
  return card.produced_mana ?? [];
}

/** Lower-cased keyword list, e.g. ["flying", "first strike"]. */
export function keywordsOf(card) {
  return (card.keywords ?? []).map(k => k.toLowerCase());
}

/** Lower-cased subtypes from every face, e.g. ["elf", "warrior"]. */
export function subtypesOf(card) {
  return typeLine(card)
    .split(' // ')
    .flatMap(part => (part.split('—')[1] ?? '').trim().split(/\s+/))
    .filter(Boolean);
}

/** Image URL for the card (front face for double-faced cards). */
export function imageOf(card, size = 'normal') {
  return card.image_uris?.[size] ?? facesOf(card)[0]?.image_uris?.[size] ?? null;
}

/** Popularity rank on EDHREC (lower = more popular). Unranked cards get a low default. */
export function popularityRank(card) {
  return card.edhrec_rank ?? 50000;
}

/**
 * Keeps only the fields the game uses. Full card objects are large, and
 * trimmed ones fit in the localStorage cache.
 */
export function trimCard(card) {
  const pickFace = face => ({
    name: face.name,
    type_line: face.type_line,
    oracle_text: face.oracle_text,
    colors: face.colors,
    power: face.power,
    toughness: face.toughness,
    image_uris: face.image_uris && { small: face.image_uris.small, normal: face.image_uris.normal }
  });
  return {
    ...pickFace(card),
    cmc: card.cmc,
    keywords: card.keywords,
    produced_mana: card.produced_mana,
    edhrec_rank: card.edhrec_rank,
    set_name: card.set_name,
    released_at: card.released_at,
    scryfall_uri: card.scryfall_uri,
    card_faces: card.card_faces?.map(pickFace)
  };
}
