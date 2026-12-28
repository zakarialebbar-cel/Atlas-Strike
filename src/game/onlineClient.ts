import { InputFrame, OnlineCombatSyncState } from './types';

export interface PublicRoomInfo {
  code: string;
  hostName: string;
  hostFighterId: string;
  hostElo?: number;
  stageId: string;
  isRanked?: boolean;
  playersCount: number;
  status: 'waiting' | 'fighting';
  tournamentId?: string;
  tournamentTitle?: string;
  roundLabel?: string;
}

export interface RoomPlayerInfo {
  slot: 1 | 2;
  name: string;
  fighterId: string;
  elo?: number;
  ready: boolean;
  connected?: boolean;
}

export interface RoomStatePayload {
  code: string;
  stageId: string;
  isRanked?: boolean;
  status: 'waiting' | 'fighting';
  tournamentId?: string;
  tournamentTitle?: string;
  roundLabel?: string;
  players: RoomPlayerInfo[];
}

export interface OnlineMatchStartPayload {
  code: string;
  stageId: string;
  isRanked?: boolean;
  p1FighterId: string;
  p2FighterId: string;
  p1Name: string;
  p2Name: string;
  p1Elo?: number;
  p2Elo?: number;
  tournamentId?: string;
  tournamentTitle?: string;
  roundLabel?: string;
}

export interface OnlineMatchResultPayload {
  code: string;
  isRanked?: boolean;
  winnerSlot: 1 | 2;
  p1RoundsWon: number;
  p2RoundsWon: number;
}

export interface OnlineCallbacks {
  onStatusChange?: (connected: boolean) => void;
  onOnlineCount?: (count: number) => void;
  onRoomsList?: (rooms: PublicRoomInfo[], onlineCount?: number) => void;
  onJoined?: (code: string, slot: 1 | 2) => void;
  onRejoined?: (code: string, slot: 1 | 2, status: 'waiting' | 'fighting') => void;
  onRoomState?: (state: RoomStatePayload) => void;
  onMatchStart?: (payload: OnlineMatchStartPayload) => void;
  onMatchResult?: (payload: OnlineMatchResultPayload) => void;
  onRematchVote?: (votes: number, needed: number, fromSlot?: 1 | 2) => void;
  onRematch?: (fromSlot?: 1 | 2) => void;
  onRemoteInput?: (input: InputFrame, fromSlot?: 1 | 2, frame?: number, ackFrame?: number) => void;
  onCombatSync?: (state: OnlineCombatSyncState) => void;
  onPeerLeft?: () => void;
  onError?: (msg: string) => void;
  onPing?: (ms: number) => void;
}

function getOrCreatePlayerId(): string {
  if (typeof window === 'undefined') {
    return `srv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
  const key = 'atlas_online_player_id_v1';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{4,48}$/.test(existing)) return existing;
    const fresh = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    window.sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return `pl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
}

export class OnlineArenaClient {
  private ws: WebSocket | null = null;
  private callbacks: OnlineCallbacks = {};
  private reconnectTimer: number | null = null;
  private pingInterval: number | null = null;
  private closedManually = false;
  public readonly playerId: string = getOrCreatePlayerId();
  public activeRoomCode: string | null = null;
  public onlineCount = 1;
  public lastPingMs: number | null = null;

  public connect(callbacks: OnlineCallbacks) {
    this.callbacks = callbacks;
    this.closedManually = false;
    this.openSocket();
  }

  /**
   * Swaps active listeners cleanly when transitioning from Lobby -> FightingArena
   * without tearing down the live WebSocket or room membership.
   */
  public subscribeMatch(callbacks: OnlineCallbacks) {
    this.callbacks = callbacks;
    this.closedManually = false;
    if (!this.ws || (this.ws.readyState !== WebSocket.OPEN && this.ws.readyState !== WebSocket.CONNECTING)) {
      this.openSocket();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.callbacks.onStatusChange?.(true);
      this.callbacks.onOnlineCount?.(this.onlineCount);
      if (this.lastPingMs !== null) {
        this.callbacks.onPing?.(this.lastPingMs);
      }
    }
  }

  private openSocket() {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/arena`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onStatusChange?.(true);
      if (this.activeRoomCode) {
        this.send({ type: 'room:rejoin', code: this.activeRoomCode, playerId: this.playerId });
      }
      this.send({ type: 'rooms:request' });
      this.send({ type: 'ping', ts: Date.now() });
      if (this.pingInterval) window.clearInterval(this.pingInterval);
      this.pingInterval = window.setInterval(() => {
        this.send({ type: 'ping', ts: Date.now() });
      }, 3000);
    };

    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const type = String(msg.type ?? '');
      if (type === 'connected' || type === 'rooms:list') {
        if (typeof msg.onlineCount === 'number' && Number.isFinite(msg.onlineCount)) {
          this.onlineCount = Math.max(1, Math.round(msg.onlineCount));
          this.callbacks.onOnlineCount?.(this.onlineCount);
        }
        this.callbacks.onRoomsList?.((msg.rooms as PublicRoomInfo[]) ?? [], this.onlineCount);
      } else if (type === 'pong' && typeof msg.ts === 'number') {
        const ms = Math.max(1, Date.now() - msg.ts);
        this.lastPingMs = ms;
        this.callbacks.onPing?.(ms);
      } else if (type === 'room:joined') {
        const code = String(msg.code);
        this.activeRoomCode = code;
        this.callbacks.onJoined?.(code, (msg.slot as 1 | 2) ?? 1);
      } else if (type === 'room:rejoined') {
        const code = String(msg.code);
        this.activeRoomCode = code;
        const st = msg.status === 'fighting' ? 'fighting' : 'waiting';
        this.callbacks.onRejoined?.(code, (msg.slot as 1 | 2) ?? 1, st);
      } else if (type === 'room:state') {
        this.callbacks.onRoomState?.(msg as unknown as RoomStatePayload);
      } else if (type === 'match:start') {
        this.callbacks.onMatchStart?.(msg as unknown as OnlineMatchStartPayload);
      } else if (type === 'match:result') {
        if (msg.winnerSlot === 1 || msg.winnerSlot === 2) {
          this.callbacks.onMatchResult?.({
            code: String(msg.code ?? this.activeRoomCode ?? ''),
            isRanked: msg.isRanked !== false,
            winnerSlot: msg.winnerSlot,
            p1RoundsWon: Number(msg.p1RoundsWon ?? 0),
            p2RoundsWon: Number(msg.p2RoundsWon ?? 0),
          });
        }
      } else if (type === 'match:rematch_vote') {
        const fromSlot = msg.fromSlot === 1 || msg.fromSlot === 2 ? msg.fromSlot : undefined;
        this.callbacks.onRematchVote?.(Number(msg.votes ?? 1), Number(msg.needed ?? 2), fromSlot);
      } else if (type === 'match:rematch') {
        const fromSlot = msg.fromSlot === 1 || msg.fromSlot === 2 ? msg.fromSlot : undefined;
        this.callbacks.onRematch?.(fromSlot);
      } else if (type === 'combat:input' && msg.input) {
        const fromSlot = msg.fromSlot === 1 || msg.fromSlot === 2 ? msg.fromSlot : undefined;
        const frame = typeof msg.frame === 'number' && Number.isInteger(msg.frame) ? msg.frame : undefined;
        const ackFrame =
          typeof msg.ackFrame === 'number' && Number.isInteger(msg.ackFrame) ? msg.ackFrame : undefined;
        this.callbacks.onRemoteInput?.(msg.input as InputFrame, fromSlot, frame, ackFrame);
      } else if (type === 'combat:sync' && msg.state) {
        this.callbacks.onCombatSync?.(msg.state as OnlineCombatSyncState);
      } else if (type === 'room:peer_left') {
        this.callbacks.onPeerLeft?.();
      } else if (type === 'room:error') {
        this.callbacks.onError?.(String(msg.message ?? 'Room error'));
      }
    };

    ws.onclose = () => {
      this.callbacks.onStatusChange?.(false);
      if (this.pingInterval) {
        window.clearInterval(this.pingInterval);
        this.pingInterval = null;
      }
      if (!this.closedManually) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1800);
      }
    };
  }

  public send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public createRoom(
    name: string,
    fighterId: string,
    stageId: string,
    opts?: {
      elo?: number;
      isRanked?: boolean;
      tournamentId?: string;
      tournamentTitle?: string;
      roundLabel?: string;
    }
  ) {
    this.send({
      type: 'room:create',
      playerId: this.playerId,
      name,
      fighterId,
      stageId,
      ...opts,
    });
  }

  public quickMatch(
    name: string,
    fighterId: string,
    stageId: string,
    opts?: { elo?: number; isRanked?: boolean; tournamentId?: string }
  ) {
    this.send({
      type: 'room:quickmatch',
      playerId: this.playerId,
      name,
      fighterId,
      stageId,
      ...opts,
    });
  }

  public joinRoom(code: string, name: string, fighterId: string, elo?: number) {
    this.send({
      type: 'room:join',
      playerId: this.playerId,
      code: code.trim().toUpperCase(),
      name,
      fighterId,
      elo,
    });
  }

  public updateRoom(opts: { fighterId?: string; stageId?: string; ready?: boolean }) {
    this.send({ type: 'room:update', ...opts });
  }

  public sendCombatInput(input: InputFrame, frame?: number, ackFrame?: number) {
    this.send({
      type: 'combat:input',
      input,
      ...(frame !== undefined ? { frame } : {}),
      ...(ackFrame !== undefined ? { ackFrame } : {}),
    });
  }

  public sendCombatSync(state: OnlineCombatSyncState) {
    this.send({ type: 'combat:sync', state });
  }

  public sendMatchResult(winnerSlot: 1 | 2, p1RoundsWon: number, p2RoundsWon: number) {
    this.send({ type: 'match:result', winnerSlot, p1RoundsWon, p2RoundsWon });
  }

  public sendRematch() {
    this.send({ type: 'match:rematch' });
  }

  public leaveRoom() {
    this.activeRoomCode = null;
    this.send({ type: 'room:leave' });
  }

  public disconnect() {
    this.closedManually = true;
    this.activeRoomCode = null;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.pingInterval) window.clearInterval(this.pingInterval);
    this.ws?.close();
    this.ws = null;
  }
}

export const onlineClient = new OnlineArenaClient();
