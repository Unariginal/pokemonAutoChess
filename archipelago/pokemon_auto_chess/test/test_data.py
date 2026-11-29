import json
import pkgutil
import unittest

from ..gamedata import CRAFTABLE_ITEMS, FAMILIES, LOCATION_IDS, ITEM_IDS, PVE_STAGES, SYNERGIES

RAW = json.loads(pkgutil.get_data(__name__.rsplit(".", 2)[0], "data/pac_data.json").decode("utf-8"))


class TestNamesMatchExport(unittest.TestCase):
    """The game client reads names straight from pac_data.json, so the world must build the same ones."""

    def test_families(self) -> None:
        raw = {f["key"]: f for f in RAW["families"]}
        for family in FAMILIES:
            self.assertEqual(family.item_name, raw[family.key]["item"])
            self.assertEqual(family.evolve_location, raw[family.key]["evolve_location"])

    def test_synergies(self) -> None:
        raw = {s["key"]: s for s in RAW["synergies"]}
        for synergy in SYNERGIES:
            self.assertEqual(synergy.item_name, raw[synergy.key]["item"])
            for tier, name in enumerate(raw[synergy.key]["tier_locations"], start=1):
                self.assertEqual(synergy.tier_location(tier), name)

    def test_other_locations(self) -> None:
        self.assertEqual([f"Craft {i}" for i in CRAFTABLE_ITEMS], [i["location"] for i in RAW["craftable_items"]])
        self.assertEqual([p.location_name for p in PVE_STAGES], [p["location"] for p in RAW["pve_stages"]])
        names = (
            list(RAW["stage_locations"].values()) + RAW["win_locations"] + RAW["top4_locations"]
        )
        for name in names:
            self.assertIn(name, LOCATION_IDS)

    def test_every_exported_name_has_an_id(self) -> None:
        for f in RAW["families"]:
            self.assertIn(f["item"], ITEM_IDS)
            self.assertIn(f["evolve_location"], LOCATION_IDS)
