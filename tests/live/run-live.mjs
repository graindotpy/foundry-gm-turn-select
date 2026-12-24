/**
 * Live test of [Grainserver] GM Turn Select on a private Foundry instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test). Needs no LegendKeeper access. Runs on Foundry v13 and v14: the
 * scene level checks need v14 and are skipped on v13.
 *
 *   node tests/live/run-live.mjs [instance=gt1]
 *
 * Creates the instance on first use (a copy of the test world, with the FoundryKeeper module removed so nothing
 * talks to LegendKeeper), links this checkout in as the gm-turn-select module, holds the instance's test lock,
 * runs a combat in a headless Chrome as GM user claude2 with a player logged in beside it, then stops the server.
 *
 * Env: FK_LIVE_HOME, FK_LIVE_TOOL (default <FK_LIVE_HOME>/repo/tools/live/fk-live.mjs), FOUNDRY_USER (default claude2),
 *      HEADED=1, KEEP_UP=1 (leave the server running),
 *      SHOTS (screenshot folder, default <FK_LIVE_HOME>/gm-turn-select-shots).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test"));
const FK = resolve(process.env.FK_LIVE_TOOL ?? join(HOME, "repo/tools/live/fk-live.mjs"));
const NAME = process.argv[2] ?? "gt1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "gm-turn-select-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const PLAYER = "GT Player";
const MOD = "gm-turn-select";
const win = process.platform === "win32";

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: process.env });
  if (r.status !== 0) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
function link(target, at) {
  try { if (lstatSync(at)) rmSync(at, { recursive: false, force: true }); } catch {}
  symlinkSync(resolve(target), at, win ? "junction" : "dir");
}

// 1. Instance: create once, swap FoundryKeeper out for this module.
if ( !existsSync(join(INST, "instance.json")) ) fk("init", NAME);
const fkLink = join(INST, "Data/modules/foundrykeeper");
try { if (lstatSync(fkLink)) rmSync(fkLink, { recursive: false, force: true }); } catch {}
link(MODULE_DIR, join(INST, "Data/modules", MOD));
const meta = JSON.parse(readFileSync(join(INST, "instance.json"), "utf8"));
const URL_ = `http://127.0.0.1:${meta.port}`;

// 2. Lock (same format as fk-live, so `fk-live down` and the idle timer respect it).
const lockFile = join(INST, "test.lock");
const lockText = () => `gm turn select live test pid ${process.pid} ${new Date().toISOString()}\n`;
try { writeFileSync(lockFile, lockText(), { flag: "wx" }); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, lockText());
}
let cleaned = false;
const cleanUp = () => {
  if ( cleaned ) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if ( process.env.KEEP_UP ) { console.log("KEEP_UP set: server left running (stop with fk-live down)"); return; }
  try { fk("stop", NAME); } catch (e) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

// 3. Run.
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
};

let browser;
try {
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED,
    args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const errors = [];
  let spellListErrors = 0;
  let phase = "login";
  const session = async who => {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    // Instances that share one dnd5e folder can't all open its compendiums at once. In the ones that can't, dnd5e throws
    // one of these per spell list at load. That says nothing about this module, so count them apart.
    page.on("pageerror", e => {
      if ( /could not be found to register as spell list/.test(e.message) ) spellListErrors++;
      else errors.push(`[${who}, ${phase}] ${e.stack ?? e}`);
    });
    page.on("console", m => { if ( (m.type() === "error") && m.text().includes(MOD) ) errors.push(`[${who}, ${phase}] ${m.text()}`); });
    return page;
  };
  const login = async (page, who) => {
    await page.goto(`${URL_}/join`);
    await page.selectOption('select[name="userid"], select[name="userId"]', { label: who });
    await page.click('button[name="join"]');
    await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  };
  const page = await session("GM");
  await login(page, USER);

  const needsReload = await page.evaluate(async MOD => {
    const conf = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    const want = { [MOD]: true, foundrykeeper: false };
    if ( Object.entries(want).every(([k, v]) => !!conf[k] === v) ) return false;
    await game.settings.set("core", "moduleConfiguration", { ...conf, ...want });
    return true;
  }, MOD);
  if ( needsReload ) { await page.waitForTimeout(1000); await login(page, USER); }

  const versions = await page.evaluate(MOD => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return { foundry: game.version, generation: game.release.generation, dnd5e: game.system.version,
      active: game.modules.get(MOD)?.active, title: game.modules.get(MOD)?.title,
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "none",
      modules: game.modules.filter(m => m.active).map(m => m.id) };
  }, MOD);
  console.log("versions", JSON.stringify(versions));
  check("module active", !!versions.active);
  check("title has the [Grainserver] prefix", versions.title === "[Grainserver] GM Turn Select", versions.title);
  check("Chrome is using the graphics card", !/SwiftShader|llvmpipe|Basic Render|none/i.test(versions.renderer), versions.renderer);
  const hasLevels = versions.generation >= 14;

  // Fixture: a scene with four monsters (one hidden) and a player's hero, and a second scene with one monster.
  phase = "fixture";
  // Foundry refuses to change scene while it's still drawing one, so wait for that and ask until it's done. With no scene
  // open (after deleting the viewed one, or logging in to a world with none active) canvas.ready stays false.
  const idle = p => p.waitForFunction(() => !canvas.loading, null, { timeout: 60000 });
  const clean = () => page.evaluate(async PLAYER => {
    for ( const c of game.combats.filter(c => c.getFlag("world", "gtTest")) ) await c.delete();
    for ( const s of game.scenes.filter(s => s.name.startsWith("GT ")) ) await s.delete();
    for ( const a of game.actors.filter(a => a.name.startsWith("GT ")) ) await a.delete();
    for ( const u of game.users.filter(u => u.name === PLAYER) ) await u.delete();
  }, PLAYER);
  await idle(page);
  await clean();
  await idle(page);
  await page.evaluate(async ({ PLAYER, hasLevels }) => {
    const player = await User.create({ name: PLAYER, role: CONST.USER_ROLES.PLAYER });
    const img = "icons/svg/mystery-man.svg";
    const monster = await Actor.create({ name: "GT Monster", type: "npc", img });
    const hero = await Actor.create({ name: "GT Hero", type: "npc", img, ownership: { [player.id]: 3 } });
    // active: false, or Foundry activates the first scene by itself in a world with none active, and draws it meanwhile.
    const other = await Scene.create({ name: "GT Other Scene", active: false, width: 1000, height: 1000, grid: { size: 100 } });
    const scene = await Scene.create({ name: "GT Scene", active: false, width: 2000, height: 1400, grid: { size: 100 }, tokenVision: false,
      ownership: { default: 2 } });
    const tok = (actor, name, x, extra = {}) => ({ ...actor.prototypeToken.toObject(), actorId: actor.id, name, x, y: 500, ...extra });
    await other.createEmbeddedDocuments("Token", [tok(monster, "GT Elsewhere", 300)]);
    await scene.createEmbeddedDocuments("Token", [
      tok(monster, "GT A", 300), tok(monster, "GT B", 500), tok(monster, "GT Hidden", 700, { hidden: true }),
      tok(hero, "GT Hero", 900), tok(hero, "GT Hero Pet", 1100)
    ]);
    if ( hasLevels ) {
      const [upper] = await scene.createEmbeddedDocuments("Level", [{ name: "GT Upstairs", elevation: { bottom: 20, top: 40 } }]);
      await scene.createEmbeddedDocuments("Token", [tok(monster, "GT Upstairs", 1300, { level: upper.id, elevation: 20 })]);
    }
    await scene.activate();
  }, { PLAYER, hasLevels });
  const onScene = (p, name) => p.waitForFunction(name => {
    if ( !canvas.ready || canvas.loading ) return false;
    if ( canvas.scene?.name === name ) return true;
    game.scenes.getName(name)?.view();
    return false;
  }, name, { timeout: 60000, polling: 500 });
  await onScene(page, "GT Scene");

  const playerPage = await session("player");
  await login(playerPage, PLAYER);
  await onScene(playerPage, "GT Scene");

  await page.evaluate(() => {
    const byName = (scene, name) => scene.tokens.find(t => t.name === name);
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    window.gt = {
      sleep,
      // Give the module time to act, then wait for any scene or level it's drawing.
      settle: async () => {
        await sleep(700);
        while ( canvas.loading || !canvas.ready ) await sleep(100);
        await sleep(400);
      },
      scene: () => game.scenes.getName("GT Scene"),
      select: (...names) => { canvas.tokens.releaseAll(); for ( const n of names ) byName(canvas.scene, n).object.control({ releaseOthers: false }); },
      selected: () => canvas.tokens.controlled.map(t => t.name).sort(),
      // Combatants take their turns in the order given.
      combat: async (names, { linked = true, elsewhere = [] } = {}) => {
        const scene = gt.scene();
        const combat = await Combat.create({ scene: linked ? scene.id : null, active: true, flags: { world: { gtTest: true } } });
        const rows = [...names.map(n => [scene, n]), ...elsewhere.map(n => [game.scenes.getName("GT Other Scene"), n])];
        const create = rows.map(([s, n], i) => {
          const t = byName(s, n);
          return { tokenId: t?.id ?? null, sceneId: t ? s.id : null, actorId: t?.actorId ?? game.actors.getName("GT Monster").id, name: n, hidden: !!t?.hidden, initiative: 30 - i };
        });
        await combat.createEmbeddedDocuments("Combatant", create);
        await combat.activate();
        gt.current = combat;
      },
      // Do something to the encounter, wait for the module and any level change, and say who is up and who is selected.
      act: async fn => {
        await gt.current[fn]();
        await gt.settle();
        return { turn: gt.current.combatant?.name, round: gt.current.round, selected: gt.selected() };
      },
      end: async () => { await gt.current.delete(); await sleep(200); }
    };
  });
  const act = fn => page.evaluate(fn => gt.act(fn), fn);
  const isOnly = (r, name) => (r.turn === name) && (r.selected.length === 1) && (r.selected[0] === name);

  phase = "turns";
  await page.evaluate(async () => { await gt.combat(["GT A", "GT B", "GT Hidden", "GT Hero"]); gt.select("GT B", "GT Hero"); });
  const before = await page.evaluate(() => gt.selected());
  check("setting up an encounter doesn't touch the selection", before.join() === "GT B,GT Hero", before.join(", "));
  await playerPage.evaluate(() => canvas.tokens.placeables.find(t => t.name === "GT Hero Pet").control({ releaseOthers: true }));
  const r1 = await act("startCombat");
  check("starting combat selects the first creature and drops the old selection", isOnly(r1, "GT A"), JSON.stringify(r1));
  await page.screenshot({ path: join(SHOTS, `v${versions.generation}-1-first-turn.png`) });
  const r2 = await act("nextTurn");
  check("next turn selects the next creature", isOnly(r2, "GT B"), JSON.stringify(r2));
  await page.screenshot({ path: join(SHOTS, `v${versions.generation}-2-next-turn.png`) });
  const r3 = await act("previousTurn");
  check("previous turn goes back", isOnly(r3, "GT A"), JSON.stringify(r3));
  await act("nextTurn");
  const r4 = await act("nextTurn");
  check("a hidden creature is selected too", isOnly(r4, "GT Hidden"), JSON.stringify(r4));
  const r5 = await act("nextTurn");
  check("a player's character is selected for the GM too", isOnly(r5, "GT Hero"), JSON.stringify(r5));
  const r6 = await act("nextTurn");
  check("the first turn of a new round selects the first creature", isOnly(r6, "GT A") && r6.round === 2, JSON.stringify(r6));
  const r7 = await act("nextRound");
  check("skipping a whole round keeps the current creature selected", r7.round === 3 && isOnly(r7, "GT A"), JSON.stringify(r7));
  await page.evaluate(() => gt.select("GT Hero"));
  await page.click('#combat [data-action="nextTurn"], #sidebar [data-action="nextTurn"]', { timeout: 3000 }).catch(async () => {
    await page.evaluate(async () => { ui.sidebar.changeTab("combat", "primary"); ui.sidebar.expand(); await gt.sleep(600); });
    await page.click('#combat [data-action="nextTurn"]');
  });
  await page.waitForTimeout(700);
  const r8 = await page.evaluate(() => ({ turn: gt.current.combatant?.name, selected: gt.selected() }));
  check("the tracker's own Next Turn button does the same", isOnly(r8, "GT B"), JSON.stringify(r8));

  phase = "quick";
  const quick = await page.evaluate(async () => {
    await gt.current.nextTurn(); await gt.current.nextTurn(); await gt.current.nextTurn();
    await gt.sleep(700);
    return { turn: gt.current.combatant?.name, selected: gt.selected() };
  });
  check("clicking through three turns quickly ends on the right creature", isOnly(quick, "GT A"), JSON.stringify(quick));

  phase = "leave alone";
  const other = await page.evaluate(async () => {
    gt.select("GT Hero");
    await gt.current.update({ "flags.world.gtPoke": Date.now() }); // updateCombat, but not a turn or round change
    await gt.sleep(400);
    return gt.selected();
  });
  check("an encounter change that isn't a turn change leaves the selection alone", other.join() === "GT Hero", other.join(", "));
  const playerSel = await playerPage.evaluate(() => ({ gm: game.user.isGM, round: game.combats.find(c => c.getFlag("world", "gtTest"))?.round, selected: canvas.tokens.controlled.map(t => t.name) }));
  check("the player saw the turns change but kept their own selection", !playerSel.gm && playerSel.round >= 3 && playerSel.selected.join() === "GT Hero Pet", JSON.stringify(playerSel));
  const away = await page.evaluate(async () => {
    await game.scenes.getName("GT Other Scene").view();
    canvas.tokens.placeables[0].control({ releaseOthers: true });
    await gt.current.nextTurn();
    await gt.settle();
    const out = { scene: canvas.scene.name, selected: gt.selected() };
    await gt.scene().view();
    return out;
  });
  check("looking at another scene: the view and selection stay put", away.scene === "GT Other Scene" && away.selected.join() === "GT Elsewhere", JSON.stringify(away));
  await onScene(page, "GT Scene");
  await page.evaluate(() => gt.end());

  phase = "unlinked";
  await page.evaluate(async () => { await gt.combat(["GT A", "No Token", "GT B"], { linked: false, elsewhere: ["GT Elsewhere"] }); });
  const u1 = await act("startCombat");
  check("an encounter not linked to a scene works", isOnly(u1, "GT A"), JSON.stringify(u1));
  const u2 = await act("nextTurn");
  check("a combatant with no token leaves the selection alone", u2.turn === "No Token" && u2.selected.join() === "GT A", JSON.stringify(u2));
  const u3 = await act("nextTurn");
  check("and the next one with a token is selected", isOnly(u3, "GT B"), JSON.stringify(u3));
  const u4 = await act("nextTurn");
  check("a combatant on another scene leaves the selection alone", u4.turn === "GT Elsewhere" && u4.selected.join() === "GT B", JSON.stringify(u4));
  await page.evaluate(() => gt.end());

  if ( hasLevels ) {
    phase = "levels";
    const level = () => page.evaluate(() => canvas.level?.name);
    const ground = await level();
    await page.evaluate(async () => { await gt.combat(["GT A", "GT Upstairs", "GT B"]); });
    await act("startCombat");
    const l1 = await act("nextTurn");
    const up = await level();
    check("v14 levels: a creature upstairs is selected and the view moves to its level", isOnly(l1, "GT Upstairs") && up === "GT Upstairs" && up !== ground,
      JSON.stringify({ ...l1, from: ground, to: up }));
    await page.screenshot({ path: join(SHOTS, `v${versions.generation}-3-upstairs.png`) });
    const l2 = await act("nextTurn");
    const down = await level();
    check("v14 levels: the next creature downstairs is selected and the view comes back down", isOnly(l2, "GT B") && down === ground,
      JSON.stringify({ ...l2, level: down }));
    // Up and back down with ever longer gaps, then once with the upstairs level slow to draw, as on a big map, so the
    // second turn comes mid-draw. Foundry refuses to change the view during a draw, and says so in a warning.
    const bounces = await page.evaluate(async () => {
      const out = { wrong: [], warnings: [], tries: 0, slow: null };
      const warn = ui.notifications.warn;
      ui.notifications.warn = function(message, ...rest) { out.warnings.push(String(message)); return warn.call(this, message, ...rest); };
      try {
        for ( const gap of [0, 20, 40, 50, 60, 70, 80, 90, 100, 120, 150, 200, 300] ) {
          await gt.current.previousTurn();
          await gt.sleep(gap);
          await gt.current.nextTurn();
          await gt.settle();
          out.tries++;
          const end = { gap, turn: gt.current.combatant?.name, selected: gt.selected().join(), level: canvas.level?.name };
          if ( (end.selected !== "GT B") || (end.level === "GT Upstairs") ) out.wrong.push(end);
        }
        const layer = canvas.tokens;
        layer._draw = async function(...args) {
          delete layer._draw; // only this once
          await layer._draw(...args);
          await gt.sleep(1000);
        };
        await gt.current.previousTurn();
        const until = Date.now() + 3000;
        while ( !canvas.loading && (Date.now() < until) ) await gt.sleep(10);
        await gt.current.nextTurn();
        await gt.sleep(200); // well past the module's own short wait
        const stillLoading = canvas.loading;
        await gt.settle();
        out.slow = { stillLoading, turn: gt.current.combatant?.name, selected: gt.selected().join(), level: canvas.level?.name };
      } finally { ui.notifications.warn = warn; }
      return out;
    });
    check("v14 levels: going up and back down at any speed ends on the right creature and level, with no warnings",
      !bounces.wrong.length && !bounces.warnings.length && bounces.tries === 13, JSON.stringify(bounces));
    check("v14 levels: a turn that comes while a slow level is still being drawn is picked up when it's done",
      bounces.slow?.stillLoading && bounces.slow.selected === "GT B" && bounces.slow.level === ground, JSON.stringify(bounces.slow));
    const quickUp = await page.evaluate(async () => {
      await gt.current.nextTurn(); await gt.current.nextTurn();
      await gt.settle();
      return { turn: gt.current.combatant?.name, selected: gt.selected(), level: canvas.level?.name };
    });
    check("v14 levels: clicking quickly through to a creature upstairs ends there", isOnly(quickUp, "GT Upstairs") && quickUp.level === "GT Upstairs", JSON.stringify(quickUp));
    const walls = await page.evaluate(async () => {
      await gt.current.nextTurn(); await gt.settle(); // back downstairs
      canvas.walls.activate();
      await gt.sleep(300);
      await gt.current.previousTurn(); await gt.settle();
      const out = { turn: gt.current.combatant?.name, level: canvas.level?.name, layer: canvas.activeLayer?.options?.name };
      canvas.tokens.activate();
      await gt.sleep(300);
      return out;
    });
    check("v14 levels: while the GM edits walls, the view stays on their level", walls.turn === "GT Upstairs" && walls.level === ground, JSON.stringify(walls));
    const playerLevel = await playerPage.evaluate(() => ({ level: canvas.level?.name, selected: canvas.tokens.controlled.map(t => t.name) }));
    check("v14 levels: the player's view and selection didn't move", playerLevel.level === ground && playerLevel.selected.join() === "GT Hero Pet", JSON.stringify(playerLevel));
    await page.evaluate(() => gt.end());
  } else console.log("SKIP  scene level checks (Foundry v14 only)");

  phase = "clean up";
  await playerPage.evaluate(() => game.logOut()).catch(() => {});
  await playerPage.context().close();
  await clean();
  check("no page errors", errors.length === 0, errors.join("\n"));
  if ( spellListErrors ) console.log(`NOTE  ${spellListErrors} dnd5e spell list errors ignored (its compendiums were open in another instance)`);
  await page.evaluate(() => game.logOut()).catch(() => {});
} catch (e) {
  console.error(e);
  check("run completed", false, e.message);
} finally {
  await browser?.close();
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exitCode = failed.length ? 1 : 0;
