/*
Exports the game data the Archipelago world needs (shop families, synergies, items,
PvE stages) to archipelago/pokemon_auto_chess/data/pac_data.json.

Archipelago item and location ids must never change once a seed has been generated,
so ids are append-only: an existing pac_data.json is read first and every name keeps
the id it already had. New names get the next free id in their block, and names that
disappear from the game keep their id reserved in "retired_ids".

Run with: npx tsx gen/export-archipelago-data.ts
*/
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { SynergyTiersThresholds } from "../app/config/game/synergies"
import { PVEStages } from "../app/models/pve-stages"
import {
  getPokemonData,
  getRegularsTier1,
  PRECOMPUTED_REGIONAL_MONS
} from "../app/models/precomputed/precomputed-pokemon-data"
import { PRECOMPUTED_POKEMONS_PER_RARITY } from "../app/models/precomputed/precomputed-rarity"
import { precomputedPokemonsImplemented } from "../app/models/precomputed/precomputed-pokemons"
import {
  CraftableItemsNoScarves,
  type Item,
  ItemComponentsNoFossilOrScarf
} from "../app/types/enum/Item"
import { Rarity } from "../app/types/enum/Game"
import {
  type Pkm,
  PkmFamily,
  PkmRegionalVariants
} from "../app/types/enum/Pokemon"
import { Synergy } from "../app/types/enum/Synergy"

const OUTPUT = join(
  __dirname,
  "../archipelago/pokemon_auto_chess/data/pac_data.json"
)
const translations = JSON.parse(
  readFileSync(
    join(__dirname, "../app/public/dist/client/locales/en/translation.json"),
    "utf8"
  )
)

const SHOP_RARITIES = [
  Rarity.COMMON,
  Rarity.UNCOMMON,
  Rarity.RARE,
  Rarity.EPIC,
  Rarity.ULTRA
] as const

const PVE_STAGE_NAMES: Record<string, string> = {
  tower_duo: "Tower Duo",
  legendary_birds: "Legendary Birds",
  legendary_beasts: "Legendary Beasts",
  super_ancients: "Super Ancients",
  legendary_giants: "Legendary Giants"
}

const pkmName = (pkm: Pkm): string => translations.pkm?.[pkm] ?? pkm
const synergyName = (s: Synergy): string => translations.synergy?.[s] ?? s
const itemName = (i: Item): string => translations.item?.[i] ?? i

// --- Families available in the regular shop -------------------------------

const membersByFamily = new Map<Pkm, Pkm[]>()
for (const pokemon of precomputedPokemonsImplemented) {
  const family = PkmFamily[pokemon.name]
  if (!membersByFamily.has(family)) membersByFamily.set(family, [])
  membersByFamily.get(family)!.push(pokemon.name)
}

const families = SHOP_RARITIES.flatMap((rarity) =>
  getRegularsTier1(PRECOMPUTED_POKEMONS_PER_RARITY[rarity]).map((base) => {
    const members = membersByFamily.get(PkmFamily[base]) ?? [base]
    const types = new Set<Synergy>()
    let maxStars = 1
    for (const member of members) {
      const data = getPokemonData(member)
      if (data.rarity !== rarity) continue // skip alt forms of another tier
      data.types.forEach((t) => types.add(t))
      maxStars = Math.max(maxStars, data.stars)
    }
    return {
      key: base as string,
      name: pkmName(base),
      rarity,
      types: [...types].sort(),
      // ★4 forms (megas and similar) need special conditions, so the
      // "Fully Evolve" check only asks for the regular final stage.
      evolve_target: Math.min(maxStars, 3)
    }
  })
)

// --- Regional families ----------------------------------------------------
// Regional Pokemon only show up in the shop on maps of their region. Regional variants
// (Alolan Rattata...) come with their base family, so only the other regionals are listed.

const regionalVariants = new Set<Pkm>(
  Object.values(PkmRegionalVariants).flat() as Pkm[]
)
const takenNames = new Set(families.map((f) => f.name))
const regionalFamilies = PRECOMPUTED_REGIONAL_MONS.filter((p) => {
  const { stars, rarity } = getPokemonData(p)
  return (
    stars === 1 &&
    !regionalVariants.has(p) &&
    (SHOP_RARITIES as readonly Rarity[]).includes(rarity)
  )
}).map((base) => {
  const { rarity } = getPokemonData(base)
  const types = new Set<Synergy>()
  for (const member of membersByFamily.get(PkmFamily[base]) ?? [base]) {
    getPokemonData(member).types.forEach((t) => types.add(t))
  }
  let name = pkmName(base)
  if (takenNames.has(name)) {
    // several forms share a name (Burmy, Shellos...): tell them apart by their key
    name = base
      .toLowerCase()
      .split("_")
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(" ")
  }
  takenNames.add(name)
  return { key: base as string, name, rarity, types: [...types].sort() }
})

// --- Synergies ------------------------------------------------------------

const synergies = (Object.values(Synergy) as Synergy[]).map((s) => ({
  key: s as string,
  name: synergyName(s),
  thresholds: SynergyTiersThresholds[s] ?? [],
  shop_families: families.filter((f) => f.types.includes(s)).length
}))

// --- Items and PvE stages -------------------------------------------------

const craftableItems = CraftableItemsNoScarves.map((i) => ({
  key: i as string,
  name: itemName(i)
}))
const components = ItemComponentsNoFossilOrScarf.map((i) => ({
  key: i as string,
  name: itemName(i)
}))

const pveStages = Object.entries(PVEStages)
  .map(([turn, stage]) => ({
    turn: Number(turn),
    name: stage.name.startsWith("pkm.")
      ? pkmName(stage.name.slice(4) as Pkm)
      : (PVE_STAGE_NAMES[stage.name] ?? stage.name)
  }))
  .sort((a, b) => a.turn - b.turn)

// --- Stable id allocation -------------------------------------------------

type IdTable = { [name: string]: number }
type Previous = {
  item_ids?: IdTable
  location_ids?: IdTable
  retired_ids?: { items?: IdTable; locations?: IdTable }
}

const previous: Previous = existsSync(OUTPUT)
  ? JSON.parse(readFileSync(OUTPUT, "utf8"))
  : {}

// Archipelago only needs ids to be unique per game; 0x50414300 = "PAC\0".
const BASE_ID = 0x50414300

// Each category gets a 10 000-wide block so additions never collide.
const ITEM_BLOCKS = {
  family: 0,
  synergy: 1,
  rarity: 2,
  goal: 3,
  filler: 4,
  trap: 5,
  progressive: 6,
  regional: 7,
  picks: 8
} as const
const LOCATION_BLOCKS = {
  stage: 0,
  pve: 1,
  win: 2,
  top4: 3,
  synergy_tier: 4,
  craft: 5,
  family_max_star: 6,
  goal: 7
} as const

function allocate(
  wanted: Array<[name: string, block: number]>,
  prevIds: IdTable = {},
  prevRetired: IdTable = {}
): { ids: IdTable; retired: IdTable } {
  const ids: IdTable = {}
  const taken = new Set<number>([
    ...Object.values(prevIds),
    ...Object.values(prevRetired)
  ])
  const wantedNames = new Set(wanted.map(([n]) => n))
  for (const [name, block] of wanted) {
    if (name in prevIds) {
      ids[name] = prevIds[name]
    } else if (name in prevRetired) {
      ids[name] = prevRetired[name] // a name came back: reuse its old id
    } else {
      let id = BASE_ID + block * 10000 + 1
      while (taken.has(id)) id++
      taken.add(id)
      ids[name] = id
    }
  }
  const retired: IdTable = { ...prevRetired }
  for (const [name, id] of Object.entries(prevIds)) {
    if (!wantedNames.has(name)) retired[name] = id
  }
  for (const name of Object.keys(ids)) delete retired[name]
  return { ids, retired }
}

const MAX_WIN_CHECKS = 30
const STAGE_CHECKS = [5, 10, 15, 20, 25, 30, 35, 40]
const BADGES = [
  "Boulder Badge",
  "Cascade Badge",
  "Thunder Badge",
  "Rainbow Badge",
  "Soul Badge",
  "Marsh Badge",
  "Volcano Badge",
  "Earth Badge"
]
const FILLER = [
  "Bonus Gold",
  "Free Reroll",
  "Random Item Component",
  "Bonus HP"
]
const TRAPS = ["Magikarp Shop Trap", "Shop Lock Trap", "Gold Tax Trap"]
const PROGRESSIVE = ["Progressive Shop Slot", "Progressive Max Level"]
const PICKS = ["Additional Picks", "Unique Picks", "Legendary Picks"]

export const itemNames: Array<[string, number]> = [
  ...families.map(
    (f) => [familyItem(f.name), ITEM_BLOCKS.family] as [string, number]
  ),
  ...synergies.map(
    (s) => [synergyItem(s.name), ITEM_BLOCKS.synergy] as [string, number]
  ),
  ["Progressive Rarity", ITEM_BLOCKS.rarity],
  ...BADGES.map((b) => [b, ITEM_BLOCKS.goal] as [string, number]),
  ...FILLER.map((b) => [b, ITEM_BLOCKS.filler] as [string, number]),
  ...TRAPS.map((b) => [b, ITEM_BLOCKS.trap] as [string, number]),
  ...PROGRESSIVE.map((b) => [b, ITEM_BLOCKS.progressive] as [string, number]),
  ...regionalFamilies.map(
    (f) => [familyItem(f.name), ITEM_BLOCKS.regional] as [string, number]
  ),
  ...PICKS.map((b) => [b, ITEM_BLOCKS.picks] as [string, number])
]

const locationNames: Array<[string, number]> = [
  ...STAGE_CHECKS.map(
    (s) => [`Reach Stage ${s}`, LOCATION_BLOCKS.stage] as [string, number]
  ),
  ...pveStages.map(
    (p) =>
      [pveLocation(p.turn, p.name), LOCATION_BLOCKS.pve] as [string, number]
  ),
  ...range(1, MAX_WIN_CHECKS).map(
    (n) => [`Win Game ${n}`, LOCATION_BLOCKS.win] as [string, number]
  ),
  ...range(1, MAX_WIN_CHECKS).map(
    (n) => [`Top 4 Finish ${n}`, LOCATION_BLOCKS.top4] as [string, number]
  ),
  ...synergies.flatMap((s) =>
    s.thresholds.map(
      (_, tier) =>
        [
          synergyTierLocation(s.name, tier + 1),
          LOCATION_BLOCKS.synergy_tier
        ] as [string, number]
    )
  ),
  ...craftableItems.map(
    (i) => [`Craft ${i.name}`, LOCATION_BLOCKS.craft] as [string, number]
  ),
  ...families.map(
    (f) =>
      [`Fully Evolve ${f.name}`, LOCATION_BLOCKS.family_max_star] as [
        string,
        number
      ]
  )
]

function familyItem(name: string) {
  return `${name} Family`
}
function synergyItem(name: string) {
  return `${name} Pokemon`
}
function pveLocation(turn: number, name: string) {
  return `PvE Stage ${turn}: ${name}`
}
function synergyTierLocation(name: string, tier: number) {
  return `${name} Synergy Tier ${tier}`
}
function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

const itemAlloc = allocate(
  itemNames,
  previous.item_ids,
  previous.retired_ids?.items
)
const locationAlloc = allocate(
  locationNames,
  previous.location_ids,
  previous.retired_ids?.locations
)

const duplicate = (list: Array<[string, number]>) =>
  list.find(([n], i) => list.findIndex(([m]) => m === n) !== i)
const dupItem = duplicate(itemNames)
const dupLocation = duplicate(locationNames)
if (dupItem || dupLocation) {
  throw new Error(
    `Duplicate Archipelago name: ${dupItem?.[0] ?? dupLocation?.[0]}`
  )
}

const output = {
  generated_by: "gen/export-archipelago-data.ts",
  game_version: JSON.parse(
    readFileSync(join(__dirname, "../package.json"), "utf8")
  ).version,
  max_level: 9,
  shop_rarities: SHOP_RARITIES,
  stage_checks: STAGE_CHECKS,
  max_win_checks: MAX_WIN_CHECKS,
  badges: BADGES,
  filler: FILLER,
  traps: TRAPS,
  progressive: PROGRESSIVE,
  picks: PICKS,
  regional_families: regionalFamilies.map((f) => ({
    ...f,
    item: familyItem(f.name)
  })),
  // Exact Archipelago names are written out so the game client never has to rebuild them.
  families: families.map((f) => ({
    ...f,
    item: familyItem(f.name),
    evolve_location: `Fully Evolve ${f.name}`
  })),
  synergies: synergies.map((s) => ({
    ...s,
    item: synergyItem(s.name),
    tier_locations: s.thresholds.map((_, tier) =>
      synergyTierLocation(s.name, tier + 1)
    )
  })),
  craftable_items: craftableItems.map((i) => ({
    ...i,
    location: `Craft ${i.name}`
  })),
  components,
  pve_stages: pveStages.map((p) => ({
    ...p,
    location: pveLocation(p.turn, p.name)
  })),
  stage_locations: Object.fromEntries(
    STAGE_CHECKS.map((s) => [s, `Reach Stage ${s}`])
  ),
  win_locations: range(1, MAX_WIN_CHECKS).map((n) => `Win Game ${n}`),
  top4_locations: range(1, MAX_WIN_CHECKS).map((n) => `Top 4 Finish ${n}`),
  item_ids: itemAlloc.ids,
  location_ids: locationAlloc.ids,
  retired_ids: { items: itemAlloc.retired, locations: locationAlloc.retired }
}

mkdirSync(dirname(OUTPUT), { recursive: true })
writeFileSync(OUTPUT, JSON.stringify(output, null, 2) + "\n")
console.log(
  `Wrote ${OUTPUT}: ${families.length} families, ${synergies.length} synergies, ` +
    `${craftableItems.length} craftable items, ${pveStages.length} PvE stages, ` +
    `${Object.keys(itemAlloc.ids).length} items, ${Object.keys(locationAlloc.ids).length} locations`
)
