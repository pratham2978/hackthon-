import robotsParser from "robots-parser";
import { loadConfig } from "../../config/yaml.js";

const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

export class RobotsDisallowed extends Error {
  constructor(url) {
    super(`Disallowed by robots.txt: ${url}`);
    this.name = "RobotsDisallowed";
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Polite HTTP client:
 * - clear User-Agent
 * - robots.txt checked once per origin via robots-parser
 * - minIntervalSeconds per host (~1 req/s)
 * - exponential backoff retries on 429 / 5xx / transport errors
 */
export class PoliteClient {
  constructor(opts = {}) {
    const httpCfg = loadConfig("settings").http ?? {};
    this.userAgent =
      opts.userAgent ?? httpCfg.user_agent ?? "HackRadarBot/0.1 (+https://github.com/debuuuuuu/hackradar)";
    this.minIntervalMs =
      ((opts.minInterval ?? httpCfg.min_interval_seconds ?? 1.0) * 1000);
    this.maxRetries = opts.maxRetries ?? httpCfg.max_retries ?? 3;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleepImpl = opts.sleep ?? defaultSleep;
    this.nowImpl = opts.now ?? Date.now;
    this._lastRequest = new Map();
    this._robots = new Map();
  }

  async get(url, options = {}) {
    if (!(await this._allowed(url))) {
      throw new RobotsDisallowed(url);
    }
    return this._request(url, { ...options, checkStatus: true });
  }

  async getJson(url, options = {}) {
    const resp = await this.get(url, options);
    return resp.json();
  }

  async _allowed(url) {
    const u = new URL(url);
    const origin = u.origin;
    if (!this._robots.has(origin)) {
      const robotsUrl = `${origin}/robots.txt`;
      const resp = await this._request(robotsUrl, { checkStatus: false });
      if (resp.status >= 400) {
        this._robots.set(origin, null);
      } else {
        const txt = await resp.text();
        this._robots.set(origin, robotsParser(robotsUrl, txt));
      }
    }
    const parser = this._robots.get(origin);
    if (!parser) return true;
    const allowed = parser.isAllowed(url, this.userAgent);
    return allowed !== false;
  }

  async _request(url, { checkStatus = true, params, headers = {} } = {}) {
    const target = new URL(url);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) target.searchParams.set(k, String(v));
      }
    }
    const finalUrl = target.toString();
    const host = target.host;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const last = this._lastRequest.get(host) ?? 0;
      const wait = last + this.minIntervalMs - this.nowImpl();
      if (wait > 0) await this.sleepImpl(wait);
      this._lastRequest.set(host, this.nowImpl());

      let resp;
      try {
        resp = await this.fetchImpl(finalUrl, {
          headers: { "User-Agent": this.userAgent, ...headers },
          redirect: "follow",
          signal: AbortSignal.timeout(30_000),
        });
      } catch (err) {
        if (attempt === this.maxRetries) throw err;
        console.warn(`GET ${finalUrl} failed (${err.message}), retrying`);
        await this.sleepImpl(this.minIntervalMs * 2 ** attempt);
        continue;
      }

      if (!RETRY_STATUSES.has(resp.status) || attempt === this.maxRetries) {
        if (checkStatus && !resp.ok) {
          const error = new Error(`HTTP ${resp.status} for ${finalUrl}`);
          error.status = resp.status;
          throw error;
        }
        return resp;
      }
      console.warn(`GET ${finalUrl} -> ${resp.status}, retrying`);
      await this.sleepImpl(this.minIntervalMs * 2 ** attempt);
    }
    throw new Error("unreachable");
  }
}
