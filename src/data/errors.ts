/**
 * Turn a raw fetch or parse error into words a pilot can act on. Browsers
 * report a dropped connection as "Failed to fetch" (Chrome), "Load failed"
 * (Safari) or "NetworkError…" (Firefox); a maintenance page sent in place of
 * JSON shows up as "Unexpected token '<'". The HTTP status is kept so a
 * report to the admin still has it.
 */
export function plainError(e: unknown, online: boolean = typeof navigator === 'undefined' ? true : navigator.onLine): string {
  const raw = String((e as Error)?.message ?? e ?? '').trim();
  if (!raw) return 'unknown problem';
  if (/failed to fetch|load failed|networkerror|network error|network request failed/i.test(raw)) {
    return online ? 'could not reach the server' : 'no connection';
  }
  if ((e as Error)?.name === 'TimeoutError' || /timed? ?out/i.test(raw)) return 'the server took too long to answer';
  if (/unexpected token|not valid json|json\.parse|unexpected end of json|unexpected character/i.test(raw)) {
    return 'the server sent a page the app could not read (it may be down for maintenance)';
  }
  const http = raw.match(/^(.*?)\s*:?\s*HTTP (\d{3})\b(?:\s+from\s+(\S+))?/);
  if (http) {
    const code = Number(http[2]);
    const what =
      code === 404 ? 'file not found on the server' :
      code === 429 ? 'too many requests, try again in a minute' :
      code === 401 || code === 403 ? 'the server refused the request' :
      code >= 500 ? 'the server had a problem' :
      'the server answered with an error';
    const prefix = (http[1].trim() || http[3] || '').trim();
    return `${prefix ? `${prefix}: ` : ''}${what} (HTTP ${code})`;
  }
  return raw;
}
