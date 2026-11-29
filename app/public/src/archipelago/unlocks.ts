/* Which shop families an Archipelago player's received items unlock. Kept free of browser APIs so it can be tested. */
import pacData from "../../../../archipelago/pokemon_auto_chess/data/pac_data.json"
import type { Pkm } from "../../../types/enum/Pokemon"

/** Matches the UnlockMode option of the Archipelago world. */
export enum UnlockMode {
  FAMILY = 0,
  SYNERGY = 1,
  RARITY = 2
}

export function computeUnlockedFamilies(
  received: ReadonlyArray<{ name: string }>,
  mode: UnlockMode
): Pkm[] {
  const names = new Set(received.map((i) => i.name))
  switch (mode) {
    case UnlockMode.SYNERGY: {
      const synergies = new Set(
        pacData.synergies.filter((s) => names.has(s.item)).map((s) => s.key)
      )
      return pacData.families
        .filter((f) => f.types.some((t) => synergies.has(t)))
        .map((f) => f.key as Pkm)
    }
    case UnlockMode.RARITY: {
      const tiers =
        1 + received.filter((i) => i.name === "Progressive Rarity").length
      const rarities = new Set(pacData.shop_rarities.slice(0, tiers))
      return pacData.families
        .filter((f) => rarities.has(f.rarity))
        .map((f) => f.key as Pkm)
    }
    default:
      return pacData.families
        .filter((f) => names.has(f.item))
        .map((f) => f.key as Pkm)
  }
}

export const TOTAL_FAMILIES = pacData.families.length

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
