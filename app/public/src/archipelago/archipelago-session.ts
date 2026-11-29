/*
Browser side of the Archipelago integration.

Holds the connection to the player's Archipelago server (through archipelago.js), turns the
items received into the shop families the game server should allow, and turns the progress the
game server reports into location checks. Archipelago games are solo games against bots, played
one after the other, so counters that span games (wins, top 4 finishes, synergy tiers reached,
families evolved) are kept in Archipelago's data storage for the slot.

Progress that arrives while the Archipelago connection is down is queued in localStorage and
replayed the next time the same slot connects.

Filler and trap items are one-shot effects. They are applied in the current Archipelago game
(or the next one, if none is running), and the number of received items already handled is kept
in data storage so each one is applied exactly once, even across games and reconnections.
*/
import type { Room } from "@colyseus/sdk"
import { Client, type Item, type JSONRecord } from "archipelago.js"
import { t } from "i18next"
import { toast } from "react-toastify"
import pacData from "../../../../archipelago/pokemon_auto_chess/data/pac_data.json"
import { Transfer } from "../../../types"
import { GameMode } from "../../../types/enum/Game"
import type { Pkm } from "../../../types/enum/Pokemon"
import type {
  IArchipelagoDeathPayload,
  IArchipelagoItemsApplied,
  IArchipelagoItemsPayload,
  IArchipelagoProgress,
  IArchipelagoUnlocks
} from "../../../types/interfaces/Archipelago"
import { logger } from "../../../utils/logger"
import { LocalStoreKeys, localStore } from "../pages/utils/store"
import {
  computeUnlockedFamilies,
  countSynergyMasters,
  type UnlockMode
} from "./unlocks"

export { TOTAL_FAMILIES, UnlockMode } from "./unlocks"

export const ARCHIPELAGO_GAME = "Pokemon Auto Chess"

export enum ArchipelagoGoal {
  WIN_GAMES = 0,
  GYM_BADGES = 1,
  SYNERGY_MASTER = 2,
  FULL_EVOLUTIONS = 3
}

export interface ArchipelagoSlotData {
  game_version: string
  unlock_mode: UnlockMode
  goal: ArchipelagoGoal
  goal_wins: number
  badges_required: number
  synergy_master_tier: number
  synergy_master_count: number
  evolutions_required: number
  max_stage: number
  progressive_upgrades: number
  death_link: number
  death_link_damage: number
  [key: string]: string | number
}

/** Counters that span several games, saved in Archipelago data storage. */
interface SlotProgress {
  wins: number
  top4: number
  synergyTiers: { [synergy: string]: number }
  evolved: string[]
  goalDone: boolean
}

type PendingEvent =
  | { kind: "progress"; progress: IArchipelagoProgress }
  | { kind: "rank"; rank: number }

interface PendingQueue {
  seed: string
  slot: string
  events: PendingEvent[]
}

export type ArchipelagoStatus = "disconnected" | "connecting" | "connected"

export interface ArchipelagoSnapshot {
  status: ArchipelagoStatus
  error: string | null
  slot: string | null
  slotData: ArchipelagoSlotData | null
  families: Pkm[]
  checksDone: number
  checksTotal: number
  progress: SlotProgress
  badges: number
}

const BADGES = new Set(pacData.badges)
const STAGE_LOCATIONS = Object.entries(pacData.stage_locations).map(
  ([stage, name]) => [Number(stage), name] as const
)
const PVE_LOCATIONS = new Map(
  pacData.pve_stages.map((p) => [p.turn, p.location])
)
const SYNERGY_TIER_LOCATIONS = new Map(
  pacData.synergies.map((s) => [s.key, s.tier_locations])
)
const FAMILIES_BY_KEY = new Map(pacData.families.map((f) => [f.key, f]))
const CRAFT_LOCATIONS = new Map(
  pacData.craftable_items.map((i) => [i.key, i.location])
)
const LOCATION_IDS: Record<string, number> = pacData.location_ids
/** Items with an effect applied once in a game, rather than a lasting unlock. */
const ONE_SHOT_ITEMS = new Set([...pacData.filler, ...pacData.traps])
const PROGRESSIVE_STEPS = 2
const TOAST_CONTAINER = "toast-archipelago"

function isArchipelagoGame(room: Room) {
  return (
    (room.state as { gameMode?: GameMode } | undefined)?.gameMode ===
    GameMode.ARCHIPELAGO
  )
}

function emptyProgress(): SlotProgress {
  return { wins: 0, top4: 0, synergyTiers: {}, evolved: [], goalDone: false }
}

class ArchipelagoSession {
  private client: Client | null = null
  private listeners = new Set<() => void>()
  private rooms = new Set<Room>()
  /** The Archipelago game room the player is in, if any. */
  private gameRoom: Room | null = null
  /** How many received items have been handled; one-shot items past this are still owed. */
  private itemsApplied = 0
  /** Items up to this index were sent to the game room and are waiting for confirmation. */
  private itemsInFlight = 0
  private snapshot: ArchipelagoSnapshot = {
    status: "disconnected",
    error: null,
    slot: null,
    slotData: null,
    families: [],
    checksDone: 0,
    checksTotal: 0,
    progress: emptyProgress(),
    badges: 0
  }

  // --- React subscription (useSyncExternalStore) -----------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = () => this.snapshot

  private update(changes: Partial<ArchipelagoSnapshot>) {
    this.snapshot = { ...this.snapshot, ...changes }
    this.listeners.forEach((l) => l())
  }

  get connected() {
    return this.snapshot.status === "connected"
  }

  // --- Connection -------------------------------------------------------

  async connect(server: string, slot: string, password: string) {
    await this.disconnect()
    this.update({ status: "connecting", error: null })
    const client = new Client()
    try {
      const slotData = await client.login<ArchipelagoSlotData>(
        server.trim(),
        slot.trim(),
        ARCHIPELAGO_GAME,
        { password }
      )
      this.client = client
      localStore.set(LocalStoreKeys.ARCHIPELAGO_CONNECTION, {
        server: server.trim(),
        slot: client.name,
        seed: client.room.seedName
      })

      client.items.on("itemsReceived", (items, startingIndex) => {
        // the full list arrives on connection; only announce items found during a game
        if (startingIndex > 0 && this.gameRoom) items.forEach(announceItem)
        this.onItemsChanged()
      })
      if (slotData.death_link) {
        client.deathLink.enableDeathLink()
        client.deathLink.on("deathReceived", (source) =>
          this.onDeathReceived(source)
        )
      }
      client.room.on("locationsChecked", () => this.update(this.checkCounts()))
      client.socket.on("disconnected", () => {
        if (this.client !== client) return
        this.client = null
        this.update({ status: "disconnected" })
      })

      const progress = await this.loadProgress()
      this.itemsApplied = await this.loadItemsApplied()
      this.itemsInFlight = this.itemsApplied
      this.update({
        status: "connected",
        slot: client.name,
        slotData,
        progress
      })
      this.onItemsChanged()
      this.replayPending()
      this.checkGoal()
    } catch (error) {
      logger.error("Archipelago connection failed", error)
      this.update({
        status: "disconnected",
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  async disconnect() {
    const client = this.client
    this.client = null
    if (client) client.socket.disconnect()
    this.update({ status: "disconnected", slotData: null, families: [] })
  }

  // --- Unlocks ----------------------------------------------------------

  private onItemsChanged() {
    const client = this.client
    const slotData = this.snapshot.slotData
    if (!client || !slotData) return
    const received = client.items.received
    this.update({
      families: computeUnlockedFamilies(received, slotData.unlock_mode),
      badges: received.filter((i) => BADGES.has(i.name)).length,
      ...this.checkCounts()
    })
    this.sendUnlocks()
    this.deliverItems()
    this.checkGoal()
  }

  get unlocks(): IArchipelagoUnlocks {
    const unlocks: IArchipelagoUnlocks = { families: this.snapshot.families }
    const received = this.client?.items.received ?? []
    if (this.snapshot.slotData?.progressive_upgrades) {
      const count = (name: string) =>
        received.filter((i) => i.name === name).length
      unlocks.lockedShopSlots = Math.max(
        0,
        PROGRESSIVE_STEPS - count("Progressive Shop Slot")
      )
      unlocks.lockedLevels = Math.max(
        0,
        PROGRESSIVE_STEPS - count("Progressive Max Level")
      )
    }
    return unlocks
  }

  private sendUnlocks() {
    if (!this.connected) return
    for (const room of this.rooms) {
      if (room.connection.isOpen) {
        room.send(Transfer.ARCHIPELAGO_UNLOCKS, this.unlocks)
      }
    }
  }

  /** Called when joining a preparation room: it needs the unlocks before the game starts. */
  attachPreparationRoom(room: Room) {
    this.attachRoom(room)
  }

  /** Called when joining a game room: listens for progress to turn into checks. */
  attachGameRoom(room: Room) {
    this.attachRoom(room)
    this.gameRoom = room
    this.itemsInFlight = this.itemsApplied // a new game: resend anything unconfirmed
    room.onLeave(() => {
      if (this.gameRoom === room) this.gameRoom = null
    })
    let delivered = false
    room.onStateChange(() => {
      // the game mode is only known once the first state arrives
      if (!delivered && isArchipelagoGame(room)) {
        delivered = true
        this.deliverItems()
      }
    })
    room.onMessage(
      Transfer.ARCHIPELAGO_PROGRESS,
      ({ knockedOut, ...progress }: IArchipelagoProgress) => {
        if (knockedOut && !knockedOut.byDeathLink) this.sendDeathLink()
        this.handle({ kind: "progress", progress })
      }
    )
    room.onMessage(
      Transfer.ARCHIPELAGO_ITEMS_APPLIED,
      ({ upTo, applied }: IArchipelagoItemsApplied) => {
        applied.forEach((name) =>
          toast(t("archipelago.item_applied", { item: name }), {
            containerId: TOAST_CONTAINER
          })
        )
        this.saveItemsApplied(upTo)
      }
    )
    room.onMessage(Transfer.FINAL_RANK, (rank: number) => {
      if (isArchipelagoGame(room)) this.handle({ kind: "rank", rank })
    })
  }

  // --- One-shot items and DeathLink -------------------------------------

  /** Sends the filler and trap items not applied yet to the running Archipelago game. */
  private deliverItems() {
    const client = this.client
    const room = this.gameRoom
    if (!client || !this.connected || !room?.connection.isOpen) return
    if (!isArchipelagoGame(room)) return
    const received = client.items.received
    const from = Math.max(this.itemsApplied, this.itemsInFlight)
    if (from >= received.length) return
    const items = received
      .slice(from)
      .map((item, i) => ({ index: from + i, name: item.name }))
      .filter((item) => ONE_SHOT_ITEMS.has(item.name))
    this.itemsInFlight = received.length
    room.send(Transfer.ARCHIPELAGO_ITEMS, {
      items,
      upTo: received.length
    } satisfies IArchipelagoItemsPayload)
  }

  private onDeathReceived(source: string) {
    const room = this.gameRoom
    if (!room?.connection.isOpen || !isArchipelagoGame(room)) return
    const damage = Number(this.snapshot.slotData?.death_link_damage ?? 100)
    room.send(Transfer.ARCHIPELAGO_DEATH, {
      damage,
      source
    } satisfies IArchipelagoDeathPayload)
    toast(t("archipelago.death_received", { player: source, damage }), {
      containerId: TOAST_CONTAINER
    })
  }

  private sendDeathLink() {
    const client = this.client
    if (!client || !this.connected || !this.snapshot.slotData?.death_link)
      return
    client.deathLink.sendDeathLink(
      client.name,
      `${client.name} was knocked out of their Pokemon Auto Chess game.`
    )
  }

  private attachRoom(room: Room) {
    this.rooms.add(room)
    room.onLeave(() => this.rooms.delete(room))
    if (this.connected) room.send(Transfer.ARCHIPELAGO_UNLOCKS, this.unlocks)
  }

  // --- Progress → checks ------------------------------------------------

  private handle(event: PendingEvent) {
    if (!this.client || !this.connected) {
      this.queuePending(event)
      return
    }
    if (event.kind === "progress") this.applyProgress(event.progress)
    else this.applyRank(event.rank)
  }

  private applyProgress(progress: IArchipelagoProgress) {
    const names: string[] = []
    const slotProgress = { ...this.snapshot.progress }

    if (progress.stage !== undefined) {
      for (const [stage, name] of STAGE_LOCATIONS) {
        if (stage <= progress.stage) names.push(name)
      }
    }
    if (progress.pveWon !== undefined) {
      const name = PVE_LOCATIONS.get(progress.pveWon)
      if (name) names.push(name)
    }
    if (progress.synergyTiers) {
      const tiers = { ...slotProgress.synergyTiers }
      for (const [synergy, tier] of progress.synergyTiers) {
        names.push(
          ...(SYNERGY_TIER_LOCATIONS.get(synergy) ?? []).slice(0, tier)
        )
        tiers[synergy] = Math.max(tiers[synergy] ?? 0, tier)
      }
      slotProgress.synergyTiers = tiers
    }
    if (progress.evolved) {
      const evolved = new Set(slotProgress.evolved)
      for (const [familyKey, stars] of progress.evolved) {
        const family = FAMILIES_BY_KEY.get(familyKey)
        if (family && stars >= family.evolve_target) {
          names.push(family.evolve_location)
          evolved.add(familyKey)
        }
      }
      slotProgress.evolved = [...evolved]
    }
    for (const item of progress.crafted ?? []) {
      const name = CRAFT_LOCATIONS.get(item)
      if (name) names.push(name)
    }

    this.check(names)
    this.saveProgress(slotProgress)
  }

  private applyRank(rank: number) {
    const slotProgress = { ...this.snapshot.progress }
    const names: string[] = []
    if (rank <= 4) {
      slotProgress.top4 += 1
      const name = pacData.top4_locations[slotProgress.top4 - 1]
      if (name) names.push(name)
    }
    if (rank === 1) {
      slotProgress.wins += 1
      const name = pacData.win_locations[slotProgress.wins - 1]
      if (name) names.push(name)
      const slotData = this.snapshot.slotData
      if (
        slotData?.goal === ArchipelagoGoal.GYM_BADGES &&
        this.snapshot.badges >= slotData.badges_required
      ) {
        slotProgress.goalDone = true
      }
    }
    this.check(names)
    this.saveProgress(slotProgress)
  }

  /** Sends the checks that exist in this seed and aren't done yet. */
  private check(names: string[]) {
    const client = this.client
    if (!client || names.length === 0) return
    const missing = new Set(client.room.missingLocations)
    const ids = [...new Set(names)]
      .map((n) => LOCATION_IDS[n])
      .filter((id) => id !== undefined && missing.has(id))
    if (ids.length > 0) {
      client.check(...ids)
      // the server confirms with a RoomUpdate; count optimistically meanwhile
      this.update({ checksDone: this.snapshot.checksDone + ids.length })
    }
  }

  private checkCounts() {
    const room = this.client?.room
    if (!room) return { checksDone: 0, checksTotal: 0 }
    const done = room.checkedLocations.length
    return {
      checksDone: done,
      checksTotal: done + room.missingLocations.length
    }
  }

  private checkGoal() {
    const client = this.client
    const slotData = this.snapshot.slotData
    const progress = this.snapshot.progress
    if (!client || !slotData) return

    let done = progress.goalDone
    switch (slotData.goal) {
      case ArchipelagoGoal.WIN_GAMES:
        done ||= progress.wins >= slotData.goal_wins
        break
      case ArchipelagoGoal.SYNERGY_MASTER:
        done ||=
          countSynergyMasters(
            progress.synergyTiers,
            slotData.synergy_master_tier
          ) >= slotData.synergy_master_count
        break
      case ArchipelagoGoal.FULL_EVOLUTIONS:
        done ||= progress.evolved.length >= slotData.evolutions_required
        break
      // GYM_BADGES is decided when a game is won, see applyRank
    }
    if (done) {
      client.goal()
      if (!progress.goalDone) this.saveProgress({ ...progress, goalDone: true })
    }
  }

  // --- Persistence ------------------------------------------------------

  private get storageKey() {
    const self = this.client?.players.self
    return self ? `pac_progress_${self.team}_${self.slot}` : null
  }

  private get itemsAppliedKey() {
    const self = this.client?.players.self
    return self ? `pac_items_applied_${self.team}_${self.slot}` : null
  }

  private async loadItemsApplied(): Promise<number> {
    const key = this.itemsAppliedKey
    if (!this.client || !key) return 0
    try {
      const saved = await this.client.storage.fetch<number | null>(key)
      return typeof saved === "number" ? saved : 0
    } catch (error) {
      logger.error("Could not load applied Archipelago items", error)
      return 0
    }
  }

  private saveItemsApplied(upTo: number) {
    this.itemsApplied = Math.max(this.itemsApplied, upTo)
    const key = this.itemsAppliedKey
    if (!this.client || !key) return
    this.client.storage.prepare(key, 0).max(this.itemsApplied).commit()
    this.deliverItems() // items may have arrived while the batch was in flight
  }

  private async loadProgress(): Promise<SlotProgress> {
    const key = this.storageKey
    if (!this.client || !key) return emptyProgress()
    try {
      const saved = await this.client.storage.fetch<JSONRecord | null>(key)
      return { ...emptyProgress(), ...((saved ?? {}) as Partial<SlotProgress>) }
    } catch (error) {
      logger.error("Could not load Archipelago progress", error)
      return emptyProgress()
    }
  }

  private saveProgress(progress: SlotProgress) {
    this.update({ progress })
    this.checkGoal()
    const key = this.storageKey
    if (!this.client || !key) return
    this.client.storage
      .prepare<JSONRecord>(key, {})
      .replace({ ...this.snapshot.progress } as unknown as JSONRecord)
      .commit()
  }

  private queuePending(event: PendingEvent) {
    // progress made while disconnected belongs to the last slot this browser connected to
    const { seed, slot } =
      localStore.get(LocalStoreKeys.ARCHIPELAGO_CONNECTION) ?? {}
    if (!seed || !slot) return
    const queue: PendingQueue = localStore.get(
      LocalStoreKeys.ARCHIPELAGO_PENDING
    ) ?? {
      seed,
      slot,
      events: []
    }
    if (queue.seed !== seed || queue.slot !== slot) {
      queue.seed = seed
      queue.slot = slot
      queue.events = []
    }
    queue.events.push(event)
    localStore.set(LocalStoreKeys.ARCHIPELAGO_PENDING, queue)
  }

  private replayPending() {
    const queue: PendingQueue | null = localStore.get(
      LocalStoreKeys.ARCHIPELAGO_PENDING
    )
    const client = this.client
    if (!queue || !client) return
    if (queue.seed === client.room.seedName && queue.slot === client.name) {
      queue.events.forEach((event) => this.handle(event))
    }
    localStore.delete(LocalStoreKeys.ARCHIPELAGO_PENDING)
  }
}

function announceItem(item: Item) {
  toast(
    t("archipelago.item_received", {
      item: item.name,
      player: item.sender.alias
    }),
    { containerId: TOAST_CONTAINER }
  )
}

export const archipelagoSession = new ArchipelagoSession()
