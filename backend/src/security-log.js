/**
 * Structured security events (OWASP A09): one JSON object per line on stdout, e.g.
 *   docker compose logs backend | grep '"type":"security"'
 * JSON encoding also neutralises log injection: a newline typed into a form field stays an
 * escaped "\n" inside the string and can never start a forged log line. Never pass
 * passwords or session identifiers in `details`.
 */
export function securityEvent(req, event, details = {}) {
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      type: "security",
      event,
      ip: req.ip,
      method: req.method,
      path: req.originalUrl?.slice(0, 200),
      user: req.session?.userId || null,
      ...details,
    }),
  );
}
