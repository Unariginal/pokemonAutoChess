from . import PACTestBase


class TestFamilyMode(PACTestBase):
    options = {"unlock_mode": "family"}

    def test_starting_families_include_commons(self) -> None:
        starting = [i.name for i in self.multiworld.precollected_items[self.player]]
        commons = self.world.item_name_groups["Common Families"]
        self.assertGreaterEqual(sum(1 for n in starting if n in commons), 5)


class TestSynergyMode(PACTestBase):
    options = {"unlock_mode": "synergy", "goal": "synergy_master"}


class TestRegionalAndPicks(PACTestBase):
    options = {"unlock_mode": "family", "regional_families": True, "pick_items": True}

    def test_items_in_pool(self) -> None:
        names = {i.name for i in self.multiworld.itempool if i.player == self.player}
        self.assertIn("Legendary Picks", names)
        self.assertTrue(names & self.world.item_name_groups["Regional Families"])


class TestNoRegionalItemsOutsideFamilyMode(PACTestBase):
    options = {"unlock_mode": "synergy", "regional_families": True, "pick_items": False}

    def test_items_not_in_pool(self) -> None:
        names = {i.name for i in self.multiworld.itempool if i.player == self.player}
        self.assertNotIn("Legendary Picks", names)
        self.assertFalse(names & self.world.item_name_groups["Regional Families"])


class TestMostProgressiveItems(PACTestBase):
    """The largest counts still generate: one shop slot and a max level of 3 to start."""

    options = {"progressive_shop_slots": 5, "progressive_max_levels": 6}

    def test_items_in_pool(self) -> None:
        names = [i.name for i in self.multiworld.itempool if i.player == self.player]
        self.assertEqual(names.count("Progressive Shop Slot"), 5)
        self.assertEqual(names.count("Progressive Max Level"), 6)


class TestRarityMode(PACTestBase):
    options = {"unlock_mode": "rarity", "goal": "full_evolutions"}

    def test_rarity_items_in_pool(self) -> None:
        names = [i.name for i in self.multiworld.itempool if i.player == self.player]
        self.assertEqual(names.count("Progressive Rarity"), 4)


class TestGymBadges(PACTestBase):
    options = {"goal": "gym_badges", "badges_required": 6, "progressive_shop_slots": 2, "progressive_max_levels": 2}

    def test_goal_needs_badges(self) -> None:
        # "Victory" is the goal's locked event item, which collect_all_but would otherwise collect too.
        self.collect_all_but(["Boulder Badge", "Cascade Badge", "Thunder Badge", "Victory"])
        self.assertBeatable(False)
        self.collect_by_name(["Boulder Badge"])
        self.assertBeatable(True)


class TestFewChecks(PACTestBase):
    """Family mode with almost every check turned off: extra unlocks go to the start inventory."""

    options = {
        "unlock_mode": "family",
        "win_checks": 0,
        "top4_checks": 0,
        "synergy_tier_checks": False,
        "craft_checks": False,
        "evolve_checks": False,
        "max_stage": 10,
    }


class TestSynergyMasterTier4(PACTestBase):
    """At tier 4, 3-tier synergies count once maxed out; a count above what can be reached is lowered."""

    options = {"goal": "synergy_master", "synergy_master_tier": 4, "synergy_master_count": 25}

    def test_count_is_capped(self) -> None:
        self.assertEqual(self.world.options.synergy_master_count.value, 22)
