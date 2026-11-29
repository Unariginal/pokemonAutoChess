import assert from "node:assert/strict"
import test from "node:test"
import { Pkm } from "../../../types/enum/Pokemon"
import {
  computeUnlockedFamilies,
  countSynergyMasters,
  TOTAL_FAMILIES,
  UnlockMode
} from "./unlocks"

const items = (...names: string[]) => names.map((name) => ({ name }))

test("family mode unlocks exactly the families received", () => {
  const families = computeUnlockedFamilies(
    items("Charmander Family", "Squirtle Family", "Bonus Gold"),
    UnlockMode.FAMILY
  )
  assert.deepEqual(new Set(families), new Set([Pkm.CHARMANDER, Pkm.SQUIRTLE]))
})

test("synergy mode unlocks every family that has a received synergy", () => {
  const families = computeUnlockedFamilies(
    items("Fire Pokemon"),
    UnlockMode.SYNERGY
  )
  assert.ok(families.includes(Pkm.CHARMANDER))
  assert.ok(!families.includes(Pkm.SQUIRTLE))
})

test("rarity mode starts with Common and adds a tier per Progressive Rarity", () => {
  const commons = computeUnlockedFamilies([], UnlockMode.RARITY)
  const twoTiers = computeUnlockedFamilies(
    items("Progressive Rarity"),
    UnlockMode.RARITY
  )
  const all = computeUnlockedFamilies(
    items(...Array(4).fill("Progressive Rarity")),
    UnlockMode.RARITY
  )
  assert.ok(commons.length > 0)
  assert.ok(twoTiers.length > commons.length)
  assert.equal(all.length, TOTAL_FAMILIES)
})

test("synergy master counts maxed-out synergies that have fewer tiers", () => {
  // Fire has 4 tiers, Electric has 3: at tier 4, Electric counts once maxed at 3
  assert.equal(countSynergyMasters({ FIRE: 3, ELECTRIC: 3 }, 4), 1)
  assert.equal(countSynergyMasters({ FIRE: 4, ELECTRIC: 3 }, 4), 2)
  assert.equal(countSynergyMasters({ FIRE: 2, ELECTRIC: 2 }, 3), 0)
})
