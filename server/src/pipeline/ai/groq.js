import { loadConfig } from "../../config/yaml.js";

export class AIError extends Error {
  constructor(message) {
    super(message);
    this.name = "AIError";
  }
}

export class RateLimited extends AIError {
  constructor(message) {
    super(message);
    this.name = "RateLimited";
  }
}

const MAX_RETRY_AFTER = 60;
const URL = "https://api.groq.com/openai/v1/chat/completions";
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class GroqProvider {
  name = "groq";

  constructor(opts = {}) {
    const cfg = loadConfig("settings").ai ?? {};
    this.model = opts.model ?? cfg.groq_model ?? "openai/gpt-oss-120b";
    this.retries = opts.retries ?? cfg.max_retries ?? 3;
    this.maxTokens = opts.maxTokens ?? cfg.max_output_tokens ?? 2048;
    this.effort = opts.effort ?? cfg.reasoning_effort ?? "low";
    const key = opts.apiKey ?? process.env.GROQ_API_KEY;
    if (!key) throw new AIError("GROQ_API_KEY is not set");
    this._key = key;
    this._fetch = opts.fetchImpl ?? fetch;
    this._sleep = opts.sleep ?? defaultSleep;
  }

  async complete(system, user, { jsonMode = false } = {}) {
    const body = {
      model: this.model,
      temperature: 0.2,
      max_tokens: this.maxTokens,
      reasoning_effort: this.effort,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    };
    if (jsonMode) body.response_format = { type: "json_object" };

    let lastStatus = 0;
    for (let attempt = 0; attempt < this.retries; attempt++) {
      const resp = await this._fetch(URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this._key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      lastStatus = resp.status;
      if (resp.status === 429 || resp.status === 500 || resp.status === 502 || resp.status === 503) {
        const retryHeader = resp.headers.get("retry-after");
        const wait = retryHeader ? Number(retryHeader) : 2 ** (attempt + 1);
        if (wait > MAX_RETRY_AFTER) {
          throw new RateLimited(`groq HTTP ${resp.status}: asked to wait ${Math.round(wait)}s`);
        }
        console.warn(`groq ${resp.status}, retrying in ${wait.toFixed(1)}s`);
        await this._sleep(wait * 1000);
        continue;
      }
      if (resp.status >= 400) {
        const txt = await resp.text().catch(() => "");
        throw new AIError(`groq HTTP ${resp.status}: ${txt.slice(0, 200)}`);
      }
      try {
        const data = await resp.json();
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== "string") throw new Error("missing content");
        return content;
      } catch (err) {
        throw new AIError(`groq: unexpected response shape: ${err.message}`);
      }
    }
    if (lastStatus === 429) {
      throw new RateLimited(`groq: rate limited after ${this.retries} tries`);
    }
    throw new AIError(`groq: still failing after ${this.retries} tries (HTTP ${lastStatus})`);
  }
}

export function getProvider(name) {
  const cfg = loadConfig("settings").ai ?? {};
  const chosen = name ?? cfg.batch_provider ?? "groq";
  if (chosen === "groq") return new GroqProvider();
  throw new AIError(`unknown AI provider: ${chosen}`);
}
