# Archipelago world

`pokemon_auto_chess/` is the [Archipelago](https://archipelago.gg) world (APWorld) for Pokemon Auto Chess.
It defines the items, checks, options and logic used to generate a multiworld seed. The browser client
that connects a game to the Archipelago server lives in the game itself.

## Updating the game data

Item and location ids come from `pokemon_auto_chess/data/pac_data.json`, which is generated from the
game's own data. Run this after adding Pokemon, synergies or items:

```
npx tsx gen/export-archipelago-data.ts
```

Ids are append-only: existing names keep their id, new names get new ids, and removed names keep
theirs reserved under `retired_ids`. Never edit ids by hand, since seeds already generated rely on them.

## Building the .apworld

```
python archipelago/build_apworld.py
```

Copy `archipelago/pokemon_auto_chess.apworld` into the `custom_worlds/` folder of an Archipelago install.

## Running the world's tests

From an Archipelago source checkout, with this folder copied or linked to `worlds/pokemon_auto_chess`:

```
python -m pytest worlds/pokemon_auto_chess
```
