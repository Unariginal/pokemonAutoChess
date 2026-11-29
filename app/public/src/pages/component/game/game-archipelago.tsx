import { useTranslation } from "react-i18next"
import { GameMode } from "../../../../../types/enum/Game"
import { useAppSelector } from "../../../hooks"
import {
  ArchipelagoContent,
  useArchipelago
} from "../archipelago/archipelago-panel"
import DraggableWindow from "../modal/draggable-window"
import "../archipelago/archipelago-panel.css"

/** In Archipelago games: status, reconnection, unlocks, checks and messages without leaving. */
export default function GameArchipelago() {
  const { t } = useTranslation()
  const gameMode = useAppSelector((state) => state.game.gameMode)
  const ap = useArchipelago()
  if (gameMode !== GameMode.ARCHIPELAGO) return null

  const status =
    ap.status === "connected"
      ? "●"
      : ap.reconnecting || ap.status === "connecting"
        ? "◐"
        : "○"
  return (
    <DraggableWindow
      title={`${status} ${t("archipelago.title")}`}
      className={`my-container game-archipelago archipelago-panel ${ap.status}`}
      // open by default when disconnected, so the player notices and can reconnect
      defaultMinimized={ap.status === "connected"}
    >
      <ArchipelagoContent />
    </DraggableWindow>
  )
}
