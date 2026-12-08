# [Grainserver] GM Turn Select

When the combat turn changes, the GM's selected token switches to the creature whose turn it is.

- Foundry VTT v13 (tested on 13.351). Works with any game system.

## Use

When the turn changes in the active combat, a GM's selection switches to the token whose turn it is, as long as that token is on the scene the GM is viewing. Players' selections are never changed and nothing is saved to the world. There are no settings.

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
npm test
```
