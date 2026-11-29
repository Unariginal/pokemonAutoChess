import type { Item } from "../enum/Item"
import type { Pkm } from "../enum/Pokemon"
import type { Synergy } from "../enum/Synergy"

/** Pick stages an Archipelago item has to unlock ("Additional Picks", "Unique Picks", "Legendary Picks"). */
export type ArchipelagoPick = "additional" | "unique" | "legendary"
export const ArchipelagoPicks: ArchipelagoPick[] = [
  "additional",
  "unique",
  "legendary"
]

/** Sent by the browser's Archipelago client: what the player's received items unlock. */
export interface IArchipelagoUnlocks {
  /** Base (first stage) Pokemon of every shop family the player may be offered. */
  families: Pkm[]
  /** Progressive upgrades: shop slots still locked, counted from the last slot (0 to 2). */
  lockedShopSlots?: number
  /** Progressive upgrades: max levels still locked (0 to 2). */
  lockedLevels?: number
  /** Pick stages still locked: no proposition is made for them. */
  lockedPicks?: ArchipelagoPick[]
}

/** Filler and trap items, sent by the browser so each one is applied exactly once. */
export interface IArchipelagoItemsPayload {
  /** Each item with its index in the slot's received items. */
  items: Array<{ index: number; name: string }>
  /** Every received item before this index has been handled once this batch is applied. */
  upTo: number
}

/** The game room's answer to IArchipelagoItemsPayload. */
export interface IArchipelagoItemsApplied {
  upTo: number
  applied: string[]
}

/** A DeathLink from another player: lose this much HP (100 knocks the player out). */
export interface IArchipelagoDeathPayload {
  damage: number
  source: string
}

/**
 * Sent by the game room to an Archipelago player when they reach something that may be a check.
 * The browser client turns these into Archipelago location checks; the server doesn't know
 * which checks exist in the player's seed.
 */
export interface IArchipelagoProgress {
  /** A stage the player is alive at the start of. */
  stage?: number
  /** The stage of a PvE round the player just won. */
  pveWon?: number
  /** Synergy tiers active on the player's board during the last fight. */
  synergyTiers?: Array<[synergy: Synergy, tier: number]>
  /** Families on the player's board or bench, with the highest stars reached. */
  evolved?: Array<[family: Pkm, stars: number]>
  /** A completed item the player just crafted. */
  crafted?: Item[]
  /** The player was knocked out; byDeathLink when a received DeathLink did it. */
  knockedOut?: { byDeathLink: boolean }
  /** The player's final rank in this game (1 for a win). Resent after a reconnection. */
  rank?: number
}
