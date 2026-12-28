import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface RoomPlayer {
  ws: WebSocket;
  playerId: string;
  slot: 1 | 2;
  name: string;
  fighterId: string;
  elo: number;
  ready: boolean;
  disconnectedAt?: number;
}

interface BattleRoom {
  code: string;
  stageId: string;
  isRanked: boolean;
  resultRecorded: boolean;
  status: 'waiting' | 'fighting';
  players: RoomPlayer[];
  rematchVotes: Set<1 | 2>;
  tournamentId?: string;
  tournamentTitle?: string;
  roundLabel?: string;
  createdAt: number;
  lastActivityAt: number;
}

const VALID_ROOM_CODE_RE = /^[A-Z0-9]{4,8}$/;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_FIGHTER_RE = /^[a-z0-9_-]{1,24}$/;
const REJOIN_GRACE_MS = 25_000;
const STALE_ROOM_MS = 30 * 60_000;

const rooms = new Map<string, BattleRoom>();

function sanitizeName(raw: unknown): string {
  const cleaned = String(raw ?? 'Challenger')
    .replace(/[^a-zA-Z0-9 _\-\u0600-\u06FF·]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'Challenger';
}

function sanitizeFighterId(raw: unknown, fallback = 'zahra'): string {
  const s = String(raw ?? '').trim().toLowerCase();
  return VALID_FIGHTER_RE.test(s) ? s : fallback;
}

function sanitizeStageId(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  return VALID_ID_RE.test(s) ? s.slice(0, 32) : 'marrakech';
}

function sanitizeElo(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1200;
  return Math.max(800, Math.min(4000, Math.round(n)));
}

function sanitizeInputFrame(raw: unknown): Record<string, boolean> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    left: Boolean(r.left),
    right: Boolean(r.right),
    jump: Boolean(r.jump),
    crouch: Boolean(r.crouch),
    block: Boolean(r.block),
    dash: Boolean(r.dash),
    light: Boolean(r.light),
    heavy: Boolean(r.heavy),
    special1: Boolean(r.special1),
    special2: Boolean(r.special2),
    ultimate: Boolean(r.ultimate),
    customCombo: Boolean(r.customCombo),
  };
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function getPublicRoomList() {
  const list: Array<{
    code: string;
    hostName: string;
    hostFighterId: string;
    hostElo: number;
    stageId: string;
    isRanked: boolean;
    playersCount: number;
    status: 'waiting' | 'fighting';
    tournamentId?: string;
    tournamentTitle?: string;
    roundLabel?: string;
  }> = [];

  for (const room of rooms.values()) {
    const activePlayers = room.players.filter((p) => !p.disconnectedAt);
    if (activePlayers.length > 0) {
      const host = room.players.find((p) => p.slot === 1) ?? activePlayers[0];
      list.push({
        code: room.code,
        hostName: host?.name ?? 'Challenger',
        hostFighterId: host?.fighterId ?? 'zahra',
        hostElo: host?.elo ?? 1200,
        stageId: room.stageId,
        isRanked: room.isRanked,
        playersCount: room.players.length,
        status: room.status,
        ...(room.tournamentId ? { tournamentId: room.tournamentId } : {}),
        ...(room.tournamentTitle ? { tournamentTitle: room.tournamentTitle } : {}),
        ...(room.roundLabel ? { roundLabel: room.roundLabel } : {}),
      });
    }
  }
  return list;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(room: BattleRoom) {
  const summary = {
    type: 'room:state',
    code: room.code,
    stageId: room.stageId,
    isRanked: room.isRanked,
    status: room.status,
    ...(room.tournamentId ? { tournamentId: room.tournamentId } : {}),
    ...(room.tournamentTitle ? { tournamentTitle: room.tournamentTitle } : {}),
    ...(room.roundLabel ? { roundLabel: room.roundLabel } : {}),
    players: room.players.map((p) => ({
      slot: p.slot,
      name: p.name,
      fighterId: p.fighterId,
      elo: p.elo,
      ready: p.ready,
      connected: !p.disconnectedAt,
    })),
  };
  for (const p of room.players) {
    if (!p.disconnectedAt) {
      sendJson(p.ws, summary);
    }
  }
}

function startMatchForRoom(room: BattleRoom) {
  room.status = 'fighting';
  room.resultRecorded = false;
  room.rematchVotes.clear();
  room.lastActivityAt = Date.now();
  const p1 = room.players.find((p) => p.slot === 1)!;
  const p2 = room.players.find((p) => p.slot === 2)!;
  const payload = {
    type: 'match:start',
    code: room.code,
    stageId: room.stageId,
    isRanked: room.isRanked,
    p1FighterId: p1.fighterId,
    p2FighterId: p2.fighterId,
    p1Name: p1.name,
    p2Name: p2.name,
    p1Elo: p1.elo,
    p2Elo: p2.elo,
    ...(room.tournamentId ? { tournamentId: room.tournamentId } : {}),
    ...(room.tournamentTitle ? { tournamentTitle: room.tournamentTitle } : {}),
    ...(room.roundLabel ? { roundLabel: room.roundLabel } : {}),
  };
  for (const p of room.players) {
    if (!p.disconnectedAt) {
      sendJson(p.ws, payload);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/arena', maxPayload: 64 * 1024 });

  // Health & live room summary API
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, onlineCount: wss.clients.size });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getPublicRoomList(), onlineCount: wss.clients.size });
  });

  function broadcastRoomsToAllLobbyClients() {
    const payload = {
      type: 'rooms:list',
      rooms: getPublicRoomList(),
      onlineCount: wss.clients.size,
    };
    for (const client of wss.clients) {
      sendJson(client, payload);
    }
  }

  // Periodic cleanup of expired disconnected slots & stale rooms
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [code, room] of rooms.entries()) {
      const before = room.players.length;
      room.players = room.players.filter(
        (p) => !p.disconnectedAt || now - p.disconnectedAt < REJOIN_GRACE_MS
      );
      if (room.players.length < before) {
        changed = true;
        room.rematchVotes.clear();
        if (room.players.length === 0) {
          rooms.delete(code);
          continue;
        }
        room.status = 'waiting';
        room.players.forEach((p) => {
          p.ready = false;
          if (!p.disconnectedAt) sendJson(p.ws, { type: 'room:peer_left' });
        });
        broadcastRoomState(room);
      } else if (now - room.lastActivityAt > STALE_ROOM_MS && room.status === 'waiting') {
        rooms.delete(code);
        changed = true;
      }
    }
    if (changed) broadcastRoomsToAllLobbyClients();
  }, 5000);
  cleanupTimer.unref();

  wss.on('connection', (ws) => {
    let currentRoomCode: string | null = null;
    let currentSlot: 1 | 2 | null = null;
    let currentPlayerId = `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    sendJson(ws, {
      type: 'connected',
      rooms: getPublicRoomList(),
      onlineCount: wss.clients.size,
    });
    broadcastRoomsToAllLobbyClients();

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      const type = String(msg.type ?? '');

      if (type === 'ping') {
        sendJson(ws, { type: 'pong', ts: typeof msg.ts === 'number' ? msg.ts : Date.now() });
        return;
      }

      if (typeof msg.playerId === 'string' && VALID_ID_RE.test(msg.playerId)) {
        currentPlayerId = msg.playerId;
      }

      if (type === 'rooms:request') {
        sendJson(ws, {
          type: 'rooms:list',
          rooms: getPublicRoomList(),
          onlineCount: wss.clients.size,
        });
        return;
      }

      if (type === 'room:rejoin') {
        const code = String(msg.code ?? '').trim().toUpperCase();
        const pid = String(msg.playerId ?? currentPlayerId).trim();
        if (!VALID_ROOM_CODE_RE.test(code) || !VALID_ID_RE.test(pid)) return;
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'Room expired' });
          return;
        }
        const player = room.players.find((p) => p.playerId === pid);
        if (!player) {
          sendJson(ws, { type: 'room:error', message: 'Player slot not found' });
          return;
        }
        player.ws = ws;
        player.disconnectedAt = undefined;
        currentRoomCode = code;
        currentSlot = player.slot;
        currentPlayerId = pid;
        room.lastActivityAt = Date.now();
        sendJson(ws, { type: 'room:rejoined', code, slot: player.slot, status: room.status });
        broadcastRoomState(room);
        broadcastRoomsToAllLobbyClients();
        return;
      }

      if (type === 'room:create') {
        if (currentRoomCode) leaveCurrentRoom(true);
        const name = sanitizeName(msg.name);
        const fighterId = sanitizeFighterId(msg.fighterId, 'zahra');
        const stageId = sanitizeStageId(msg.stageId);
        const elo = sanitizeElo(msg.elo);
        const isRanked = msg.isRanked !== false;
        const code = generateRoomCode();
        const tournamentId =
          typeof msg.tournamentId === 'string' && VALID_ID_RE.test(msg.tournamentId)
            ? msg.tournamentId
            : undefined;
        const tournamentTitle =
          typeof msg.tournamentTitle === 'string'
            ? msg.tournamentTitle.trim().slice(0, 64)
            : undefined;
        const roundLabel =
          typeof msg.roundLabel === 'string' ? msg.roundLabel.trim().slice(0, 24) : undefined;

        const now = Date.now();
        const room: BattleRoom = {
          code,
          stageId,
          isRanked: Boolean(tournamentId) || isRanked,
          resultRecorded: false,
          status: 'waiting',
          createdAt: now,
          lastActivityAt: now,
          rematchVotes: new Set(),
          ...(tournamentId ? { tournamentId } : {}),
          ...(tournamentTitle ? { tournamentTitle } : {}),
          ...(roundLabel ? { roundLabel } : {}),
          players: [{ ws, playerId: currentPlayerId, slot: 1, name, fighterId, elo, ready: false }],
        };
        rooms.set(code, room);
        currentRoomCode = code;
        currentSlot = 1;

        sendJson(ws, { type: 'room:joined', code, slot: 1 });
        broadcastRoomState(room);
        broadcastRoomsToAllLobbyClients();
        return;
      }

      if (type === 'room:quickmatch') {
        if (currentRoomCode) leaveCurrentRoom(true);
        const name = sanitizeName(msg.name);
        const fighterId = sanitizeFighterId(msg.fighterId, 'zahra');
        const stageId = sanitizeStageId(msg.stageId);
        const elo = sanitizeElo(msg.elo);
        const isRanked = msg.isRanked !== false;
        const tournamentId =
          typeof msg.tournamentId === 'string' && VALID_ID_RE.test(msg.tournamentId)
            ? msg.tournamentId
            : undefined;
        const wantRanked = Boolean(tournamentId) || isRanked;

        // Match closest-ELO waiting public room with matching Ranked/Casual mode (or tournamentId)
        let bestRoom: BattleRoom | undefined;
        let bestDiff = Infinity;
        for (const r of rooms.values()) {
          if (r.status !== 'waiting' || r.players.length !== 1) continue;
          if (r.tournamentId !== tournamentId) continue;
          if (r.isRanked !== wantRanked) continue;
          if (r.players[0].disconnectedAt) continue;
          const diff = Math.abs(r.players[0].elo - elo);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestRoom = r;
          }
        }

        if (bestRoom) {
          const slot: 1 | 2 = bestRoom.players.some((p) => p.slot === 1) ? 2 : 1;
          bestRoom.players.push({
            ws,
            playerId: currentPlayerId,
            slot,
            name,
            fighterId,
            elo,
            ready: false,
          });
          bestRoom.lastActivityAt = Date.now();
          currentRoomCode = bestRoom.code;
          currentSlot = slot;
          sendJson(ws, { type: 'room:joined', code: bestRoom.code, slot });
          broadcastRoomState(bestRoom);
          broadcastRoomsToAllLobbyClients();
        } else {
          const code = generateRoomCode();
          const now = Date.now();
          const room: BattleRoom = {
            code,
            stageId,
            isRanked: wantRanked,
            resultRecorded: false,
            status: 'waiting',
            createdAt: now,
            lastActivityAt: now,
            rematchVotes: new Set(),
            ...(tournamentId ? { tournamentId } : {}),
            players: [{ ws, playerId: currentPlayerId, slot: 1, name, fighterId, elo, ready: false }],
          };
          rooms.set(code, room);
          currentRoomCode = code;
          currentSlot = 1;
          sendJson(ws, { type: 'room:joined', code, slot: 1 });
          broadcastRoomState(room);
          broadcastRoomsToAllLobbyClients();
        }
        return;
      }

      if (type === 'room:join') {
        if (currentRoomCode) leaveCurrentRoom(true);
        const code = String(msg.code ?? '').trim().toUpperCase();
        if (!VALID_ROOM_CODE_RE.test(code)) {
          sendJson(ws, { type: 'room:error', message: 'Invalid room code' });
          return;
        }
        const name = sanitizeName(msg.name);
        const fighterId = sanitizeFighterId(msg.fighterId, 'riyad');
        const elo = sanitizeElo(msg.elo);
        const room = rooms.get(code);

        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'Room not found' });
          return;
        }
        // Prevent duplicate join by same playerId
        const existingSelf = room.players.find((p) => p.playerId === currentPlayerId);
        if (existingSelf) {
          existingSelf.ws = ws;
          existingSelf.disconnectedAt = undefined;
          existingSelf.name = name;
          existingSelf.fighterId = fighterId;
          existingSelf.elo = elo;
          currentRoomCode = code;
          currentSlot = existingSelf.slot;
          sendJson(ws, { type: 'room:joined', code, slot: existingSelf.slot });
          broadcastRoomState(room);
          return;
        }
        if (room.players.length >= 2) {
          sendJson(ws, { type: 'room:error', message: 'Room is full' });
          return;
        }

        const slot: 1 | 2 = room.players.some((p) => p.slot === 1) ? 2 : 1;
        room.players.push({ ws, playerId: currentPlayerId, slot, name, fighterId, elo, ready: false });
        room.lastActivityAt = Date.now();
        currentRoomCode = code;
        currentSlot = slot;

        sendJson(ws, { type: 'room:joined', code, slot });
        broadcastRoomState(room);
        broadcastRoomsToAllLobbyClients();
        return;
      }

      if (type === 'room:update' && currentRoomCode && currentSlot) {
        const room = rooms.get(currentRoomCode);
        if (!room) return;
        const player = room.players.find((p) => p.slot === currentSlot);
        if (!player) return;

        if (typeof msg.fighterId === 'string') {
          player.fighterId = sanitizeFighterId(msg.fighterId, player.fighterId);
        }
        if (typeof msg.ready === 'boolean') player.ready = msg.ready;
        if (typeof msg.stageId === 'string' && currentSlot === 1) {
          room.stageId = sanitizeStageId(msg.stageId);
        }
        room.lastActivityAt = Date.now();

        if (
          room.status === 'waiting' &&
          room.players.length === 2 &&
          room.players.every((p) => p.ready && !p.disconnectedAt)
        ) {
          startMatchForRoom(room);
        }
        broadcastRoomState(room);
        broadcastRoomsToAllLobbyClients();
        return;
      }

      // Low-latency validated combat input relay with Rollback Netcode frame metadata
      if (type === 'combat:input' && currentRoomCode && currentSlot) {
        const room = rooms.get(currentRoomCode);
        if (!room) return;
        const cleanInput = sanitizeInputFrame(msg.input);
        if (!cleanInput) return;
        const frame =
          typeof msg.frame === 'number' && Number.isInteger(msg.frame) && msg.frame >= 0 && msg.frame < 10_000_000
            ? msg.frame
            : undefined;
        const ackFrame =
          typeof msg.ackFrame === 'number' &&
          Number.isInteger(msg.ackFrame) &&
          msg.ackFrame >= -1 &&
          msg.ackFrame < 10_000_000
            ? msg.ackFrame
            : undefined;
        room.lastActivityAt = Date.now();
        for (const p of room.players) {
          if (p.ws !== ws && !p.disconnectedAt) {
            sendJson(p.ws, {
              type: 'combat:input',
              input: cleanInput,
              fromSlot: currentSlot,
              ...(frame !== undefined ? { frame } : {}),
              ...(ackFrame !== undefined ? { ackFrame } : {}),
            });
          }
        }
        return;
      }

      // Host-authoritative state sync relay (only slot 1 may broadcast authoritative snapshots)
      if (type === 'combat:sync' && currentRoomCode && currentSlot === 1) {
        const room = rooms.get(currentRoomCode);
        if (!room || !msg.state || typeof msg.state !== 'object') return;
        room.lastActivityAt = Date.now();
        for (const p of room.players) {
          if (p.ws !== ws && !p.disconnectedAt) {
            sendJson(p.ws, { type: 'combat:sync', state: msg.state, fromSlot: 1 });
          }
        }
        return;
      }

      if (type === 'match:result' && currentRoomCode && currentSlot === 1) {
        const room = rooms.get(currentRoomCode);
        if (!room || room.resultRecorded) return;
        const winnerSlot = msg.winnerSlot === 1 || msg.winnerSlot === 2 ? msg.winnerSlot : 0;
        if (winnerSlot === 0) return;
        room.resultRecorded = true;
        room.lastActivityAt = Date.now();
        room.rematchVotes.clear();
        const resultPayload = {
          type: 'match:result',
          code: room.code,
          isRanked: room.isRanked,
          winnerSlot,
          p1RoundsWon: Math.max(0, Math.min(9, Number(msg.p1RoundsWon) || 0)),
          p2RoundsWon: Math.max(0, Math.min(9, Number(msg.p2RoundsWon) || 0)),
          fromSlot: currentSlot,
        };
        for (const p of room.players) {
          if (!p.disconnectedAt) {
            sendJson(p.ws, resultPayload);
          }
        }
        return;
      }

      if (type === 'match:rematch' && currentRoomCode && currentSlot) {
        const room = rooms.get(currentRoomCode);
        if (!room) return;
        room.lastActivityAt = Date.now();
        room.rematchVotes.add(currentSlot);
        const activeCount = room.players.filter((p) => !p.disconnectedAt).length;
        if (activeCount === 2 && room.rematchVotes.size >= 2) {
          room.rematchVotes.clear();
          room.resultRecorded = false;
          room.status = 'fighting';
          for (const p of room.players) {
            if (!p.disconnectedAt) {
              sendJson(p.ws, { type: 'match:rematch', fromSlot: currentSlot });
            }
          }
        } else {
          for (const p of room.players) {
            if (!p.disconnectedAt) {
              sendJson(p.ws, {
                type: 'match:rematch_vote',
                fromSlot: currentSlot,
                votes: room.rematchVotes.size,
                needed: Math.max(2, activeCount),
              });
            }
          }
        }
        return;
      }

      if (type === 'room:leave' && currentRoomCode) {
        leaveCurrentRoom(true);
      }
    });

    function leaveCurrentRoom(immediate: boolean) {
      if (!currentRoomCode) return;
      const room = rooms.get(currentRoomCode);
      if (room) {
        if (immediate || room.status === 'waiting') {
          room.players = room.players.filter((p) => p.ws !== ws);
          room.status = 'waiting';
          room.rematchVotes.clear();
          if (room.players.length === 0) {
            rooms.delete(currentRoomCode);
          } else {
            room.players.forEach((p) => {
              p.ready = false;
              if (!p.disconnectedAt) sendJson(p.ws, { type: 'room:peer_left' });
            });
            broadcastRoomState(room);
          }
        } else {
          // Fighting match momentary disconnect: grant short rejoin window
          const player = room.players.find((p) => p.ws === ws);
          if (player) {
            player.disconnectedAt = Date.now();
          }
          broadcastRoomState(room);
        }
        broadcastRoomsToAllLobbyClients();
      }
      currentRoomCode = null;
      currentSlot = null;
    }

    ws.on('close', () => {
      leaveCurrentRoom(false);
      broadcastRoomsToAllLobbyClients();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Atlas Strike Arena Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
