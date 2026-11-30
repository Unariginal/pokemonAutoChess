/*
Tracker for an Archipelago slot: which checks are done, which are reachable with the items received
so far ("in logic"), and how far along the goal is.

The rules are a port of the Archipelago world's logic (archipelago/pokemon_auto_chess/rules.py), so
"in logic" here means the same thing it meant when the seed was generated. Keep the two in sync.
Kept free of browser APIs so it can be tested.
*/
import pacData from "../../../../archipelago/pokemon_auto_chess/data/pac_data.json"
import { computeUnlockedFamilies, type UnlockOptions } from "./unlocks"

export type CheckStatus = "done" | "in_logic" | "out_of_logic"

export type TrackerSectionId =
  | "stages"
  | "pve"
  | "wins"
  | "top4"
  | "synergies"
  | "crafting"
  | "evolutions"
  | "other"

/** What a check needs to be in logic, to explain why it is not. */
export interface Requirement {
  /** Shop families needed (the logic's stand-in for how strong you can be). */
  families: number
  shopSlots: number
  maxLevels: number
  /** Synergy tiers: families of that synergy and the max level the tier needs. */
  synergy?: { key: string; families: number; level: number }
  /** Evolutions: the family itself must be unlocked. */
  family?: string
}

export interface TrackerCheck {
  name: string
  status: CheckStatus
  section: TrackerSectionId
  /** Short label for a tile: a stage or game number, a tier... */
  label: string
  /** Synergy, item or family key, for the tile's icon. */
  key?: string
  requirement?: Requirement
}

export interface TrackerOptions extends UnlockOptions {
  logic_difficulty?: number
  progressive_shop_slots?: number
  progressive_max_levels?: number
  /** Seeds from before the progressive counts were options: 2 of each when on. */
  progressive_upgrades?: number
}

type Family = (typeof pacData.families)[number]
type Synergy = (typeof pacData.synergies)[number]

const MAX_LEVEL = pacData.max_level
const SHOP_SLOTS = 6
const UPGRADES_FULL_SHARE = 0.5
const LEGACY_PROGRESSIVE_ITEMS = 2
/** The logic only counts regular families; regional ones are a bonus. */
const TOTAL_FAMILIES = pacData.families.length
const DIFFICULTY_MULTIPLIER = [1.25, 1.0, 0.75]
const DIFFICULTY_SYNERGY_SLACK = [2, 1, 0]
const EVOLVE_POWER: Record<string, number> = {
  COMMON: 0.1,
  UNCOMMON: 0.15,
  RARE: 0.2,
  EPIC: 0.25,
  ULTRA: 0.3
}
const NORMAL_DIFFICULTY = 1

/** Synergies some shop family has: the only ones with items and checks. */
export const TRACKED_SYNERGIES = pacData.synergies.filter(
  (s) => s.shop_families > 0
)

const stageShare = (turn: number) => (turn <= 5 ? 0 : (turn / 40) * 0.5)
const top4Share = (n: number) => Math.min(0.2 + 0.01 * (n - 1), 0.6)
const winShare = (n: number) => Math.min(0.3 + 0.01 * (n - 1), 0.7)

export function tierPossible(
  synergy: Synergy,
  tier: number,
  maxThreshold = MAX_LEVEL
) {
  if (tier > synergy.thresholds.length) return false
  const threshold = synergy.thresholds[tier - 1]
  return threshold <= Math.min(maxThreshold, MAX_LEVEL, synergy.shop_families)
}

/** The tier a synergy needs for the synergy_master goal: the chosen tier, or its max if it has fewer. */
export function synergyMasterTier(synergy: Synergy, tier: number) {
  return Math.min(tier, synergy.thresholds.length)
}

/** What the received items make reachable, following the world's rules. */
export class TrackerLogic {
  private readonly unlocked: Set<string>
  private readonly counts = new Map<string, number>()
  private readonly multiplier: number
  private readonly slack: number
  private readonly lockedShopSlots: number
  private readonly lockedLevels: number

  constructor(
    received: ReadonlyArray<{ name: string }>,
    options: TrackerOptions
  ) {
    for (const { name } of received) {
      this.counts.set(name, (this.counts.get(name) ?? 0) + 1)
    }
    const regular = new Set(pacData.families.map((f) => f.key))
    this.unlocked = new Set(
      computeUnlockedFamilies(received, options).filter((key) =>
        regular.has(key)
      )
    )
    const difficulty = options.logic_difficulty ?? NORMAL_DIFFICULTY
    this.multiplier = DIFFICULTY_MULTIPLIER[difficulty] ?? 1
    this.slack = DIFFICULTY_SYNERGY_SLACK[difficulty] ?? 1
    const legacy = options.progressive_upgrades ? LEGACY_PROGRESSIVE_ITEMS : 0
    this.lockedShopSlots = options.progressive_shop_slots ?? legacy
    this.lockedLevels = options.progressive_max_levels ?? legacy
  }

  count(item: string) {
    return this.counts.get(item) ?? 0
  }

  get familyCount() {
    return this.unlocked.size
  }

  get maxLevel() {
    return (
      MAX_LEVEL -
      Math.max(0, this.lockedLevels - this.count("Progressive Max Level"))
    )
  }

  get shopSlots() {
    return (
      SHOP_SLOTS -
      Math.max(0, this.lockedShopSlots - this.count("Progressive Shop Slot"))
    )
  }

  synergyFamilyCount(synergy: string) {
    return pacData.families.filter(
      (f) => this.unlocked.has(f.key) && f.types.includes(synergy)
    ).length
  }

  hasFamily(key: string) {
    return this.unlocked.has(key)
  }

  familiesNeeded(share: number) {
    return Math.ceil(TOTAL_FAMILIES * Math.min(share * this.multiplier, 0.9))
  }

  /** Progressive upgrades the logic expects back for a check asking for this share of families. */
  upgradesNeeded(share: number) {
    const needed = Math.min(1, share / UPGRADES_FULL_SHARE)
    return {
      shopSlots: Math.floor(this.lockedShopSlots * needed),
      maxLevels: Math.floor(this.lockedLevels * needed)
    }
  }

  hasPower(share: number) {
    if (share <= 0) return true
    const upgrades = this.upgradesNeeded(share)
    return (
      this.familyCount >= this.familiesNeeded(share) &&
      this.count("Progressive Shop Slot") >= upgrades.shopSlots &&
      this.count("Progressive Max Level") >= upgrades.maxLevels
    )
  }

  canReachSynergyTier(synergy: Synergy, tier: number) {
    const threshold = synergy.thresholds[tier - 1]
    const needed = Math.min(threshold + this.slack, synergy.shop_families)
    return (
      this.maxLevel >= threshold &&
      this.synergyFamilyCount(synergy.key) >= needed &&
      this.hasPower(stageShare(5 + 5 * tier))
    )
  }

  canFullyEvolve(family: Family) {
    return (
      this.hasFamily(family.key) && this.hasPower(EVOLVE_POWER[family.rarity])
    )
  }

  powerRequirement(share: number): Requirement {
    return {
      families: share > 0 ? this.familiesNeeded(share) : 0,
      ...(share > 0
        ? this.upgradesNeeded(share)
        : { shopSlots: 0, maxLevels: 0 })
    }
  }

  synergyRequirement(synergy: Synergy, tier: number): Requirement {
    const threshold = synergy.thresholds[tier - 1]
    return {
      ...this.powerRequirement(stageShare(5 + 5 * tier)),
      synergy: {
        key: synergy.key,
        families: Math.min(threshold + this.slack, synergy.shop_families),
        level: threshold
      }
    }
  }
}

interface LocationRule {
  section: TrackerSectionId
  label: string
  key?: string
  inLogic: (logic: TrackerLogic) => boolean
  requirement: (logic: TrackerLogic) => Requirement
}

function powerRule(
  section: TrackerSectionId,
  label: string,
  share: number,
  key?: string
): LocationRule {
  return {
    section,
    label,
    key,
    inLogic: (logic) => logic.hasPower(share),
    requirement: (logic) => logic.powerRequirement(share)
  }
}

/** Every location the world can create, with its section and rule. */
const LOCATION_RULES = new Map<string, LocationRule>()
for (const [turn, name] of Object.entries(pacData.stage_locations)) {
  LOCATION_RULES.set(name, powerRule("stages", turn, stageShare(Number(turn))))
}
for (const pve of pacData.pve_stages) {
  LOCATION_RULES.set(
    pve.location,
    powerRule("pve", String(pve.turn), stageShare(pve.turn))
  )
}
pacData.win_locations.forEach((name, i) =>
  LOCATION_RULES.set(name, powerRule("wins", String(i + 1), winShare(i + 1)))
)
pacData.top4_locations.forEach((name, i) =>
  LOCATION_RULES.set(name, powerRule("top4", String(i + 1), top4Share(i + 1)))
)
for (const synergy of TRACKED_SYNERGIES) {
  synergy.tier_locations.forEach((name, i) =>
    LOCATION_RULES.set(name, {
      section: "synergies",
      label: String(i + 1),
      key: synergy.key,
      inLogic: (logic) => logic.canReachSynergyTier(synergy, i + 1),
      requirement: (logic) => logic.synergyRequirement(synergy, i + 1)
    })
  )
}
for (const item of pacData.craftable_items) {
  // components come from carousels and PvE rewards: a few stages in
  LOCATION_RULES.set(
    item.location,
    powerRule("crafting", item.name, stageShare(10), item.key)
  )
}
for (const family of pacData.families) {
  LOCATION_RULES.set(family.evolve_location, {
    section: "evolutions",
    label: family.name,
    key: family.key,
    inLogic: (logic) => logic.canFullyEvolve(family),
    requirement: (logic) => ({
      ...logic.powerRequirement(EVOLVE_POWER[family.rarity]),
      family: family.key
    })
  })
}

/** Sections in display order, so tiles keep the order of the data (stage 5 before 10...). */
export const SECTION_ORDER: TrackerSectionId[] = [
  "stages",
  "pve",
  "wins",
  "top4",
  "synergies",
  "crafting",
  "evolutions",
  "other"
]
const LOCATION_ORDER = new Map(
  [...LOCATION_RULES.keys()].map((name, i) => [name, i])
)

export interface TrackerSection {
  id: TrackerSectionId
  checks: TrackerCheck[]
  done: number
  inLogic: number
}

/** The checks of this slot, sorted into sections with their status. */
export function buildTracker(
  logic: TrackerLogic,
  checked: Iterable<string>,
  missing: Iterable<string>
): TrackerSection[] {
  const checks: TrackerCheck[] = []
  const add = (name: string, done: boolean) => {
    const rule = LOCATION_RULES.get(name)
    if (!rule) {
      // a location this build doesn't know (newer or older data): nothing to judge it by
      checks.push({
        name,
        section: "other",
        label: name,
        status: done ? "done" : "in_logic"
      })
      return
    }
    const inLogic = rule.inLogic(logic)
    checks.push({
      name,
      section: rule.section,
      label: rule.label,
      key: rule.key,
      status: done ? "done" : inLogic ? "in_logic" : "out_of_logic",
      requirement: done || inLogic ? undefined : rule.requirement(logic)
    })
  }
  for (const name of checked) add(name, true)
  for (const name of missing) add(name, false)
  checks.sort(
    (a, b) =>
      (LOCATION_ORDER.get(a.name) ?? Infinity) -
        (LOCATION_ORDER.get(b.name) ?? Infinity) || a.name.localeCompare(b.name)
  )

  return SECTION_ORDER.map((id) => {
    const inSection = checks.filter((c) => c.section === id)
    return {
      id,
      checks: inSection,
      done: inSection.filter((c) => c.status === "done").length,
      inLogic: inSection.filter((c) => c.status === "in_logic").length
    }
  }).filter((s) => s.checks.length > 0)
}

// --- Goal ------------------------------------------------------------------

/** Matches the Goal option of the Archipelago world. */
export enum TrackerGoal {
  WIN_GAMES = 0,
  GYM_BADGES = 1,
  SYNERGY_MASTER = 2,
  FULL_EVOLUTIONS = 3
}

export interface GoalOptions {
  goal: number
  goal_wins: number
  badges_required: number
  synergy_master_tier: number
  synergy_master_count: number
  evolutions_required: number
}

export interface GoalProgress {
  wins: number
  synergyTiers: { [synergy: string]: number }
  evolved: string[]
  goalDone: boolean
}

export interface GoalStatus {
  goal: TrackerGoal
  status: CheckStatus
  /** How far along the main counter is. */
  current: number
  required: number
  /** Gym badges: a win is still needed once the badges are in. */
  needsWin?: boolean
  /** Synergy master: each synergy that can count, with its tier reached and needed. */
  synergies?: Array<{
    key: string
    reached: number
    needed: number
    inLogic: boolean
  }>
}

export function goalStatus(
  logic: TrackerLogic,
  options: GoalOptions,
  progress: GoalProgress,
  badges: string[]
): GoalStatus {
  const status = (reached: boolean, inLogic: boolean): CheckStatus =>
    progress.goalDone || reached
      ? "done"
      : inLogic
        ? "in_logic"
        : "out_of_logic"

  switch (options.goal as TrackerGoal) {
    case TrackerGoal.GYM_BADGES: {
      const have = badges.filter((b) => logic.count(b) > 0).length
      const required = options.badges_required
      return {
        goal: TrackerGoal.GYM_BADGES,
        status: status(false, have >= required && logic.hasPower(winShare(10))),
        current: have,
        required,
        needsWin: have >= required
      }
    }
    case TrackerGoal.SYNERGY_MASTER: {
      const tier = options.synergy_master_tier
      const synergies = TRACKED_SYNERGIES.map((s) => ({
        synergy: s,
        needed: synergyMasterTier(s, tier)
      }))
        .filter(({ synergy, needed }) => tierPossible(synergy, needed))
        .map(({ synergy, needed }) => ({
          key: synergy.key,
          reached: progress.synergyTiers[synergy.key] ?? 0,
          needed,
          inLogic: logic.canReachSynergyTier(synergy, needed)
        }))
      const reached = synergies.filter((s) => s.reached >= s.needed).length
      const reachable = synergies.filter(
        (s) => s.reached >= s.needed || s.inLogic
      ).length
      return {
        goal: TrackerGoal.SYNERGY_MASTER,
        status: status(
          reached >= options.synergy_master_count,
          reachable >= options.synergy_master_count
        ),
        current: reached,
        required: options.synergy_master_count,
        synergies
      }
    }
    case TrackerGoal.FULL_EVOLUTIONS: {
      const evolved = new Set(progress.evolved)
      const reachable = pacData.families.filter(
        (f) => evolved.has(f.key) || logic.canFullyEvolve(f)
      ).length
      return {
        goal: TrackerGoal.FULL_EVOLUTIONS,
        status: status(
          evolved.size >= options.evolutions_required,
          reachable >= options.evolutions_required
        ),
        current: evolved.size,
        required: options.evolutions_required
      }
    }
    default:
      return {
        goal: TrackerGoal.WIN_GAMES,
        status: status(
          progress.wins >= options.goal_wins,
          logic.hasPower(winShare(options.goal_wins))
        ),
        current: progress.wins,
        required: options.goal_wins
      }
  }
}
