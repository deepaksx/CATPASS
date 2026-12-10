/**
 * CAT PASS question API (Cloudflare Worker).
 *
 * Holds the Gemini key server-side so it never ships in the browser bundle.
 * The client sends only { subTestId, difficulty, count }; the prompt is built here,
 * so this endpoint cannot be used as a general-purpose Gemini proxy.
 *
 * Secrets / vars:
 *   GEMINI_API_KEY   (secret)  wrangler secret put GEMINI_API_KEY
 *   ALLOWED_ORIGINS  (var)     comma-separated, e.g. https://deepaksx.github.io,http://localhost:5173
 */
import type { Difficulty, SubTestId } from '../../src/lib/types';
import {
  getTextQuestionPrompt,
  getFigureClassificationPrompt,
  getFigureMatrixPrompt,
  getFigureAnalysisPrompt,
  getFigureRecognitionPrompt,
} from '../../src/services/prompts';

interface Env {
  GEMINI_API_KEY: string;
  ALLOWED_ORIGINS: string;
}

const MODEL = 'gemini-2.5-flash';
const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];
const TEXT_SUB_TESTS = ['verbal-classification', 'verbal-analogies', 'number-analogies', 'number-series'];

function buildPrompt(subTestId: string, difficulty: Difficulty, count: number): string | null {
  if (TEXT_SUB_TESTS.includes(subTestId)) return getTextQuestionPrompt(subTestId as SubTestId, difficulty, count);
  switch (subTestId) {
    case 'figure-classification': return getFigureClassificationPrompt(difficulty, count);
    case 'figure-matrices': return getFigureMatrixPrompt(difficulty, count);
    case 'figure-analysis': return getFigureAnalysisPrompt(difficulty, count);
    case 'figure-recognition': return getFigureRecognitionPrompt(difficulty, count);
    default: return null;
  }
}

function cors(origin: string | null, env: Env): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin');
    const ch = cors(origin, env);
    const url = new URL(req.url);

    if (req.method === 'OPTIONS') return new Response(null, { status: Object.keys(ch).length ? 204 : 403, headers: ch });
    if (url.pathname !== '/generate' || req.method !== 'POST') return json({ error: 'not found' }, 404, ch);
    // Browsers from other sites are refused. (Non-browser clients can fake Origin, which is why
    // the endpoint only accepts the app's own question types instead of free-form prompts.)
    if (!Object.keys(ch).length) return json({ error: 'origin not allowed' }, 403, {});

    let body: { subTestId?: unknown; difficulty?: unknown; count?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: 'invalid JSON' }, 400, ch);
    }
    const difficulty = body.difficulty as Difficulty;
    const count = Math.min(5, Math.max(1, Number(body.count) || 3));
    if (typeof body.subTestId !== 'string' || !DIFFICULTIES.includes(difficulty)) {
      return json({ error: 'invalid subTestId or difficulty' }, 400, ch);
    }
    const prompt = buildPrompt(body.subTestId, difficulty, count);
    if (!prompt) return json({ error: 'unknown subTestId' }, 400, ch);

    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.9 },
      }),
    });
    if (r.status === 429) return json({ error: 'rate_limited' }, 429, ch);
    if (!r.ok) return json({ error: 'upstream_error', status: r.status }, 502, ch);

    const data = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
    if (!text) return json({ error: 'empty_response' }, 502, ch);
    return json({ text }, 200, ch);
  },
};
