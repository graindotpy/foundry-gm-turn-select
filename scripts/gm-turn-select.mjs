/**
 * GM Turn Select (Foundry v13 and v14)
 * When the turn changes in the active combat, a GM's selection switches to the token whose turn it is.
 * Runs only for GM users; players' selections are never touched. Nothing is saved to the world.
 * It only acts when that token is on the scene the GM is currently viewing. On a v14 scene with levels, Foundry's own
 * Token#control moves the view to the token's level, because the other tokens are released.
 */
const MOD = "gm-turn-select";

Hooks.on("updateCombat", (combat, changed) => {
  if (!game.user.isGM) return;
  if (!("turn" in changed) && !("round" in changed)) return;
  if (!combat.started || !combat.active) return;
  if (combat.scene && combat.scene !== canvas.scene) return;
  const token = combat.combatant?.token?.object;
  if (!token) return;
  // Wait a moment so the combat tracker and canvas finish updating first.
  setTimeout(() => {
    try {
      if (token.destroyed || combat.combatant?.token?.object !== token) return;
      token.control({ releaseOthers: true });
    } catch (err) { console.error(`${MOD} |`, err); }
  }, 50);
});
