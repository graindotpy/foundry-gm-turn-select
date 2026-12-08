import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../module.json", import.meta.url)));

test("module.json keeps the installed id and has the Grainserver title and release URLs", () => {
  // The id must stay gm-turn-select: worlds store this module's settings under it.
  assert.equal(manifest.id, "gm-turn-select");
  assert.equal(manifest.title, "[Grainserver] GM Turn Select");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  for (const f of [...manifest.esmodules, ...(manifest.styles ?? [])]) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  assert.equal(manifest.url, "https://github.com/graindotpy/foundry-gm-turn-select");
  assert.equal(manifest.manifest, "https://github.com/graindotpy/foundry-gm-turn-select/releases/latest/download/module.json");
  assert.match(manifest.download, /\/gm-turn-select\.zip$/);
});

test("the script loads and registers its Foundry hooks", async () => {
  const once = [], on = [], settings = [];
  globalThis.Hooks = { once: (name) => once.push(name), on: (name) => on.push(name) };
  globalThis.game = { settings: { register: (ns, key) => settings.push(`${ns}.${key}`) } };
  globalThis.foundry = { applications: { api: { ApplicationV2: class {} } }, utils: {} };
  await import("../scripts/gm-turn-select.mjs");
  assert.deepEqual(once.sort(), [].sort());
  assert.deepEqual(on.sort(), ["updateCombat"].sort());
});
