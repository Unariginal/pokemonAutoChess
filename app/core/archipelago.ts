/*
Server side of the Archipelago game mode.

Archipelago games are solo games against bots. The player's browser is connected to an
Archipelago server and tells us which shop families its received items unlock (see
IArchipelagoUnlocks). In return, the game room reports progress that may complete checks
(see IArchipelagoProgress); the browser maps it to the location ids of the player's seed.
Wins and top 4 finishes need no extra message: the client already receives FINAL_RANK.

Filler and trap items are one-shot effects. The browser sends each one with its index in the
slot's received items (IArchipelagoItemsPayload), and the tracker remembers the highest index
applied so a resent batch is never applied twice.
*/
import type { Client } from "colyseus"
import { SHOP_SIZE } from "../config"
import type Player from "../models/colyseus-models/player"
import {
  ArchipelagoFamilies,
  isShopSlotLocked,
  RegularShopPokemons
} from "../models/shop"
import type GameState from "../rooms/states/game-state"
import { Transfer } from "../types"
import { type Item, ItemComponentsNoFossilOrScarf } from "../types/enum/Item"
import { Pkm, PkmFamily } from "../types/enum/Pokemon"
import { Synergy } from "../types/enum/Synergy"
import {
  type ArchipelagoPick,
  ArchipelagoPicks,
  type IArchipelagoDeathPayload,
  type IArchipelagoItemsApplied,
  type IArchipelagoItemsPayload,
  type IArchipelagoProgress,
  type IArchipelagoUnlocks
} from "../types/interfaces/Archipelago"
import { clamp } from "../utils/number"
import { pickRandomIn } from "../utils/random"
import { getSynergyTier } from "./synergies"

const MAX_LIFE = 100
/** The most shop slots and levels progressive upgrades can lock (one slot and max level 3 remain). */
const MAX_LOCKED_SHOP_SLOTS = 5
const MAX_LOCKED_LEVELS = 6

/** Keeps only valid values from an unlocks payload sent by a client. */
export function sanitizeArchipelagoUnlocks(
  payload: unknown
): IArchipelagoUnlocks | null {
  if (!payload || typeof payload !== "object") return null
  const { families, lockedShopSlots, lockedLevels, lockedPicks } = payload as {
    families?: unknown
    lockedShopSlots?: unknown
    lockedLevels?: unknown
    lockedPicks?: unknown
  }
  if (!Array.isArray(families)) return null
  const steps = (value: unknown, max: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? clamp(Math.round(value), 0, max)
      : 0
  return {
    families: [
      ...new Set(
        families.filter(
          (f): f is Pkm =>
            typeof f === "string" && ArchipelagoFamilies.has(f as Pkm)
        )
      )
    ],
    lockedShopSlots: steps(lockedShopSlots, MAX_LOCKED_SHOP_SLOTS),
    lockedLevels: steps(lockedLevels, MAX_LOCKED_LEVELS),
    lockedPicks: Array.isArray(lockedPicks)
      ? ArchipelagoPicks.filter((pick) => lockedPicks.includes(pick))
      : []
  }
}

/** Applies progressive upgrades. Safe to call again whenever more upgrades arrive. */
export function applyArchipelagoUpgrades(
  player: Player,
  unlocks: IArchipelagoUnlocks
) {
  player.archipelagoLockedShopSlots = unlocks.lockedShopSlots ?? 0
  for (let i = 0; i < SHOP_SIZE; i++) {
    if (isShopSlotLocked(player, i)) player.shop[i] = Pkm.DEFAULT
  }
  // adjust by the difference, so other max level changes (Atlas Awakening) are kept
  const lockedLevels = unlocks.lockedLevels ?? 0
  const xp = player.experienceManager
  xp.maxLevel += player.archipelagoLockedLevels - lockedLevels
  player.archipelagoLockedLevels = lockedLevels
  player.archipelagoLockedPicks = new Set<ArchipelagoPick>(
    unlocks.lockedPicks ?? []
  )
  // a level already reached stays, the cap only stops further level ups
}

/**
 * Filler and trap effects, keyed by Archipelago item name.
 * Names must match the "filler" and "traps" lists in archipelago/.../pac_data.json.
 */
export const ArchipelagoItemEffects: Record<
  string,
  (player: Player, state: GameState) => void
> = {
  "Bonus Gold": (player) => player.addMoney(5, true, null),
  "Free Reroll": (player) => {
    player.shopFreeRolls += 1
  },
  "Random Item Component": (player) => {
    player.items.push(pickRandomIn(ItemComponentsNoFossilOrScarf))
  },
  "Bonus HP": (player) => {
    player.life = Math.min(MAX_LIFE, player.life + 10)
  },
  "Magikarp Shop Trap": (player, state) => {
    for (let i = 0; i < SHOP_SIZE; i++) {
      if (isShopSlotLocked(player, i)) continue
      state.shop.releasePokemon(player.shop[i], player, state)
      player.shop[i] = Pkm.MAGIKARP
    }
  },
  "Shop Lock Trap": (player, state) => {
    // keeps the current shop through the next round, with no rerolls until then
    player.shopLocked = true
    player.archipelagoShopLockedUntilStage = state.stageLevel + 1
  },
  "Gold Tax Trap": (player) => {
    player.money -= Math.min(
      player.money,
      Math.max(3, Math.ceil(player.money / 4))
    )
  }
}

export class ArchipelagoTracker {
  /** Progress already delivered to each player, so each message only carries what's new. */
  private reported = new Map<string, Set<string>>()
  /** Highest received item index applied for each player, so items are never applied twice. */
  private lastItemIndex = new Map<string, number>()
  /** Players whose life a received DeathLink brought to 0. */
  private killedByDeathLink = new Set<string>()
  /** Final ranks not delivered yet, because the player's browser was disconnected. */
  private pendingRanks = new Map<string, number>()

  constructor(private getClient: (playerId: string) => Client | undefined) {}

  addPlayer(playerId: string) {
    if (!this.reported.has(playerId)) this.reported.set(playerId, new Set())
  }

  isTracked(playerId: string): boolean {
    return this.reported.has(playerId)
  }

  /** Applies filler and trap items and tells the client which ones went through. */
  applyItems(player: Player, state: GameState, payload: unknown) {
    if (!this.isTracked(player.id) || !player.alive || state.gameFinished)
      return // not applied: the client keeps them for the next game
    const { items, upTo } = (payload ?? {}) as Partial<IArchipelagoItemsPayload>
    if (!Array.isArray(items) || typeof upTo !== "number") return

    const last = this.lastItemIndex.get(player.id) ?? -1
    const applied: string[] = []
    let highest = last
    for (const item of items) {
      if (typeof item?.index !== "number" || item.index <= last) continue
      const effect = ArchipelagoItemEffects[item.name]
      if (!effect) continue
      effect(player, state)
      applied.push(item.name)
      highest = Math.max(highest, item.index)
    }
    this.lastItemIndex.set(player.id, Math.max(highest, upTo - 1))
    this.getClient(player.id)?.send(Transfer.ARCHIPELAGO_ITEMS_APPLIED, {
      upTo,
      applied
    } satisfies IArchipelagoItemsApplied)
  }

  applyDeathLink(player: Player, state: GameState, payload: unknown) {
    if (!this.isTracked(player.id) || !player.alive || state.gameFinished)
      return
    const { damage } = (payload ?? {}) as Partial<IArchipelagoDeathPayload>
    if (typeof damage !== "number" || !Number.isFinite(damage)) return
    player.life -= clamp(Math.round(damage), 1, MAX_LIFE)
    if (player.life <= 0) this.killedByDeathLink.add(player.id)
    // knocked out players are eliminated with the usual death check after the fight
  }

  /**
   * Called when a tracked player's final rank is known: knocked out, or winner.
   * The rank counts toward wins and top 4 finishes, so it is kept until delivered.
   */
  onRankDecided(player: Player) {
    if (!this.isTracked(player.id)) return
    const progress: IArchipelagoProgress = { rank: player.rank }
    if (!player.alive) {
      progress.knockedOut = {
        byDeathLink: this.killedByDeathLink.has(player.id)
      }
    }
    const client = this.getClient(player.id)
    if (client) client.send(Transfer.ARCHIPELAGO_PROGRESS, progress)
    else this.pendingRanks.set(player.id, player.rank)
  }

  /** After a (re)connection, resends the final rank if it couldn't be delivered. */
  resendLater(
    playerId: string,
    clock: { setTimeout(callback: () => void, delay: number): unknown }
  ) {
    if (!this.pendingRanks.has(playerId)) return
    // give the browser time to register its message handlers for this room
    clock.setTimeout(() => {
      const rank = this.pendingRanks.get(playerId)
      const client = this.getClient(playerId)
      if (rank === undefined || !client) return
      client.send(Transfer.ARCHIPELAGO_PROGRESS, {
        rank
      } satisfies IArchipelagoProgress)
      this.pendingRanks.delete(playerId)
    }, 3000)
  }

  /** Called once a fight is over and the next stage has started. */
  afterFight(player: Player, state: GameState, pveWon: number | null) {
    if (!this.isTracked(player.id)) return
    const progress: IArchipelagoProgress = {}

    if (pveWon !== null) progress.pveWon = pveWon
    if (player.alive && !state.gameFinished) progress.stage = state.stageLevel

    progress.synergyTiers = (Object.values(Synergy) as Synergy[])
      .map((s): [Synergy, number] => [s, getSynergyTier(player.synergies, s)])
      .filter(([, tier]) => tier > 0)

    const bestStars = new Map<Pkm, number>()
    player.board.forEach((pokemon) => {
      const family = PkmFamily[pokemon.name]
      if (!RegularShopPokemons.has(family)) return
      bestStars.set(family, Math.max(bestStars.get(family) ?? 0, pokemon.stars))
    })
    progress.evolved = [...bestStars.entries()]

    this.send(player.id, progress)
  }

  onCraft(player: Player, item: Item) {
    if (!this.isTracked(player.id)) return
    this.send(player.id, { crafted: [item] })
  }

  /** Sends only the parts of the progress this player hasn't been told about yet. */
  private send(playerId: string, progress: IArchipelagoProgress) {
    const reported = this.reported.get(playerId)
    const client = this.getClient(playerId)
    if (!reported || !client) return // not connected: retried with the next update

    const delta: IArchipelagoProgress = {}
    const fresh = (key: string) => !reported.has(key)
    const keys: string[] = []

    if (progress.stage !== undefined && fresh(`stage:${progress.stage}`)) {
      delta.stage = progress.stage
      keys.push(`stage:${progress.stage}`)
    }
    if (progress.pveWon !== undefined && fresh(`pve:${progress.pveWon}`)) {
      delta.pveWon = progress.pveWon
      keys.push(`pve:${progress.pveWon}`)
    }
    const tiers = (progress.synergyTiers ?? []).filter(([s, t]) =>
      fresh(`synergy:${s}:${t}`)
    )
    if (tiers.length > 0) {
      delta.synergyTiers = tiers
      keys.push(...tiers.map(([s, t]) => `synergy:${s}:${t}`))
    }
    const evolved = (progress.evolved ?? []).filter(([f, stars]) =>
      fresh(`evolved:${f}:${stars}`)
    )
    if (evolved.length > 0) {
      delta.evolved = evolved
      keys.push(...evolved.map(([f, stars]) => `evolved:${f}:${stars}`))
    }
    const crafted = (progress.crafted ?? []).filter((i) =>
      fresh(`crafted:${i}`)
    )
    if (crafted.length > 0) {
      delta.crafted = crafted
      keys.push(...crafted.map((i) => `crafted:${i}`))
    }

    if (keys.length === 0) return
    client.send(Transfer.ARCHIPELAGO_PROGRESS, delta)
    keys.forEach((k) => reported.add(k))
  }
}
