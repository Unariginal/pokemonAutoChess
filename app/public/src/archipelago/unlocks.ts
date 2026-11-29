/* What an Archipelago player's received items unlock. Kept free of browser APIs so it can be tested. */
import pacData from "../../../../archipelago/pokemon_auto_chess/data/pac_data.json"
import type { Pkm } from "../../../types/enum/Pokemon"
import {
  type ArchipelagoPick,
  ArchipelagoPicks
} from "../../../types/interfaces/Archipelago"

/** Matches the UnlockMode option of the Archipelago world. */
export enum UnlockMode {
  FAMILY = 0,
  SYNERGY = 1,
  RARITY = 2
}

/** The slot data options that change what items unlock. Older seeds may not have all of them. */
export interface UnlockOptions {
  unlock_mode: UnlockMode
  /** Family mode: regional families are items. Without it, they are always available. */
  regional_families?: number
  /** The additional, unique and legendary picks are items. */
  pick_items?: number
}

type Family = { key: string; item: string; rarity: string; types: string[] }

const ALL_FAMILIES: Family[] = [
  ...pacData.families,
  ...pacData.regional_families
]

const PICK_ITEMS: Record<ArchipelagoPick, string> = {
  additional: "Additional Picks",
  unique: "Unique Picks",
  legendary: "Legendary Picks"
}

/** Regular and regional families the player may be offered. */
export function computeUnlockedFamilies(
  received: ReadonlyArray<{ name: string }>,
  options: UnlockOptions
): Pkm[] {
  const names = new Set(received.map((i) => i.name))
  let unlocked: (family: Family, regional: boolean) => boolean
  switch (options.unlock_mode) {
    case UnlockMode.SYNERGY: {
      const synergies = new Set(
        pacData.synergies.filter((s) => names.has(s.item)).map((s) => s.key)
      )
      unlocked = (f) => f.types.some((t) => synergies.has(t))
      break
    }
    case UnlockMode.RARITY: {
      const tiers =
        1 + received.filter((i) => i.name === "Progressive Rarity").length
      const rarities = new Set(pacData.shop_rarities.slice(0, tiers))
      unlocked = (f) => rarities.has(f.rarity)
      break
    }
    default:
      unlocked = (f, regional) =>
        names.has(f.item) || (regional && !options.regional_families)
  }
  return [
    ...pacData.families.filter((f) => unlocked(f, false)),
    ...pacData.regional_families.filter((f) => unlocked(f, true))
  ].map((f) => f.key as Pkm)
}

/** Pick stages that still need their item. */
export function computeLockedPicks(
  received: ReadonlyArray<{ name: string }>,
  options: UnlockOptions
): ArchipelagoPick[] {
  if (!options.pick_items) return []
  const names = new Set(received.map((i) => i.name))
  return ArchipelagoPicks.filter((pick) => !names.has(PICK_ITEMS[pick]))
}

export const TOTAL_FAMILIES = ALL_FAMILIES.length

/** Every family with its display name, for listing what is unlocked. */
export const FAMILY_LIST: Array<{
  key: string
  name: string
  rarity: string
  regional: boolean
}> = [
  ...pacData.families.map((f) => ({ ...f, regional: false })),
  ...pacData.regional_families.map((f) => ({ ...f, regional: true }))
]

/**
 * How many synergies count toward the synergy_master goal. A synergy with fewer tiers than
 * the goal asks for counts once it reaches its highest tier.
 */
export function countSynergyMasters(
  reachedTiers: { [synergy: string]: number },
  tier: number
): number {
  return pacData.synergies.filter(
    (s) =>
      s.thresholds.length > 0 &&
      (reachedTiers[s.key] ?? 0) >= Math.min(tier, s.thresholds.length)
  ).length
}
