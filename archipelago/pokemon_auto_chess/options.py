from dataclasses import dataclass

from Options import (
    Choice,
    DeathLink,
    DefaultOnToggle,
    OptionGroup,
    PerGameCommonOptions,
    Range,
)


class UnlockMode(Choice):
    """How Pokemon are added to your shop.

    family: each evolution family is its own item (e.g. "Charmander Family").
    synergy: each synergy is an item; it unlocks every shop family that has that synergy (e.g. "Fire Pokemon").
    rarity: "Progressive Rarity" items unlock whole shop tiers, Common first, then Uncommon, Rare, Epic, Ultra.
    """

    display_name = "Unlock Mode"
    option_family = 0
    option_synergy = 1
    option_rarity = 2
    default = 0


class StartingFamilies(Range):
    """Family mode only: how many families you start with. At least half of them are Common."""

    display_name = "Starting Families"
    range_start = 4
    range_end = 40
    default = 10


class StartingSynergies(Range):
    """Synergy mode only: how many synergies you start with."""

    display_name = "Starting Synergies"
    range_start = 1
    range_end = 10
    default = 3


class Goal(Choice):
    """What you need to do to finish.

    win_games: win a number of games (Goal Wins).
    gym_badges: find Gym Badges in the multiworld, then win a game once you have enough (Badges Required).
    synergy_master: across all your games, reach a synergy tier on a number of different synergies
    (Synergy Master Tier, Synergy Master Count).
    full_evolutions: across all your games, fully evolve a number of different families (Evolutions Required).
    """

    display_name = "Goal"
    option_win_games = 0
    option_gym_badges = 1
    option_synergy_master = 2
    option_full_evolutions = 3
    default = 0


class GoalWins(Range):
    """win_games goal: how many games you need to win."""

    display_name = "Goal Wins"
    range_start = 1
    range_end = 30
    default = 5


class BadgesRequired(Range):
    """gym_badges goal: how many of the 8 Gym Badges you need before the winning game counts."""

    display_name = "Badges Required"
    range_start = 1
    range_end = 8
    default = 8


class SynergyMasterTier(Range):
    """synergy_master goal: the synergy tier you need to reach on each synergy.
    A synergy with fewer tiers than this counts once it reaches its highest tier, so tier 4 means "max it out"."""

    display_name = "Synergy Master Tier"
    range_start = 1
    range_end = 4
    default = 2


class SynergyMasterCount(Range):
    """synergy_master goal: how many different synergies need to reach that tier.
    Lowered automatically if not enough synergies can reach it."""

    display_name = "Synergy Master Count"
    range_start = 1
    range_end = 25
    default = 8


class EvolutionsRequired(Range):
    """full_evolutions goal: how many different families you need to fully evolve."""

    display_name = "Evolutions Required"
    range_start = 1
    range_end = 60
    default = 15


class MaxStage(Range):
    """The latest stage that has checks ("Reach Stage X" and PvE rounds).
    A solo game ends as soon as every bot is out, so very late stages are often never played."""

    display_name = "Max Stage"
    range_start = 10
    range_end = 40
    default = 30


class WinChecks(Range):
    """How many "Win Game N" checks there are."""

    display_name = "Win Checks"
    range_start = 0
    range_end = 30
    default = 10


class Top4Checks(Range):
    """How many "Top 4 Finish N" checks there are."""

    display_name = "Top 4 Checks"
    range_start = 0
    range_end = 30
    default = 10


class SynergyTierChecks(DefaultOnToggle):
    """Add a check for reaching each tier of each synergy."""

    display_name = "Synergy Tier Checks"


class SynergyMaxThreshold(Range):
    """Synergy tiers that need more Pokemon on the board than this have no check."""

    display_name = "Synergy Max Threshold"
    range_start = 2
    range_end = 9
    default = 6


class CraftChecks(DefaultOnToggle):
    """Add a check for crafting each completed item for the first time."""

    display_name = "Craft Checks"


class EvolveChecks(DefaultOnToggle):
    """Add a check for fully evolving each shop family."""

    display_name = "Evolve Checks"


class ProgressiveShopSlots(Range):
    """How many "Progressive Shop Slot" items there are. You start with that many of the 6 shop slots
    locked, and each item opens one. 0 turns them off; at least one slot is always open."""

    display_name = "Progressive Shop Slots"
    range_start = 0
    range_end = 5
    default = 0


class ProgressiveMaxLevels(Range):
    """How many "Progressive Max Level" items there are. Your max level starts that much below 9, and each
    item raises it by one. 0 turns them off; the max level never starts below 3."""

    display_name = "Progressive Max Levels"
    range_start = 0
    range_end = 6
    default = 0


class DeathLinkDamage(Range):
    """With DeathLink on: how much HP you lose when someone else dies. 100 knocks you out of the game.
    You send a DeathLink when you are knocked out of a game."""

    display_name = "DeathLink Damage"
    range_start = 1
    range_end = 100
    default = 50


class RegionalFamilies(DefaultOnToggle):
    """Family mode only: regional Pokemon families (they only show up on maps of their region) are items
    too. Turned off, they are always available. In the other modes they come with their synergy or rarity."""

    display_name = "Regional Families"


class PickItems(DefaultOnToggle):
    """The additional picks, the stage 10 unique picks and the stage 20 legendary picks each need an item
    ("Additional Picks", "Unique Picks", "Legendary Picks"). Without it, that stage offers nothing."""

    display_name = "Pick Items"


class LogicDifficulty(Choice):
    """How many Pokemon the logic expects you to have before a check counts as reachable.
    easy: more Pokemon than normal. hard: fewer."""

    display_name = "Logic Difficulty"
    option_easy = 0
    option_normal = 1
    option_hard = 2
    default = 1


class TrapPercentage(Range):
    """Percentage of filler items that are replaced with traps."""

    display_name = "Trap Percentage"
    range_start = 0
    range_end = 100
    default = 10


@dataclass
class PACOptions(PerGameCommonOptions):
    unlock_mode: UnlockMode
    starting_families: StartingFamilies
    starting_synergies: StartingSynergies
    goal: Goal
    goal_wins: GoalWins
    badges_required: BadgesRequired
    synergy_master_tier: SynergyMasterTier
    synergy_master_count: SynergyMasterCount
    evolutions_required: EvolutionsRequired
    max_stage: MaxStage
    win_checks: WinChecks
    top4_checks: Top4Checks
    synergy_tier_checks: SynergyTierChecks
    synergy_max_threshold: SynergyMaxThreshold
    craft_checks: CraftChecks
    evolve_checks: EvolveChecks
    progressive_shop_slots: ProgressiveShopSlots
    progressive_max_levels: ProgressiveMaxLevels
    regional_families: RegionalFamilies
    pick_items: PickItems
    logic_difficulty: LogicDifficulty
    trap_percentage: TrapPercentage
    death_link: DeathLink
    death_link_damage: DeathLinkDamage


option_groups = [
    OptionGroup(
        "Unlocks",
        [
            UnlockMode,
            StartingFamilies,
            StartingSynergies,
            ProgressiveShopSlots,
            ProgressiveMaxLevels,
            RegionalFamilies,
            PickItems,
        ],
    ),
    OptionGroup("Goal", [Goal, GoalWins, BadgesRequired, SynergyMasterTier, SynergyMasterCount, EvolutionsRequired]),
    OptionGroup(
        "Checks",
        [MaxStage, WinChecks, Top4Checks, SynergyTierChecks, SynergyMaxThreshold, CraftChecks, EvolveChecks],
    ),
    OptionGroup("Difficulty", [LogicDifficulty, TrapPercentage]),
    OptionGroup("DeathLink", [DeathLink, DeathLinkDamage]),
]
