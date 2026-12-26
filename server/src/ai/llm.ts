// One small client for any OpenAI-compatible API (Groq, Gemini, OpenRouter).
// It never throws: callers get null and use their non-AI fallback.
import type { Config } from '../config.js';
import { RateLimiter } from '../ratelimit.js';

export interface LlmRequest {
  system: string;
  user: string;
  /** "low" work (commentary) may only use part of the quota, so chat and questions are not starved. */
  priority: 'high' | 'low';
  timeoutMs?: number;
  maxTokens?: number;
}

export type Llm = (request: LlmRequest) => Promise<string | null>;

export function createLlm(config: Config): Llm {
  if (!config.llmApiKey || !config.llmModel) return async () => null;

  const total = new RateLimiter(config.llmPerMinute, 60_000);
  const background = new RateLimiter(Math.floor(config.llmPerMinute * 0.6), 60_000);

  return async ({ system, user, priority, timeoutMs = 4000, maxTokens = 400 }) => {
    if (priority === 'low' && background.hit('llm')) return null;
    if (total.hit('llm')) return null;
    try {
      const response = await fetch(`${config.llmBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.llmApiKey}` },
        body: JSON.stringify({
          model: config.llmModel,
          temperature: 0.4,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        console.warn(`LLM request failed with status ${response.status}`);
        return null;
      }
      const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
      return body.choices?.[0]?.message?.content?.trim() || null;
    } catch (error) {
      console.warn('LLM request failed:', (error as Error).message);
      return null;
    }
  };
}
