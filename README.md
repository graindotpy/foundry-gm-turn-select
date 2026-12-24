# [Grainserver] GM Turn Select

When the combat turn changes, the GM's selected token switches to the creature whose turn it is.

- Foundry VTT v13 and v14. Works with any game system.

## Use

When the turn changes in the active combat, a GM's selection switches to the token whose turn it is, as long as that token is on the scene the GM is viewing. Players' selections are never changed and nothing is saved to the world. There are no settings.

On a v14 scene with levels, selecting a token on another level also switches the view to that level. That is Foundry's
own behaviour when one token is selected on its own.

## Install

In Foundry's **Add-on Modules → Install Module**, paste this manifest URL:

```
https://github.com/graindotpy/foundry-gm-turn-select/releases/latest/download/module.json
```

If the module is already installed by hand (as `gm-turn-select`), installing from the manifest replaces it and keeps
your world's settings, because the module id is the same.

## Releases

Every merge to `main` publishes a GitHub release (`.github/workflows/release.yml`), so Foundry's
**Check for updates** picks it up. The version is MAJOR.MINOR from `module.json` plus the workflow run
number, so it always goes up. Bump MAJOR.MINOR in `module.json` by hand when you want to.

## Develop

```
npm test                                  # unit tests, no Foundry needed
node tests/live/run-live.mjs [instance]   # live test on a private Foundry (see the top of the file)
```

The same release serves v13 and v14, so run the live test on both before merging.
