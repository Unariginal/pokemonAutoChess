"""Logic for Pokemon Auto Chess.

The game is a roguelite with random shops, so the logic can't guarantee any one board.
It uses the number of shop families you can be offered as a stand-in for how strong you can be,
and asks for more of them the further a check is into a game.
"""

import math
from typing import TYPE_CHECKING, Callable, Dict, List, Tuple

from BaseClasses import CollectionState

from .gamedata import FAMILIES, MAX_LEVEL, RARITY_MASKS, SHOP_RARITIES, SYNERGIES, SYNERGY_MASKS, Family, Synergy
from .options import LogicDifficulty, UnlockMode

if TYPE_CHECKING:
    from . import PACWorld

Rule = Callable[[CollectionState], bool]

TOTAL_FAMILIES = len(FAMILIES)

DIFFICULTY_MULTIPLIER = {
    LogicDifficulty.option_easy: 1.25,
    LogicDifficulty.option_normal: 1.0,
    LogicDifficulty.option_hard: 0.75,
}
# Extra families of a synergy, beyond its threshold, before a tier is in logic.
DIFFICULTY_SYNERGY_SLACK = {
    LogicDifficulty.option_easy: 2,
    LogicDifficulty.option_normal: 1,
    LogicDifficulty.option_hard: 0,
}
# Share of all families needed to fully evolve a family of each rarity.
EVOLVE_POWER = {"COMMON": 0.10, "UNCOMMON": 0.15, "RARE": 0.20, "EPIC": 0.25, "ULTRA": 0.30}

SHOP_SLOTS = 6
# The family share at which every progressive upgrade is expected back (the share for stage 40).
UPGRADES_FULL_SHARE = 0.5


def synergy_master_tier(synergy: Synergy, tier: int) -> int:
    """The tier a synergy needs for the synergy_master goal: the chosen tier, or its max tier if it has fewer."""
    return min(tier, len(synergy.thresholds))


def synergy_master_candidates(tier: int) -> List[Tuple[Synergy, int]]:
    """Synergies that can count toward the synergy_master goal, with the tier each one needs."""
    return [(s, synergy_master_tier(s, tier)) for s in SYNERGIES if tier_possible(s, synergy_master_tier(s, tier))]


def tier_possible(synergy: Synergy, tier: int, max_threshold: int = MAX_LEVEL) -> bool:
    """Whether the regular shop has enough families of this synergy to ever reach this tier."""
    if tier > len(synergy.thresholds):
        return False
    threshold = synergy.thresholds[tier - 1]
    return threshold <= min(max_threshold, MAX_LEVEL, synergy.shop_families)


class PACLogic:
    def __init__(self, world: "PACWorld"):
        self.player = world.player
        self.mode = world.options.unlock_mode.value
        self.multiplier = DIFFICULTY_MULTIPLIER[world.options.logic_difficulty.value]
        self.slack = DIFFICULTY_SYNERGY_SLACK[world.options.logic_difficulty.value]
        self.locked_shop_slots = world.options.progressive_shop_slots.value
        self.locked_levels = world.options.progressive_max_levels.value
        self._synergy_family_items: Dict[str, List[str]] = {
            s.key: [f.item_name for f in FAMILIES if s.key in f.types] for s in SYNERGIES
        }

    # --- What the player can be offered ---------------------------------

    def family_mask(self, state: CollectionState) -> int:
        """Bitmask of the families that can show up in the shop (synergy and rarity modes)."""
        if self.mode == UnlockMode.option_synergy:
            mask = 0
            for s in SYNERGIES:
                if state.has(s.item_name, self.player):
                    mask |= SYNERGY_MASKS[s.key]
            return mask
        tiers = 1 + state.count("Progressive Rarity", self.player)
        mask = 0
        for rarity in SHOP_RARITIES[:tiers]:
            mask |= RARITY_MASKS[rarity]
        return mask

    def family_count(self, state: CollectionState) -> int:
        if self.mode == UnlockMode.option_family:
            return state.count_group("Families", self.player)
        return self.family_mask(state).bit_count()

    def synergy_family_count(self, state: CollectionState, synergy: Synergy) -> int:
        if self.mode == UnlockMode.option_family:
            return state.count_from_list(self._synergy_family_items[synergy.key], self.player)
        return (self.family_mask(state) & SYNERGY_MASKS[synergy.key]).bit_count()

    def has_family(self, state: CollectionState, family: Family) -> bool:
        if self.mode == UnlockMode.option_family:
            return state.has(family.item_name, self.player)
        return bool(self.family_mask(state) >> family.bit & 1)

    def max_level(self, state: CollectionState) -> int:
        missing = max(0, self.locked_levels - state.count("Progressive Max Level", self.player))
        return MAX_LEVEL - missing

    def shop_slots(self, state: CollectionState) -> int:
        missing = max(0, self.locked_shop_slots - state.count("Progressive Shop Slot", self.player))
        return SHOP_SLOTS - missing

    # --- Requirements ---------------------------------------------------

    def families_needed(self, share: float) -> int:
        return math.ceil(TOTAL_FAMILIES * min(share * self.multiplier, 0.9))

    def has_power(self, state: CollectionState, share: float) -> bool:
        if share <= 0:
            return True
        return self.family_count(state) >= self.families_needed(share) and self.has_upgrades(state, share)

    def has_upgrades(self, state: CollectionState, share: float) -> bool:
        """Later checks need progressive upgrades back: none early on, all of them by the time a check
        asks for UPGRADES_FULL_SHARE of the families (stage 40). The opening stays as open as without them."""
        needed = min(1.0, share / UPGRADES_FULL_SHARE)
        return state.count("Progressive Shop Slot", self.player) >= math.floor(
            self.locked_shop_slots * needed
        ) and state.count("Progressive Max Level", self.player) >= math.floor(self.locked_levels * needed)

    @staticmethod
    def stage_share(turn: int) -> float:
        """The first stages are always playable; after that, half of all families by stage 40."""
        return 0.0 if turn <= 5 else turn / 40 * 0.5

    def reach_stage(self, turn: int) -> Rule:
        share = self.stage_share(turn)
        return lambda state: self.has_power(state, share)

    @staticmethod
    def top4_share(n: int) -> float:
        return min(0.20 + 0.01 * (n - 1), 0.6)

    @staticmethod
    def win_share(n: int) -> float:
        return min(0.30 + 0.01 * (n - 1), 0.7)

    def top4(self, n: int) -> Rule:
        share = self.top4_share(n)
        return lambda state: self.has_power(state, share)

    def win(self, n: int) -> Rule:
        share = self.win_share(n)
        return lambda state: self.has_power(state, share)

    def craft(self) -> Rule:
        # Components come from carousels and PvE rewards, so it's about getting a few stages in.
        return self.reach_stage(10)

    def can_reach_synergy_tier(self, state: CollectionState, synergy: Synergy, tier: int) -> bool:
        threshold = synergy.thresholds[tier - 1]
        needed = min(threshold + self.slack, synergy.shop_families)
        return (
            self.max_level(state) >= threshold
            and self.synergy_family_count(state, synergy) >= needed
            and self.has_power(state, self.stage_share(5 + 5 * tier))
        )

    def synergy_tier(self, synergy: Synergy, tier: int) -> Rule:
        return lambda state: self.can_reach_synergy_tier(state, synergy, tier)

    def can_fully_evolve(self, state: CollectionState, family: Family) -> bool:
        return self.has_family(state, family) and self.has_power(state, EVOLVE_POWER[family.rarity])

    def evolve(self, family: Family) -> Rule:
        return lambda state: self.can_fully_evolve(state, family)

    # --- Goals ----------------------------------------------------------

    def goal_win_games(self, wins: int) -> Rule:
        return self.win(wins)

    def goal_gym_badges(self, badges: List[str], required: int) -> Rule:
        win = self.win(10)
        return lambda state: state.has_from_list(badges, self.player, required) and win(state)

    def goal_synergy_master(self, tier: int, count: int) -> Rule:
        candidates = synergy_master_candidates(tier)

        def rule(state: CollectionState) -> bool:
            reached = 0
            for s, needed_tier in candidates:
                if self.can_reach_synergy_tier(state, s, needed_tier):
                    reached += 1
                    if reached >= count:
                        return True
            return False

        return rule

    def goal_full_evolutions(self, count: int) -> Rule:
        def rule(state: CollectionState) -> bool:
            reached = 0
            for f in FAMILIES:
                if self.can_fully_evolve(state, f):
                    reached += 1
                    if reached >= count:
                        return True
            return False

        return rule
