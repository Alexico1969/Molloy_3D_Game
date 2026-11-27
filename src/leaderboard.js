// Shared leaderboard, stored in the MySQL database on the game's own web host.
// The game talks to api/leaderboard.php (in public/api/), which talks to the database. The database
// password lives only on the server, in api/config.php. See PUBLISHING.md for the one-time setup.
//
// The PHP script only runs on the web server, so during `npm run dev` the leaderboard shows
// "could not load"; everything else works locally.
const API_URL = `${import.meta.env.BASE_URL}api/leaderboard.php`;
const TIMEOUT_MS = 8000;

async function request(options = {}, query = '') {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(API_URL + query, { ...options, signal: ctrl.signal, cache: 'no-store' });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON, e.g. PHP not running */ }
    if (!res.ok || data === null) throw new Error(`Leaderboard ${res.status}: ${data?.error || text.slice(0, 200)}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Saves one finished (or given-up) run. */
export function submitScore({ name, roomsCompleted, totalRooms, totalMs, finished }) {
  return request({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: String(name).trim().slice(0, 24),
      rooms_completed: roomsCompleted,
      total_rooms: totalRooms,
      total_ms: Math.max(0, Math.round(totalMs)),
      finished,
    }),
  });
}

/**
 * Top players: each name once with their best run, ranked by rooms completed (most first),
 * then by total time on those rooms (fastest first).
 */
export function fetchLeaderboard(limit = 15) {
  return request({}, `?limit=${limit}`);
}
