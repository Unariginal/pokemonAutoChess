"""Loads pac_data.json, which gen/export-archipelago-data.ts generates from the game."""

import json
import pkgutil
from typing import Dict, List, NamedTuple, Tuple

_raw = json.loads(pkgutil.get_data(__name__.rsplit(".", 1)[0], "data/pac_data.json").decode("utf-8"))


class Family(NamedTuple):
    key: str
    name: str
    rarity: str
    types: Tuple[str, ...]
    evolve_target: int
    bit: int  # position in the family bitmask used by the logic

    @property
    def item_name(self) -> str:
        return f"{self.name} Family"

    @property
    def evolve_location(self) -> str:
        return f"Fully Evolve {self.name}"


class Synergy(NamedTuple):
    key: str
    name: str
    thresholds: Tuple[int, ...]
    shop_families: int

    @property
    def item_name(self) -> str:
        return f"{self.name} Pokemon"

    def tier_location(self, tier: int) -> str:
        return f"{self.name} Synergy Tier {tier}"


class PvEStage(NamedTuple):
    turn: int
    name: str

    @property
    def location_name(self) -> str:
        return f"PvE Stage {self.turn}: {self.name}"


GAME_VERSION: str = _raw["game_version"]
MAX_LEVEL: int = _raw["max_level"]
SHOP_RARITIES: List[str] = _raw["shop_rarities"]
STAGE_CHECKS: List[int] = _raw["stage_checks"]
MAX_WIN_CHECKS: int = _raw["max_win_checks"]
BADGES: List[str] = _raw["badges"]
FILLER: List[str] = _raw["filler"]
TRAPS: List[str] = _raw["traps"]
PROGRESSIVE: List[str] = _raw["progressive"]
PICKS: List[str] = _raw["picks"]

FAMILIES: List[Family] = [
    Family(f["key"], f["name"], f["rarity"], tuple(f["types"]), f["evolve_target"], i)
    for i, f in enumerate(_raw["families"])
]
FAMILIES_BY_ITEM: Dict[str, Family] = {f.item_name: f for f in FAMILIES}

# Regional families only show up on maps of their region, so the logic never counts on them.
REGIONAL_FAMILY_ITEMS: List[str] = [f["item"] for f in _raw["regional_families"]]

ALL_SYNERGIES: List[Synergy] = [
    Synergy(s["key"], s["name"], tuple(s["thresholds"]), s["shop_families"]) for s in _raw["synergies"]
]
# Synergies no shop family has (Fossil, Stellar...) can't be unlocked or checked yet.
SYNERGIES: List[Synergy] = [s for s in ALL_SYNERGIES if s.shop_families > 0]

CRAFTABLE_ITEMS: List[str] = [i["name"] for i in _raw["craftable_items"]]
PVE_STAGES: List[PvEStage] = [PvEStage(p["turn"], p["name"]) for p in _raw["pve_stages"]]

ITEM_IDS: Dict[str, int] = _raw["item_ids"]
LOCATION_IDS: Dict[str, int] = _raw["location_ids"]

# Bitmasks over FAMILIES, so the logic can combine unlocks with cheap integer ops.
SYNERGY_MASKS: Dict[str, int] = {
    s.key: sum(1 << f.bit for f in FAMILIES if s.key in f.types) for s in ALL_SYNERGIES
}
RARITY_MASKS: Dict[str, int] = {
    r: sum(1 << f.bit for f in FAMILIES if f.rarity == r) for r in SHOP_RARITIES
}
