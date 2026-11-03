/** Redaction rules shared by source snippets, evidence projection and the detail brief. */

/**
 * `name = value` / `name: value` assignment whose value is a credential. Only the value is
 * matched, so `token=[redacted]&page=2` keeps the status code and query tail. The key may be
 * wrapped in escaped quotes, as JSON-encoded log lines emit it: `{\"password\":\"a b\"}`.
 */
const SECRET_VALUE_ASSIGNMENT =
  /((?:password|passwd|pwd|secret(?:[_-]?key)?|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?\\?["']?\s*[:=]\s*)(\[redacted\]|\\"(?:[^"\\]|\\.){0,8192}?\\"(?=[,;&)\]}\s]|$)|"(?:[^"\\]|\\.){0,8192}"|'(?:[^'\\]|\\.){0,8192}'|[^\s,;&)\]}]+)/gi;

/** Source snippets only: a Java value can continue past a separator, so eat to the line end. */
const SOURCE_ASSIGNMENT_TO_LINE_END =
  /((?:password|passwd|pwd|secret(?:[_-]?key)?|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?["']?\s*[:=]\s*)[^\r\n]*/gi;

/**
 * Redact credentials that appear inside free text: log lines, reports, model prose.
 * This runs on the event loop over raw evidence, so every scan is bounded: a very long
 * single-line log must not stall the agent. A quoted value over 8 KB falls back to the
 * unquoted rule and stops at the first separator.
 */
export function redactSecretsInText(text: string): string {
  return text
    .replace(/((?:password|passwd|pwd|secret(?:[_-]?key)?|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?["']?\s*[:=]\s*)"""([\s\S]{0,8192}?)"""/gi,
      (_match, prefix: string, body: string) => `${prefix}[redacted]${'\n'.repeat(body.split('\n').length - 1)}`)
    .replace(/(\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s/:@"']*:)[^\s@"']*(@)/gi, '$1[redacted]$2')
    .replace(/(\bBearer\s+)[^\s"',;)]+/gi, '$1[redacted]')
    .replace(/(\bAuthorization["']?\s*[:,=]\s*["']?)(?:Basic\s+|Bearer\s+)?[^"'\r\n,)]+/gi, '$1[redacted]')
    .replace(SECRET_VALUE_ASSIGNMENT, '$1[redacted]');
}

/** Source snippets only: run after `redactSecretsInText` to also drop the rest of the line. */
export function redactSourceAssignmentsToLineEnd(text: string): string {
  return text.replace(SOURCE_ASSIGNMENT_TO_LINE_END, '$1[redacted]');
}
