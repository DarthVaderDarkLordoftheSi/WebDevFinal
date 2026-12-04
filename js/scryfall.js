/**
 * scryfall.js — the only file that talks to the Scryfall API.
 *
 * - Every request goes through one queue with a 100 ms gap, because
 *   Scryfall asks for 50–100 ms between requests (about 10 per second).
 * - Results are cached twice: in memory for this game, and in
 *   localStorage for 24 hours so repeated opening searches are free.
 * - "No cards found" comes back from Scryfall as HTTP 404; that is
 *   returned as { total: 0, cards: [] }, not thrown as an error.
 */
import { trimCard } from './cards.js';

const API = 'https://api.scryfall.com';
const GAP_MS = 100;
const RETRY_DELAY_MS = 1000;
const CACHE_PREFIX = 'mtgguess:v2:'; // bump when trimCard keeps new fields
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const memoryCache = new Map();
let fetchImpl = (...args) => fetch(...args);
let queue = Promise.resolve();
let lastRequestAt = 0;

/** Number of real network requests made (shown in the "How I'm thinking" panel). */
export const stats = { requests: 0, cacheHits: 0 };

/** Lets tests swap in a fake fetch. */
export function setFetch(fn) { fetchImpl = fn; }

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Runs `task` after every earlier request, at least GAP_MS after the last one. */
function enqueue(task) {
  const run = queue.then(async () => {
    const wait = lastRequestAt + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    return task();
  });
  queue = run.catch(() => {}); // a failed request must not block the queue
  return run;
}

/** Reads a cached search from localStorage, or null. Storage can throw, so it is wrapped. */
function readStorage(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const { savedAt, value } = JSON.parse(raw);
    return Date.now() - savedAt < CACHE_TTL_MS ? value : null;
  } catch {
    return null;
  }
}

/** Saves a search to localStorage. If storage is full, clears our old entries and gives up quietly. */
function writeStorage(key, value) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ savedAt: Date.now(), value }));
  } catch {
    try {
      Object.keys(localStorage)
        .filter(k => k.startsWith(CACHE_PREFIX))
        .forEach(k => localStorage.removeItem(k));
    } catch { /* storage unavailable: memory cache still works */ }
  }
}

/** Fetches a URL through the queue, retrying once on HTTP 429 or a network error. */
async function getJson(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      stats.requests++;
      const res = await enqueue(() => fetchImpl(url, { headers: { Accept: 'application/json' } }));
      if (res.status === 429 && attempt === 0) { await sleep(RETRY_DELAY_MS); continue; }
      return { status: res.status, body: await res.json() };
    } catch (err) {
      if (attempt === 1) throw new Error('Could not reach Scryfall. Check your connection and try again.');
      await sleep(RETRY_DELAY_MS);
    }
  }
  throw new Error('Scryfall is busy right now. Try again in a moment.');
}

/**
 * Searches Scryfall, one result per card, most popular (EDHREC) first.
 * @param {string} query Scryfall search syntax
 * @returns {Promise<{total: number, cards: object[]}>} total match count and the first page (up to 175 cards)
 */
export async function search(query) {
  if (memoryCache.has(query)) { stats.cacheHits++; return memoryCache.get(query); }
  const stored = readStorage(query);
  if (stored) { stats.cacheHits++; memoryCache.set(query, stored); return stored; }

  const url = `${API}/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(query)}`;
  const { status, body } = await getJson(url);

  let result;
  if (status === 404) {
    result = { total: 0, cards: [] };
  } else if (status >= 400) {
    throw new Error(`Scryfall rejected the search "${query}": ${body.details ?? status}`);
  } else {
    result = { total: body.total_cards, cards: body.data.map(trimCard) };
  }
  memoryCache.set(query, result);
  writeStorage(query, result);
  return result;
}

/** Number of cards matching a query (uses the same cache as search). */
export async function count(query) {
  return (await search(query)).total;
}
