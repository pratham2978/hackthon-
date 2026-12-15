import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = path.resolve(__dirname, "../../../config");

const cache = new Map();

/** Loads `<root>/config/<name>.yaml` and caches the parsed object. */
export function loadConfig(name) {
  if (!cache.has(name)) {
    const filePath = path.join(CONFIG_DIR, `${name}.yaml`);
    const raw = fs.readFileSync(filePath, "utf8");
    cache.set(name, yaml.load(raw) ?? {});
  }
  return cache.get(name);
}

/** Clears cached YAML configs (useful in tests). */
export function clearConfigCache() {
  cache.clear();
}
