import assert from "node:assert/strict"
import test from "node:test"
import pacData from "../../archipelago/pokemon_auto_chess/data/pac_data.json"
import Shop, { RegionalShopPokemons, RegularShopPokemons } from "../models/shop"
import { Transfer } from "../types"
import { Rarity } from "../types/enum/Game"
import { Item } from "../types/enum/Item"
import { Pkm } from "../types/enum/Pokemon"
import {
  ArchipelagoItemEffects,
  ArchipelagoTracker,
  applyArchipelagoUpgrades,
  sanitizeArchipelagoUnlocks
} from "./archipelago"

test("sanitizeArchipelagoUnlocks keeps only regular shop families", () => {
  assert.equal(sanitizeArchipelagoUnlocks(null), null)
  assert.equal(sanitizeArchipelagoUnlocks({ families: "x" }), null)
  assert.deepEqual(
    sanitizeArchipelagoUnlocks({
      families: [Pkm.CHARMANDER, Pkm.CHARMANDER, Pkm.CHARIZARD, Pkm.MEWTWO, 3]
    }),
    {
      families: [Pkm.CHARMANDER],
      lockedShopSlots: 0,
      lockedLevels: 0,
      lockedPicks: []
    }
  )
})

test("a restricted shop only holds unlocked families", () => {
  assert.ok(RegularShopPokemons.has(Pkm.CHARMANDER))
  const shop = new Shop()
  shop.restrictToFamilies([Pkm.CHARMANDER, Pkm.MEWTWO])
  assert.ok(shop.commonPool.length > 0)
  assert.ok(shop.commonPool.every((p) => p === Pkm.CHARMANDER))
  assert.equal(shop.uncommonPool.length, 0)
  assert.ok(shop.isAllowed(Pkm.CHARIZARD), "evolutions count as their family")
  assert.ok(!shop.isAllowed(Pkm.SQUIRTLE))
})

test("families unlocked mid-game join the pool once", () => {
  const shop = new Shop()
  shop.restrictToFamilies([Pkm.CHARMANDER])
  const before = shop.commonPool.length
  shop.allowFamilies([Pkm.SQUIRTLE, Pkm.SQUIRTLE])
  const squirtles = shop.commonPool.filter((p) => p === Pkm.SQUIRTLE).length
  assert.ok(squirtles > 0)
  assert.equal(shop.commonPool.length, before + squirtles)
  shop.allowFamilies([Pkm.SQUIRTLE])
  assert.equal(shop.commonPool.length, before + squirtles)
})

test("an unrestricted shop ignores allowFamilies and keeps every rarity", () => {
  const shop = new Shop()
  const before = shop.commonPool.length
  shop.allowFamilies([Pkm.SQUIRTLE])
  assert.equal(shop.commonPool.length, before)
  assert.equal(shop.getClosestAvailableRarity(Rarity.ULTRA), Rarity.ULTRA)
})

test("an empty rarity falls back to the closest one with Pokemon", () => {
  const shop = new Shop()
  shop.restrictToFamilies([Pkm.CHARMANDER])
  assert.equal(shop.getClosestAvailableRarity(Rarity.COMMON), Rarity.COMMON)
  assert.equal(shop.getClosestAvailableRarity(Rarity.ULTRA), Rarity.COMMON)
})

test("the tracker only sends progress that is new", () => {
  const sent: unknown[] = []
  const client = {
    send: (type: string, payload: unknown) => sent.push([type, payload])
  }
  const tracker = new ArchipelagoTracker((id) =>
    id === "p1" ? (client as never) : undefined
  )
  tracker.addPlayer("p1")
  const player = { id: "p1" } as never

  tracker.onCraft(player, Item.LEFTOVERS)
  tracker.onCraft(player, Item.LEFTOVERS)
  tracker.onCraft({ id: "bot" } as never, Item.LEFTOVERS)
  assert.deepEqual(sent, [
    [Transfer.ARCHIPELAGO_PROGRESS, { crafted: [Item.LEFTOVERS] }]
  ])
})

test("every filler and trap item of the Archipelago world has an effect", () => {
  for (const name of [...pacData.filler, ...pacData.traps]) {
    assert.ok(ArchipelagoItemEffects[name], `no effect for ${name}`)
  }
})

test("progressive upgrades lock the last shop slots and lower the max level", () => {
  const player = {
    shop: Array(6).fill(Pkm.CHARMANDER),
    experienceManager: { maxLevel: 9 },
    archipelagoLockedShopSlots: 0,
    archipelagoLockedLevels: 0
  }
  applyArchipelagoUpgrades(player as never, {
    families: [],
    lockedShopSlots: 2,
    lockedLevels: 2
  })
  assert.deepEqual(player.shop.slice(3), [
    Pkm.CHARMANDER,
    Pkm.DEFAULT,
    Pkm.DEFAULT
  ])
  assert.equal(player.experienceManager.maxLevel, 7)

  player.experienceManager.maxLevel += 1 // Atlas Awakening
  applyArchipelagoUpgrades(player as never, {
    families: [],
    lockedShopSlots: 0,
    lockedLevels: 1
  })
  assert.equal(player.experienceManager.maxLevel, 9)
  assert.equal(player.archipelagoLockedShopSlots, 0)
})

test("unlock payloads clamp progressive steps", () => {
  assert.deepEqual(
    sanitizeArchipelagoUnlocks({
      families: [],
      lockedShopSlots: 9,
      lockedLevels: 7.4
    }),
    { families: [], lockedShopSlots: 5, lockedLevels: 6, lockedPicks: [] }
  )
})

test("one-shot items are applied once, even when a batch is resent", () => {
  const sent: unknown[] = []
  const client = { send: (_: string, payload: unknown) => sent.push(payload) }
  const tracker = new ArchipelagoTracker(() => client as never)
  tracker.addPlayer("p1")
  const player = { id: "p1", alive: true, shopFreeRolls: 0 }
  const state = { gameFinished: false }
  const payload = {
    items: [
      { index: 3, name: "Free Reroll" },
      { index: 5, name: "Free Reroll" }
    ],
    upTo: 6
  }

  tracker.applyItems(player as never, state as never, payload)
  tracker.applyItems(player as never, state as never, payload)
  assert.equal(player.shopFreeRolls, 2)
  assert.deepEqual(sent[0], {
    upTo: 6,
    applied: ["Free Reroll", "Free Reroll"]
  })
  assert.deepEqual(sent[1], { upTo: 6, applied: [] })

  player.alive = false
  tracker.applyItems(player as never, state as never, {
    items: [{ index: 6, name: "Free Reroll" }],
    upTo: 7
  })
  assert.equal(sent.length, 2, "nothing is confirmed once the player is out")
})

test("a DeathLink that empties the player's life is reported as such", () => {
  const sent: unknown[] = []
  const client = { send: (_: string, payload: unknown) => sent.push(payload) }
  const tracker = new ArchipelagoTracker(() => client as never)
  tracker.addPlayer("p1")
  const player = { id: "p1", alive: true, life: 40 }
  tracker.applyDeathLink(player as never, { gameFinished: false } as never, {
    damage: 50,
    source: "Someone"
  })
  assert.equal(player.life, -10)
  Object.assign(player, { alive: false, rank: 8 }) // the death check after the fight
  tracker.onRankDecided(player as never)
  assert.deepEqual(sent, [{ rank: 8, knockedOut: { byDeathLink: true } }])
})

test("regional families are accepted and allowed without joining the main pools", () => {
  assert.ok(RegionalShopPokemons.has(Pkm.MUDKIP))
  assert.ok(!RegularShopPokemons.has(Pkm.MUDKIP))
  assert.deepEqual(
    sanitizeArchipelagoUnlocks({
      families: [Pkm.MUDKIP],
      lockedPicks: ["legendary", "nope"]
    }),
    {
      families: [Pkm.MUDKIP],
      lockedShopSlots: 0,
      lockedLevels: 0,
      lockedPicks: ["legendary"]
    }
  )
  const shop = new Shop()
  shop.restrictToFamilies([Pkm.CHARMANDER])
  const before = shop.commonPool.length
  assert.ok(!shop.isAllowed(Pkm.MUDKIP))
  shop.allowFamilies([Pkm.MUDKIP])
  assert.ok(shop.isAllowed(Pkm.MUDKIP))
  assert.equal(shop.commonPool.length, before)
})

test("a final rank that can't be delivered is resent after a reconnection", () => {
  const sent: unknown[] = []
  let connected = false
  const client = { send: (_: string, payload: unknown) => sent.push(payload) }
  const tracker = new ArchipelagoTracker(() =>
    connected ? (client as never) : undefined
  )
  tracker.addPlayer("p1")
  let scheduled: (() => void) | null = null
  const clock = { setTimeout: (callback: () => void) => (scheduled = callback) }

  tracker.onRankDecided({ id: "p1", alive: true, rank: 1 } as never)
  assert.equal(sent.length, 0)
  connected = true
  tracker.resendLater("p1", clock)
  ;(scheduled as unknown as () => void)()
  assert.deepEqual(sent, [{ rank: 1 }])

  scheduled = null
  tracker.resendLater("p1", clock)
  assert.equal(scheduled, null, "nothing left to resend")
})
