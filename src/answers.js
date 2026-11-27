// Comparing what the student typed with what the code really prints.

/**
 * Options on a question:
 *   ignoreCase:   true -> "Hello" matches "hello"
 *   ignoreSpaces: true -> "[1,2]" matches "[1, 2]"
 *   accept:       ["other", "answers"] also count as correct
 */
export function normalize(text, q = {}) {
  let lines = String(text ?? '').replace(/\r\n?/g, '\n').trim().split('\n').map((l) => l.trimEnd());
  if (q.ignoreSpaces) lines = lines.map((l) => l.replace(/\s+/g, ''));
  let out = lines.join('\n');
  if (q.ignoreCase) out = out.toLowerCase();
  return out;
}

export function isCorrect(input, expected, q = {}) {
  const typed = normalize(input, q);
  if (!typed) return false;
  return [expected, ...(q.accept || [])].some((e) => e != null && normalize(e, q) === typed);
}

export function hintsOf(q) {
  if (Array.isArray(q.hints)) return q.hints;
  return q.hint ? [q.hint] : [];
}
