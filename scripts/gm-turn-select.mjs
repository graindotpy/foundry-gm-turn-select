/**
 * GM Turn Select (Foundry v13 and v14)
 * When the turn changes in the active combat, a GM's selection switches to the token whose turn it is.
 * Runs only for GM users; players' selections are never touched. Nothing is saved to the world.
 * It only acts when that token is on the scene the GM is currently viewing. If it's on another level of that scene
 * (v14), the view moves to its level.
 */
const MOD = "gm-turn-select";
const WAIT = 50; // ms: lets the combat tracker and canvas finish updating first
let pending;

Hooks.on("updateCombat", (combat, changed) => {
  if (!game.user.isGM) return;
  if (!("turn" in changed) && !("round" in changed)) return;
  if (!combat.started || !combat.active) return;
  clearTimeout(pending);
  const token = combat.combatant?.token;
  if (token) pending = setTimeout(selectToken, WAIT, combat, token);
});

/** Select the token document whose turn it is, once the canvas can take it. */
function selectToken(combat, token) {
  // Foundry refuses to change the view while a scene or level is being drawn.
  if (canvas.loading) {
    pending = setTimeout(selectToken, WAIT, combat, token);
    return;
  }
  if (combat.combatant?.token !== token || token.parent !== canvas.scene) return;
  try {
    // v14 draws no canvas object for a token on a level that isn't in view, so there is nothing to control yet.
    // Ask for the level with the token selected, as Foundry's own token click does.
    const level = token._source.level;
    if (canvas.level && level && level !== canvas.level.id) {
      if (!canvas.tokens.active) return; // tokens can't be selected from another layer, so leave the view alone
      canvas.scene.view({ level, controlledTokens: [token.id] }).catch(report);
    }
    else token.object?.control({ releaseOthers: true });
  } catch (err) { report(err); }
}

const report = err => console.error(`${MOD} |`, err);
