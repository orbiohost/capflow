// One line per MCP call, and one per request turned away before it reached a tool, so a failure an
// AI app reports can be found in the log. Never the user's words: argument names, not their values,
// and errors without what they quote. Never tokens.
import { hit } from '../rate-limit.js';

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
/** An error message without the values it quotes. */
export const withoutValues = (message) => clean(String(message ?? '').replace(/"[\s\S]*"/g, '"…"').replace(/https?:\/\/\S+/g, '<url>'), 200);

export function logCall({ request, tool, known, app, project, args, ok, status, error, ms }) {
  console.log(`mcp: ${JSON.stringify({
    request, tool: known ? tool : 'unknown', app: clean(app, 40), project: project || undefined, args: Object.keys(args).slice(0, 30).map((k) => clean(k, 30)),
    ok, status, error: error ? withoutValues(error) : undefined, ms,
  })}`);
}

/** Anyone can send a bad request, so these lines are capped. */
export function logRefused(req, request, { status, reason }) {
  if (!hit('mcp-refused-log', 120, 60_000)) return;
  console.warn(`mcp refused: ${JSON.stringify({
    request, status, reason: withoutValues(reason), method: req.method, type: clean(req.get('content-type'), 60) || undefined, length: clean(req.get('content-length'), 12) || undefined,
    protocol: clean(req.get('mcp-protocol-version'), 20) || undefined, signed: !!req.get('authorization'), agent: clean(req.get('user-agent'), 80) || undefined,
  })}`);
}
