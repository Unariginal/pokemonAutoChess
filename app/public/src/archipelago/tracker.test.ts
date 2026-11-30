import assert from "node:assert/strict"
import test from "node:test"
import pacData from "../../../../archipelago/pokemon_auto_chess/data/pac_data.json"
import { buildTracker, goalStatus, TrackerGoal, TrackerLogic } from "./tracker"
import { UnlockMode } from "./unlocks"

const items = (...names: string[]) => names.map((name) => ({ name }))
const familyMode = { unlock_mode: UnlockMode.FAMILY }
const allFamilies = pacData.families.map((f) => f.item)
const noProgress = { wins: 0, synergyTiers: {}, evolved: [], goalDone: false }

test("early stages are always in logic, later ones need families", () => {
  const logic = new TrackerLogic([], familyMode)
  const [stages] = buildTracker(logic, [], ["Reach Stage 5", "Reach Stage 30"])
  assert.equal(stages.id, "stages")
  assert.deepEqual(
    stages.checks.map((c) => [c.name, c.status]),
    [
      ["Reach Stage 5", "in_logic"],
      ["Reach Stage 30", "out_of_logic"]
    ]
  )
  assert.ok(stages.checks[1].requirement!.families > 0)
})

test("done checks stay done whatever the items", () => {
  const logic = new TrackerLogic([], familyMode)
  const sections = buildTracker(logic, ["Win Game 30"], [])
  assert.equal(sections[0].checks[0].status, "done")
  assert.equal(sections[0].done, 1)
})

test("every family unlocked puts every check in logic", () => {
  const logic = new TrackerLogic(items(...allFamilies), familyMode)
  const names = Object.keys(pacData.location_ids)
  const checks = buildTracker(logic, [], names).flatMap((s) => s.checks)
  const outOfLogic = checks.filter(
    (c) => c.section !== "other" && c.status === "out_of_logic"
  )
  // only synergy tiers the shop can't reach stay out (they are never created as checks)
  assert.ok(outOfLogic.every((c) => c.section === "synergies"))
})

test("progressive upgrades gate late checks", () => {
  const options = { ...familyMode, progressive_shop_slots: 5 }
  const without = new TrackerLogic(items(...allFamilies), options)
  const withAll = new TrackerLogic(
    items(...allFamilies, ...Array(5).fill("Progressive Shop Slot")),
    options
  )
  const status = (logic: TrackerLogic) =>
    buildTracker(logic, [], ["Win Game 20"])[0].checks[0].status
  assert.equal(status(without), "out_of_logic")
  assert.equal(status(withAll), "in_logic")
  assert.equal(without.shopSlots, 1)
  assert.equal(withAll.shopSlots, 6)
})

test("unknown locations go to the other section", () => {
  const logic = new TrackerLogic([], familyMode)
  const [other] = buildTracker(logic, [], ["Something New"])
  assert.equal(other.id, "other")
})

test("goal progress counts what was reached", () => {
  const logic = new TrackerLogic([], familyMode)
  const goal = goalStatus(
    logic,
    {
      goal: TrackerGoal.WIN_GAMES,
      goal_wins: 5,
      badges_required: 0,
      synergy_master_tier: 2,
      synergy_master_count: 10,
      evolutions_required: 10
    },
    { ...noProgress, wins: 5 },
    pacData.badges
  )
  assert.equal(goal.status, "done")
  assert.equal(goal.current, 5)
})
