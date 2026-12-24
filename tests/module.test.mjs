import { test, beforeEach, mock } from "node:test";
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

test("one release serves both Foundry v13 and v14", () => {
  // Adam's live game may still be on v13 when this updates, so v13 must stay supported.
  assert.equal(manifest.compatibility.minimum, "13");
  assert.equal(manifest.compatibility.maximum, "14");
});

// The hook, run against stand-ins for Foundry's globals.
const once = [], on = {};
globalThis.Hooks = { once: name => once.push(name), on: (name, fn) => { on[name] = fn; } };
await import("../scripts/gm-turn-select.mjs");

test("the script only listens for combat updates", () => {
  assert.deepEqual(once, []);
  assert.deepEqual(Object.keys(on), ["updateCombat"]);
});

const scene = { id: "s1" };
const makeToken = () => ({ destroyed: false, calls: [], control(options) { this.calls.push(options); return true; } });
const makeCombat = (token, extra = {}) => ({ started: true, active: true, scene, combatant: { token: { object: token } }, ...extra });
/** Fire updateCombat and let the module's short wait pass. */
const update = (combat, changed = { turn: 1 }) => { on.updateCombat(combat, changed); mock.timers.tick(100); };

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.game = { user: { isGM: true } };
  globalThis.canvas = { scene };
});

test("a new turn or round selects the combatant's token and releases the others", () => {
  for (const changed of [{ turn: 1 }, { round: 2 }, { round: 1, turn: 0 }]) {
    const token = makeToken();
    update(makeCombat(token), changed);
    assert.deepEqual(token.calls, [{ releaseOthers: true }], JSON.stringify(changed));
  }
});

test("an encounter not linked to a scene works too", () => {
  const token = makeToken();
  update(makeCombat(token, { scene: null }));
  assert.equal(token.calls.length, 1);
});

test("players' selections are never changed", () => {
  game.user.isGM = false;
  const token = makeToken();
  update(makeCombat(token));
  assert.equal(token.calls.length, 0);
});

test("nothing happens for other updates, other scenes, or encounters that aren't running", () => {
  const cases = {
    "not a turn change": [{}, { active: true }],
    "encounter on another scene": [{ scene: { id: "s2" } }],
    "encounter not started": [{ started: false }],
    "encounter not active": [{ active: false }]
  };
  for (const [name, [extra, changed]] of Object.entries(cases)) {
    const token = makeToken();
    update(makeCombat(token, extra), changed);
    assert.equal(token.calls.length, 0, name);
  }
});

test("a turn with no token on the canvas is skipped without an error", () => {
  update(makeCombat(null));
  update(makeCombat(null, { combatant: { token: null } }));
  update(makeCombat(null, { combatant: null }));
});

test("skipping quickly through turns only selects the last one", () => {
  const first = makeToken(), second = makeToken();
  const combat = makeCombat(first);
  on.updateCombat(combat, { turn: 1 });
  combat.combatant = { token: { object: second } };
  on.updateCombat(combat, { turn: 2 });
  mock.timers.tick(100);
  assert.equal(first.calls.length, 0);
  assert.equal(second.calls.length, 1);
});

test("a token removed during the wait is left alone", () => {
  const token = makeToken();
  on.updateCombat(makeCombat(token), { turn: 1 });
  token.destroyed = true;
  mock.timers.tick(100);
  assert.equal(token.calls.length, 0);
});
