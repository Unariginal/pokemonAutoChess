import { useState, useSyncExternalStore } from "react"
import { useTranslation } from "react-i18next"
import {
  ArchipelagoGoal,
  type ArchipelagoSlotData,
  archipelagoSession,
  TOTAL_FAMILIES
} from "../../../archipelago/archipelago-session"
import { LocalStoreKeys, localStore } from "../../utils/store"
import { Modal } from "../modal/modal"
import "./archipelago-panel.css"

export function useArchipelago() {
  return useSyncExternalStore(
    archipelagoSession.subscribe,
    archipelagoSession.getSnapshot
  )
}

export function ArchipelagoPanel(props: {
  show: boolean
  onClose: () => void
  onCreateGame: () => void
}) {
  const { t } = useTranslation()
  const ap = useArchipelago()
  const saved = localStore.get(LocalStoreKeys.ARCHIPELAGO_CONNECTION) ?? {}
  const [server, setServer] = useState<string>(
    saved.server ?? "archipelago.gg:38281"
  )
  const [slot, setSlot] = useState<string>(saved.slot ?? "")
  const [password, setPassword] = useState("")

  const connected = ap.status === "connected"

  return (
    <Modal
      show={props.show}
      onClose={props.onClose}
      className="archipelago-panel"
      header={t("archipelago.title")}
      body={
        connected ? (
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
        ) : (
          <form
            className="archipelago-form"
            onSubmit={(e) => {
              e.preventDefault()
              archipelagoSession.connect(server, slot, password)
            }}
          >
            <p>{t("archipelago.not_connected")}</p>
            <label>
              {t("archipelago.server")}
              <input
                value={server}
                onChange={(e) => setServer(e.target.value)}
                required
              />
            </label>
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
            <button
              type="submit"
              className="bubbly blue"
              disabled={ap.status === "connecting"}
            >
              {ap.status === "connecting"
                ? t("archipelago.connecting")
                : t("archipelago.connect")}
            </button>
          </form>
        )
      }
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
