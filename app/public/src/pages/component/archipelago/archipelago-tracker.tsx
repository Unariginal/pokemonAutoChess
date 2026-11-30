import type { TFunction } from "i18next"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import pacData from "../../../../../../archipelago/pokemon_auto_chess/data/pac_data.json"
import { type Pkm, PkmIndex } from "../../../../../types/enum/Pokemon"
import type { Synergy } from "../../../../../types/enum/Synergy"
import { getPortraitSrc } from "../../../../../utils/avatar"
import type {
  ArchipelagoSlotData,
  ArchipelagoSnapshot
} from "../../../archipelago/archipelago-session"
import {
  buildTracker,
  type CheckStatus,
  type GoalStatus,
  goalStatus,
  type Requirement,
  type TrackerCheck,
  TrackerGoal,
  TrackerLogic,
  type TrackerSection
} from "../../../archipelago/tracker"
import { UnlockMode } from "../../../archipelago/unlocks"
import SynergyIcon from "../icons/synergy-icon"

type Filter = "all" | "missing" | "in_logic"

const FILTER_KEY = "archipelago_tracker_filter"
const PVE_NAMES = new Map(pacData.pve_stages.map((p) => [p.location, p.name]))
const FAMILY_NAMES = new Map(pacData.families.map((f) => [f.key, f.name]))
const SYNERGY_NAMES = new Map(pacData.synergies.map((s) => [s.key, s.name]))

function loadFilter(): Filter {
  try {
    const saved = localStorage.getItem(FILTER_KEY)
    if (saved === "all" || saved === "missing" || saved === "in_logic") {
      return saved
    }
  } catch {
    // storage unavailable: use the default
  }
  return "missing"
}

function saveFilter(filter: Filter) {
  try {
    localStorage.setItem(FILTER_KEY, filter)
  } catch {
    // the filter just won't be remembered
  }
}

/** Checks done, reachable with the items received ("in logic") or not yet, like a map tracker. */
export function ArchipelagoTracker({ ap }: { ap: ArchipelagoSnapshot }) {
  const { t } = useTranslation()
  const [filter, setFilterState] = useState<Filter>(loadFilter)
  const [query, setQuery] = useState("")
  const setFilter = (f: Filter) => {
    setFilterState(f)
    saveFilter(f)
  }

  const slotData = ap.slotData
  const logic = useMemo(
    () =>
      slotData
        ? new TrackerLogic(
            ap.received.map((name) => ({ name })),
            slotData
          )
        : null,
    [ap.received, slotData]
  )
  const sections = useMemo(
    () => (logic ? buildTracker(logic, ap.doneChecks, ap.missingChecks) : []),
    [logic, ap.doneChecks, ap.missingChecks]
  )
  const goal = useMemo(
    () =>
      logic && slotData
        ? goalStatus(logic, slotData, ap.progress, pacData.badges)
        : null,
    [logic, slotData, ap.progress]
  )
  if (!logic || !slotData || !goal) return null

  const all = sections.flatMap((s) => s.checks)
  const count = (status: CheckStatus) =>
    all.filter((c) => c.status === status).length
  const q = query.trim().toLowerCase()
  const visible = (c: TrackerCheck) =>
    (filter === "all" ||
      (filter === "missing" && c.status !== "done") ||
      (filter === "in_logic" && c.status === "in_logic")) &&
    (!q || c.name.toLowerCase().includes(q))

  return (
    <div className="archipelago-tracker">
      <GoalCard goal={goal} slotData={slotData} />
      <ItemSummary logic={logic} slotData={slotData} />

      <div className="tracker-summary">
        <span className="tracker-count in_logic">
          {t("archipelago.tracker.in_logic", { count: count("in_logic") })}
        </span>
        <span className="tracker-count out_of_logic">
          {t("archipelago.tracker.out_of_logic", {
            count: count("out_of_logic")
          })}
        </span>
        <span className="tracker-count done">
          {t("archipelago.tracker.done", {
            done: count("done"),
            total: all.length
          })}
        </span>
      </div>

      <div className="tracker-filters">
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
          aria-label={t("archipelago.tracker.filter")}
        >
          <option value="missing">
            {t("archipelago.tracker.show_missing")}
          </option>
          <option value="in_logic">
            {t("archipelago.tracker.show_in_logic")}
          </option>
          <option value="all">{t("archipelago.tracker.show_all")}</option>
        </select>
        <input
          value={query}
          placeholder={t("archipelago.search")}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="tracker-sections">
        {sections.map((section) => (
          <TrackerSectionView
            key={section.id}
            section={section}
            logic={logic}
            visible={visible}
          />
        ))}
      </div>
    </div>
  )
}

function TrackerSectionView({
  section,
  logic,
  visible
}: {
  section: TrackerSection
  logic: TrackerLogic
  visible: (c: TrackerCheck) => boolean
}) {
  const { t } = useTranslation()
  const shown = section.checks.filter(visible)
  const header = (
    <summary>
      <span>{t(`archipelago.tracker.sections.${section.id}`)}</span>
      <span className="tracker-section-count">
        {section.done}/{section.checks.length}
        {section.inLogic > 0 && (
          <span className="in_logic">
            {" · "}
            {t("archipelago.tracker.in_logic", { count: section.inLogic })}
          </span>
        )}
      </span>
    </summary>
  )
  if (shown.length === 0) {
    return (
      <details className="tracker-section empty">
        {header}
        <p className="hint">{t("archipelago.tracker.nothing_shown")}</p>
      </details>
    )
  }

  let body: React.ReactNode
  if (section.id === "synergies") {
    const bySynergy = new Map<string, TrackerCheck[]>()
    for (const check of section.checks) {
      const list = bySynergy.get(check.key!) ?? []
      list.push(check)
      bySynergy.set(check.key!, list)
    }
    body = (
      <ul className="tracker-synergies">
        {[...bySynergy.entries()]
          .filter(([, checks]) => checks.some(visible))
          .map(([key, checks]) => (
            <li key={key} className="tracker-synergy">
              <SynergyIcon type={key as Synergy} size="1.6em" />
              <ul className="tracker-tiles">
                {checks.map((c) => (
                  <CheckTile key={c.name} check={c} logic={logic} />
                ))}
              </ul>
            </li>
          ))}
      </ul>
    )
  } else {
    body = (
      <ul className={`tracker-tiles ${section.id}`}>
        {shown.map((c) => (
          <CheckTile key={c.name} check={c} logic={logic} />
        ))}
      </ul>
    )
  }

  return (
    <details className="tracker-section" open>
      {header}
      {body}
    </details>
  )
}

function CheckTile({
  check,
  logic
}: {
  check: TrackerCheck
  logic: TrackerLogic
}) {
  const { t } = useTranslation()
  const lines = [
    check.name,
    t(`archipelago.tracker.status.${check.status}`),
    ...(check.requirement ? requirementLines(check.requirement, logic, t) : [])
  ]
  const pve = PVE_NAMES.get(check.name)
  let content: React.ReactNode = check.label
  if (check.section === "crafting" && check.key) {
    content = <img src={`assets/item/${check.key}.png`} alt={check.label} />
  } else if (check.section === "evolutions" && check.key) {
    const index = PkmIndex[check.key as Pkm]
    content = index ? (
      <img src={getPortraitSrc(index)} alt={check.label} />
    ) : (
      check.label
    )
  }
  return (
    <li
      className={`tracker-tile ${check.section} ${check.status}`}
      title={lines.join("\n")}
      aria-label={`${check.name}: ${lines[1]}`}
    >
      {content}
      {pve && <span className="tracker-tile-sub">{pve}</span>}
    </li>
  )
}

/** What is missing for a check out of logic, against what the player has. */
function requirementLines(
  req: Requirement,
  logic: TrackerLogic,
  t: TFunction
): string[] {
  const lines: string[] = []
  if (req.family && !logic.hasFamily(req.family)) {
    lines.push(
      t("archipelago.tracker.needs_family", {
        name: FAMILY_NAMES.get(req.family) ?? req.family
      })
    )
  }
  if (req.synergy) {
    const have = logic.synergyFamilyCount(req.synergy.key)
    if (have < req.synergy.families) {
      lines.push(
        t("archipelago.tracker.needs_synergy_families", {
          count: req.synergy.families,
          have,
          synergy: SYNERGY_NAMES.get(req.synergy.key) ?? req.synergy.key
        })
      )
    }
    if (logic.maxLevel < req.synergy.level) {
      lines.push(
        t("archipelago.tracker.needs_level", {
          level: req.synergy.level,
          have: logic.maxLevel
        })
      )
    }
  }
  if (logic.familyCount < req.families) {
    lines.push(
      t("archipelago.tracker.needs_families", {
        count: req.families,
        have: logic.familyCount
      })
    )
  }
  const slots = logic.count("Progressive Shop Slot")
  if (slots < req.shopSlots) {
    lines.push(
      t("archipelago.tracker.needs_shop_slots", {
        count: req.shopSlots,
        have: slots
      })
    )
  }
  const levels = logic.count("Progressive Max Level")
  if (levels < req.maxLevels) {
    lines.push(
      t("archipelago.tracker.needs_max_levels", {
        count: req.maxLevels,
        have: levels
      })
    )
  }
  return lines
}

function GoalCard({
  goal,
  slotData
}: {
  goal: GoalStatus
  slotData: ArchipelagoSlotData
}) {
  const { t } = useTranslation()
  const percent = Math.min(
    100,
    Math.round((goal.current / Math.max(1, goal.required)) * 100)
  )
  return (
    <div className={`tracker-goal ${goal.status}`}>
      <div className="tracker-goal-header">
        <strong>{t("archipelago.goal")}</strong>
        <span>
          <GoalText slotData={slotData} />
        </span>
        <span className="tracker-goal-status">
          {t(`archipelago.tracker.status.${goal.status}`)}
        </span>
      </div>
      <div
        className="tracker-progress"
        role="progressbar"
        aria-valuenow={goal.current}
        aria-valuemax={goal.required}
      >
        <div style={{ width: `${percent}%` }} />
        <span>
          {goal.current} / {goal.required}
        </span>
      </div>
      {goal.goal === TrackerGoal.GYM_BADGES && goal.needsWin && (
        <p className="hint">{t("archipelago.tracker.badges_then_win")}</p>
      )}
      {goal.synergies && (
        <ul className="tracker-tiles tracker-goal-synergies">
          {goal.synergies.map((s) => {
            const status: CheckStatus =
              s.reached >= s.needed
                ? "done"
                : s.inLogic
                  ? "in_logic"
                  : "out_of_logic"
            return (
              <li
                key={s.key}
                className={`tracker-tile ${status}`}
                title={`${SYNERGY_NAMES.get(s.key) ?? s.key}: ${s.reached} / ${s.needed}`}
              >
                <SynergyIcon type={s.key as Synergy} size="1.4em" />
                <span className="tracker-tile-sub">
                  {s.reached}/{s.needed}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** The key items received, the way a map tracker shows a player's inventory. */
function ItemSummary({
  logic,
  slotData
}: {
  logic: TrackerLogic
  slotData: ArchipelagoSlotData
}) {
  const { t } = useTranslation()
  const chips: Array<{ label: string; value: string; full: boolean }> = []
  const families = pacData.families.length
  chips.push({
    label: t("archipelago.tracker.items.families"),
    value: `${logic.familyCount} / ${families}`,
    full: logic.familyCount >= families
  })
  if (slotData.unlock_mode === UnlockMode.RARITY) {
    const tiers = 1 + logic.count("Progressive Rarity")
    chips.push({
      label: t("archipelago.tracker.items.rarities"),
      value: `${tiers} / ${pacData.shop_rarities.length}`,
      full: tiers >= pacData.shop_rarities.length
    })
  }
  const legacy = slotData.progressive_upgrades ? 2 : 0
  const shopSlots = slotData.progressive_shop_slots ?? legacy
  if (shopSlots > 0) {
    chips.push({
      label: t("archipelago.tracker.items.shop_slots"),
      value: `${logic.shopSlots} / 6`,
      full: logic.shopSlots >= 6
    })
  }
  const maxLevels = slotData.progressive_max_levels ?? legacy
  if (maxLevels > 0) {
    chips.push({
      label: t("archipelago.tracker.items.max_level"),
      value: `${logic.maxLevel} / ${pacData.max_level}`,
      full: logic.maxLevel >= pacData.max_level
    })
  }
  if ((slotData.goal as number) === TrackerGoal.GYM_BADGES) {
    const have = pacData.badges.filter((b) => logic.count(b) > 0).length
    chips.push({
      label: t("archipelago.tracker.items.badges"),
      value: `${have} / ${pacData.badges.length}`,
      full: have >= slotData.badges_required
    })
  }
  if (slotData.pick_items) {
    for (const pick of pacData.picks) {
      const have = logic.count(pick) > 0
      chips.push({ label: pick, value: have ? "✔" : "✖", full: have })
    }
  }
  return (
    <ul className="tracker-items">
      {chips.map((c) => (
        <li key={c.label} className={c.full ? "full" : ""}>
          <span>{c.label}</span>
          <strong>{c.value}</strong>
        </li>
      ))}
    </ul>
  )
}

export function GoalText({ slotData }: { slotData: ArchipelagoSlotData }) {
  const { t } = useTranslation()
  switch (slotData.goal as number) {
    case TrackerGoal.GYM_BADGES:
      return t("archipelago.goals.gym_badges", {
        count: slotData.badges_required
      })
    case TrackerGoal.SYNERGY_MASTER:
      return t("archipelago.goals.synergy_master", {
        tier: slotData.synergy_master_tier,
        count: slotData.synergy_master_count
      })
    case TrackerGoal.FULL_EVOLUTIONS:
      return t("archipelago.goals.full_evolutions", {
        count: slotData.evolutions_required
      })
    default:
      return t("archipelago.goals.win_games", { count: slotData.goal_wins })
  }
}
