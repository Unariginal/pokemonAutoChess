import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useTranslation } from "react-i18next"
import { Tab, TabList, TabPanel, Tabs } from "react-tabs"
import type { Rarity } from "../../../../../types/enum/Game"
import {
  ArchipelagoGoal,
  type ArchipelagoSlotData,
  archipelagoSession,
  TOTAL_FAMILIES
} from "../../../archipelago/archipelago-session"
import { FAMILY_LIST } from "../../../archipelago/unlocks"
import { LocalStoreKeys, localStore } from "../../utils/store"
import { Modal } from "../modal/modal"
import "./archipelago-panel.css"

export function useArchipelago() {
  return useSyncExternalStore(
    archipelagoSession.subscribe,
    archipelagoSession.getSnapshot
  )
}

/** Lobby: connect, follow progress and create an Archipelago game. */
export function ArchipelagoPanel(props: {
  show: boolean
  onClose: () => void
  onCreateGame: () => void
}) {
  const { t } = useTranslation()
  const ap = useArchipelago()
  const connected = ap.status === "connected"

  return (
    <Modal
      show={props.show}
      onClose={props.onClose}
      className="archipelago-panel"
      header={t("archipelago.title")}
      body={<ArchipelagoContent />}
      footer={
        connected ? (
          <>
            <button
              className="bubbly red"
              onClick={() => archipelagoSession.disconnect()}
            >
              {t("archipelago.disconnect")}
            </button>
            <button className="bubbly green" onClick={props.onCreateGame}>
              {t("archipelago.create_game")}
            </button>
          </>
        ) : undefined
      }
    />
  )
}

/** The connection form, or the status, families, checks and messages tabs once connected. */
export function ArchipelagoContent() {
  const { t } = useTranslation()
  const ap = useArchipelago()

  if (ap.status !== "connected") return <ConnectionForm />

  return (
    <Tabs className="archipelago-tabs">
      <TabList>
        <Tab>{t("archipelago.tabs.status")}</Tab>
        <Tab>{t("archipelago.tabs.families")}</Tab>
        <Tab>{t("archipelago.tabs.checks")}</Tab>
        <Tab>{t("archipelago.tabs.messages")}</Tab>
      </TabList>
      <TabPanel>
        <div className="archipelago-status">
          <p>{t("archipelago.connected_as", { slot: ap.slot })}</p>
          <p>
            {t("archipelago.families_unlocked", {
              count: ap.families.length,
              total: TOTAL_FAMILIES
            })}
          </p>
          <p>
            {t("archipelago.checks_done", {
              done: ap.checksDone,
              total: ap.checksTotal
            })}
          </p>
          {ap.slotData && (
            <p>
              {t("archipelago.goal")}:{" "}
              {ap.progress.goalDone ? (
                t("archipelago.goal_done")
              ) : (
                <GoalText slotData={ap.slotData} />
              )}
            </p>
          )}
          <p className="hint">{t("archipelago.add_bots_hint")}</p>
        </div>
      </TabPanel>
      <TabPanel>
        <FamilyList unlocked={ap.families} />
      </TabPanel>
      <TabPanel>
        <CheckList checks={ap.missingChecks} />
      </TabPanel>
      <TabPanel>
        <MessageLog messages={ap.messages} />
      </TabPanel>
    </Tabs>
  )
}

function ConnectionForm() {
  const { t } = useTranslation()
  const ap = useArchipelago()
  const saved = localStore.get(LocalStoreKeys.ARCHIPELAGO_CONNECTION) ?? {}
  const [server, setServer] = useState<string>(saved.server ?? "")
  const [slot, setSlot] = useState<string>(saved.slot ?? "")
  const [password, setPassword] = useState("")
  const busy = ap.status === "connecting" || ap.reconnecting

  return (
    <form
      className="archipelago-form"
      onSubmit={(e) => {
        e.preventDefault()
        archipelagoSession.connect(server, slot, password)
      }}
    >
      <p>
        {ap.reconnecting
          ? t("archipelago.reconnecting")
          : t("archipelago.not_connected")}
      </p>
      <label>
        {t("archipelago.server")}
        <input
          value={server}
          placeholder="archipelago.gg:12345"
          onChange={(e) => setServer(e.target.value)}
          required
        />
      </label>
      <p className="hint">{t("archipelago.server_hint")}</p>
      <label>
        {t("archipelago.slot")}
        <input
          value={slot}
          onChange={(e) => setSlot(e.target.value)}
          required
        />
      </label>
      <label>
        {t("archipelago.password")}
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {ap.error && (
        <p className="error">
          {t("archipelago.connection_failed", { error: ap.error })}
        </p>
      )}
      <button type="submit" className="bubbly blue" disabled={busy}>
        {busy ? t("archipelago.connecting") : t("archipelago.connect")}
      </button>
    </form>
  )
}

function FamilyList({ unlocked }: { unlocked: string[] }) {
  const { t } = useTranslation()
  const [showLocked, setShowLocked] = useState(true)
  const unlockedSet = new Set(unlocked)
  const families = FAMILY_LIST.filter(
    (f) => showLocked || unlockedSet.has(f.key)
  )
  return (
    <div className="archipelago-list">
      <label className="archipelago-toggle">
        <input
          type="checkbox"
          checked={showLocked}
          onChange={(e) => setShowLocked(e.target.checked)}
        />
        {t("archipelago.show_locked")}
      </label>
      <ul>
        {families.map((f) => (
          <li
            key={f.key}
            className={unlockedSet.has(f.key) ? "unlocked" : "locked"}
          >
            <span>{f.name}</span>
            <span className="tag">
              {t(`rarity.${f.rarity as Rarity}`)}
              {f.regional && ` · ${t("archipelago.regional")}`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CheckList({ checks }: { checks: string[] }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const shown = q ? checks.filter((c) => c.toLowerCase().includes(q)) : checks
  return (
    <div className="archipelago-list">
      <input
        value={query}
        placeholder={t("archipelago.search")}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p className="hint">
        {t("archipelago.checks_left", { count: checks.length })}
      </p>
      <ul>
        {shown.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </div>
  )
}

function MessageLog({ messages }: { messages: string[] }) {
  const { t } = useTranslation()
  const [text, setText] = useState("")
  const end = useRef<HTMLLIElement | null>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" })
  }, [messages.length])
  return (
    <div className="archipelago-messages">
      <ul>
        {messages.map((m, i) => (
          // messages have no id; the index is good enough for a capped log
          <li key={i}>{m}</li>
        ))}
        <li ref={end} className="end" />
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          archipelagoSession.say(text)
          setText("")
        }}
      >
        <input
          value={text}
          placeholder={t("archipelago.say_placeholder")}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="bubbly blue">
          {t("archipelago.send")}
        </button>
      </form>
    </div>
  )
}

function GoalText({ slotData }: { slotData: ArchipelagoSlotData }) {
  const { t } = useTranslation()
  switch (slotData.goal) {
    case ArchipelagoGoal.GYM_BADGES:
      return t("archipelago.goals.gym_badges", {
        count: slotData.badges_required
      })
    case ArchipelagoGoal.SYNERGY_MASTER:
      return t("archipelago.goals.synergy_master", {
        tier: slotData.synergy_master_tier,
        count: slotData.synergy_master_count
      })
    case ArchipelagoGoal.FULL_EVOLUTIONS:
      return t("archipelago.goals.full_evolutions", {
        count: slotData.evolutions_required
      })
    default:
      return t("archipelago.goals.win_games", { count: slotData.goal_wins })
  }
}
