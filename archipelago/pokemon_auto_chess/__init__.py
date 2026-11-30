"""Archipelago world for Pokemon Auto Chess (https://pokemon-auto-chess.com).

Archipelago runs are played as a series of solo games against bots. Items unlock Pokemon in the
shop (by family, synergy or rarity, see UnlockMode), and checks are milestones reached in those
games. Item and location ids come from data/pac_data.json; regenerate it with
`npx tsx gen/export-archipelago-data.ts` from the game repository.
"""

import logging
import math
from typing import Any, Callable, Dict, List, Tuple

from BaseClasses import Item, ItemClassification, Location, Region, Tutorial
from worlds.AutoWorld import WebWorld, World

from .gamedata import (
    BADGES,
    CRAFTABLE_ITEMS,
    FAMILIES,
    FILLER,
    GAME_VERSION,
    ITEM_IDS,
    LOCATION_IDS,
    MAX_WIN_CHECKS,
    PICKS,
    PROGRESSIVE,
    PVE_STAGES,
    REGIONAL_FAMILY_ITEMS,
    STAGE_CHECKS,
    SYNERGIES,
    TRAPS,
)
from .options import Goal, PACOptions, UnlockMode, option_groups
from .rules import PACLogic, synergy_master_candidates, tier_possible

GAME = "Pokemon Auto Chess"
VICTORY = "Victory"
GOAL_LOCATION = "Goal"

logger = logging.getLogger(GAME)


class PACItem(Item):
    game = GAME


class PACLocation(Location):
    game = GAME


class PACWeb(WebWorld):
    theme = "grass"
    option_groups = option_groups
    tutorials = [
        Tutorial(
            "Multiworld Setup Guide",
            "How to play Pokemon Auto Chess with Archipelago.",
            "English",
            "setup_en.md",
            "setup/en",
            ["Pokemon Auto Chess contributors"],
        )
    ]


def _item_groups() -> Dict[str, set]:
    groups: Dict[str, set] = {
        "Families": {f.item_name for f in FAMILIES},
        "Synergies": {s.item_name for s in SYNERGIES},
        "Badges": set(BADGES),
        "Filler": set(FILLER),
        "Traps": set(TRAPS),
        "Regional Families": set(REGIONAL_FAMILY_ITEMS),
        "Picks": set(PICKS),
    }
    for rarity in ("COMMON", "UNCOMMON", "RARE", "EPIC", "ULTRA"):
        groups[f"{rarity.title()} Families"] = {f.item_name for f in FAMILIES if f.rarity == rarity}
    return groups


def _location_groups() -> Dict[str, set]:
    return {
        "Stages": {f"Reach Stage {s}" for s in STAGE_CHECKS},
        "PvE": {p.location_name for p in PVE_STAGES},
        "Wins": {f"Win Game {n}" for n in range(1, MAX_WIN_CHECKS + 1)},
        "Top 4": {f"Top 4 Finish {n}" for n in range(1, MAX_WIN_CHECKS + 1)},
        "Synergy Tiers": {s.tier_location(t) for s in SYNERGIES for t in range(1, len(s.thresholds) + 1)},
        "Crafting": {f"Craft {i}" for i in CRAFTABLE_ITEMS},
        "Evolutions": {f.evolve_location for f in FAMILIES},
    }


class PACWorld(World):
    """Pokemon Auto Chess is a free, fan-made auto battler. Recruit Pokemon from a shared shop, build
    synergies, and outlast seven other trainers. In Archipelago, your shop starts nearly empty and
    every Pokemon family has to be found in the multiworld."""

    game = GAME
    web = PACWeb()
    options_dataclass = PACOptions
    options: PACOptions

    item_name_to_id = ITEM_IDS
    location_name_to_id = LOCATION_IDS
    item_name_groups = _item_groups()
    location_name_groups = _location_groups()

    topology_present = False

    def generate_early(self) -> None:
        self.logic = PACLogic(self)
        opts = self.options

        if opts.goal == Goal.option_synergy_master:
            tier = opts.synergy_master_tier.value
            possible = len(synergy_master_candidates(tier))
            if opts.synergy_master_count.value > possible:
                logger.warning(
                    f"{self.player_name}: only {possible} synergies can reach tier {tier}, "
                    f"lowering synergy_master_count from {opts.synergy_master_count.value}."
                )
                opts.synergy_master_count.value = possible

        if opts.goal == Goal.option_full_evolutions and opts.evolutions_required.value > len(FAMILIES):
            opts.evolutions_required.value = len(FAMILIES)

        self.starting_items: List[str] = self._pick_starting_items()

    def _pick_starting_items(self) -> List[str]:
        mode = self.options.unlock_mode.value
        if mode == UnlockMode.option_family:
            count = min(self.options.starting_families.value, len(FAMILIES))
            commons = [f for f in FAMILIES if f.rarity == "COMMON"]
            early = [f for f in FAMILIES if f.rarity in ("COMMON", "UNCOMMON")]
            picked = self.random.sample(commons, min(math.ceil(count / 2), len(commons)))
            rest = [f for f in early if f not in picked]
            if count - len(picked) > len(rest):
                rest = [f for f in FAMILIES if f not in picked]
            picked += self.random.sample(rest, count - len(picked))
            return [f.item_name for f in picked]

        if mode == UnlockMode.option_synergy:
            count = min(self.options.starting_synergies.value, len(SYNERGIES))

            def commons_covered(synergies) -> int:
                keys = {s.key for s in synergies}
                return sum(1 for f in FAMILIES if f.rarity == "COMMON" and keys.intersection(f.types))

            # Early shops are mostly Common, so make sure enough Common families are offered.
            best = self.random.sample(SYNERGIES, count)
            for _ in range(100):
                if commons_covered(best) >= 4:
                    break
                candidate = self.random.sample(SYNERGIES, count)
                if commons_covered(candidate) > commons_covered(best):
                    best = candidate
            return [s.item_name for s in best]

        return []  # rarity mode: Common is always unlocked

    # --- Items ------------------------------------------------------------

    def create_item(self, name: str) -> PACItem:
        if name in FILLER:
            classification = ItemClassification.filler
        elif name in TRAPS:
            classification = ItemClassification.trap
        elif name in PICKS or name in REGIONAL_FAMILY_ITEMS:
            # extra power the logic never counts on
            classification = ItemClassification.useful
        else:
            classification = ItemClassification.progression
        return PACItem(name, classification, self.item_name_to_id[name], self.player)

    def get_filler_item_name(self) -> str:
        if self.random.randint(1, 100) <= self.options.trap_percentage.value:
            return self.random.choice(TRAPS)
        return self.random.choice(FILLER)

    def _progression_pool(self) -> List[str]:
        mode = self.options.unlock_mode.value
        if mode == UnlockMode.option_family:
            pool = [f.item_name for f in FAMILIES]
        elif mode == UnlockMode.option_synergy:
            pool = [s.item_name for s in SYNERGIES]
        else:
            pool = ["Progressive Rarity"] * 4  # Uncommon, Rare, Epic, Ultra
        for name in self.starting_items:
            pool.remove(name)
        if self.options.goal == Goal.option_gym_badges:
            pool += BADGES
        pool += ["Progressive Shop Slot"] * self.options.progressive_shop_slots.value
        pool += ["Progressive Max Level"] * self.options.progressive_max_levels.value
        if mode == UnlockMode.option_family and self.options.regional_families:
            pool += REGIONAL_FAMILY_ITEMS
        if self.options.pick_items:
            pool += PICKS
        return pool

    def create_items(self) -> None:
        for name in self.starting_items:
            self.multiworld.push_precollected(self.create_item(name))

        pool = self._progression_pool()
        slots = len(self.multiworld.get_unfilled_locations(self.player))
        if len(pool) > slots:
            # Not enough checks for every unlock: hand out the extra unlocks at the start.
            unlocks = [n for n in pool if n not in BADGES and n not in PROGRESSIVE]
            extra = self.random.sample(unlocks, len(pool) - slots)
            logger.warning(
                f"{self.player_name}: {len(pool)} items but only {slots} checks, "
                f"starting with {len(extra)} extra unlocks. Enable more checks to avoid this."
            )
            for name in extra:
                pool.remove(name)
                self.multiworld.push_precollected(self.create_item(name))
                self.starting_items.append(name)

        items = [self.create_item(n) for n in pool]
        items += [self.create_filler() for _ in range(slots - len(items))]
        self.multiworld.itempool += items

    # --- Locations --------------------------------------------------------

    def _locations(self) -> List[Tuple[str, Callable]]:
        opts = self.options
        logic = self.logic
        max_stage = opts.max_stage.value
        locations: List[Tuple[str, Callable]] = []

        locations += [(f"Reach Stage {s}", logic.reach_stage(s)) for s in STAGE_CHECKS if s <= max_stage]
        locations += [(p.location_name, logic.reach_stage(p.turn)) for p in PVE_STAGES if p.turn <= max_stage]
        locations += [(f"Win Game {n}", logic.win(n)) for n in range(1, opts.win_checks.value + 1)]
        locations += [(f"Top 4 Finish {n}", logic.top4(n)) for n in range(1, opts.top4_checks.value + 1)]
        if opts.synergy_tier_checks:
            for s in SYNERGIES:
                for tier in range(1, len(s.thresholds) + 1):
                    if tier_possible(s, tier, opts.synergy_max_threshold.value):
                        locations.append((s.tier_location(tier), logic.synergy_tier(s, tier)))
        if opts.craft_checks:
            locations += [(f"Craft {i}", logic.craft()) for i in CRAFTABLE_ITEMS]
        if opts.evolve_checks:
            locations += [(f.evolve_location, logic.evolve(f)) for f in FAMILIES]
        return locations

    def _goal_rule(self) -> Callable:
        opts = self.options
        if opts.goal == Goal.option_gym_badges:
            return self.logic.goal_gym_badges(BADGES, opts.badges_required.value)
        if opts.goal == Goal.option_synergy_master:
            return self.logic.goal_synergy_master(opts.synergy_master_tier.value, opts.synergy_master_count.value)
        if opts.goal == Goal.option_full_evolutions:
            return self.logic.goal_full_evolutions(opts.evolutions_required.value)
        return self.logic.goal_win_games(opts.goal_wins.value)

    def create_regions(self) -> None:
        menu = Region("Menu", self.player, self.multiworld)
        games = Region("Solo Games", self.player, self.multiworld)
        self.multiworld.regions += [menu, games]
        menu.connect(games)

        for name, rule in self._locations():
            location = PACLocation(self.player, name, self.location_name_to_id[name], games)
            location.access_rule = rule
            games.locations.append(location)

        goal = PACLocation(self.player, GOAL_LOCATION, None, games)
        goal.access_rule = self._goal_rule()
        goal.place_locked_item(PACItem(VICTORY, ItemClassification.progression, None, self.player))
        games.locations.append(goal)

    def set_rules(self) -> None:
        self.multiworld.completion_condition[self.player] = lambda state: state.has(VICTORY, self.player)

    # --- Client -----------------------------------------------------------

    def fill_slot_data(self) -> Dict[str, Any]:
        return {
            "game_version": GAME_VERSION,
            **self.options.as_dict(
                "unlock_mode",
                "goal",
                "goal_wins",
                "badges_required",
                "synergy_master_tier",
                "synergy_master_count",
                "evolutions_required",
                "max_stage",
                "progressive_shop_slots",
                "progressive_max_levels",
                "regional_families",
                "pick_items",
                "logic_difficulty",
                "death_link",
                "death_link_damage",
            ),
        }
