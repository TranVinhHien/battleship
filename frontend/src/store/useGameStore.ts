import { create } from 'zustand';
import {
  CombatEventLog,
  PlacedShip,
  RoomView,
  ShipPlacement,
  ShotResolvedPayload,
  ShotState,
  TurnChangedPayload,
} from '../types/game';
import { ServerMessage, wsClient } from '../services/wsClient';

const NAME_STORAGE_KEY = 'battleships.displayName';
const SESSION_PREFIX = 'battleships.roomSession.';

interface StoredRoomSession {
  roomCode: string;
  playerId: string;
  playerToken: string;
  displayName: string;
}

function loadDisplayName(): string {
  try {
    return localStorage.getItem(NAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveDisplayName(name: string): void {
  try {
    localStorage.setItem(NAME_STORAGE_KEY, name);
  } catch {
    // ignore storage errors
  }
}

export function loadRoomSession(roomCode: string): StoredRoomSession | null {
  try {
    const raw = localStorage.getItem(`${SESSION_PREFIX}${roomCode.toUpperCase()}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoredRoomSession;
  } catch {
    return null;
  }
}

function saveRoomSession(session: StoredRoomSession): void {
  try {
    localStorage.setItem(`${SESSION_PREFIX}${session.roomCode.toUpperCase()}`, JSON.stringify(session));
  } catch {
    // ignore
  }
}

function clearRoomSession(roomCode: string): void {
  try {
    localStorage.removeItem(`${SESSION_PREFIX}${roomCode.toUpperCase()}`);
  } catch {
    // ignore
  }
}

export function parseUrlRoomCode(): string {
  const pathMatch = window.location.pathname.match(/^\/room\/([A-Za-z0-9]{4,10})\/?$/);
  if (pathMatch) {
    return pathMatch[1].toUpperCase();
  }
  const params = new URLSearchParams(window.location.search);
  const q = params.get('room');
  return q ? q.trim().toUpperCase() : '';
}

function syncBrowserUrl(roomCode: string | null): void {
  const target = roomCode ? `/room/${roomCode.toUpperCase()}` : '/';
  if (window.location.pathname !== target) {
    window.history.replaceState({}, '', target);
  }
}

interface GameStoreState {
  wsConnected: boolean;
  displayName: string;
  playerId: string | null;
  playerToken: string | null;
  room: RoomView | null;
  draftPlacements: ShipPlacement[];
  clockOffsetMs: number;
  combatLogs: CombatEventLog[];
  lastShotCell: { target: 'enemy' | 'own'; row: number; col: number; result: ShotState } | null;
  errorBanner: string | null;
  busyAction: boolean;

  initConnection: () => void;
  setDisplayName: (name: string) => void;
  clearError: () => void;
  createRoom: (name: string) => void;
  joinRoom: (roomCode: string, name: string, token?: string) => void;
  setDraftPlacements: (placements: ShipPlacement[], syncToServer?: boolean) => void;
  randomizeShips: () => void;
  setReady: (ready: boolean) => void;
  fireAt: (row: number, col: number) => void;
  voteRematch: () => void;
  leaveRoom: () => void;
}

let initialized = false;

function cloneMatrix(m: ShotState[][]): ShotState[][] {
  return m.map((row) => [...row]);
}

function placementsFromShips(ships: PlacedShip[]): ShipPlacement[] {
  return ships.map((s) => ({
    id: s.id,
    row: s.row,
    col: s.col,
    orientation: s.orientation,
  }));
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  wsConnected: false,
  displayName: loadDisplayName(),
  playerId: null,
  playerToken: null,
  room: null,
  draftPlacements: [],
  clockOffsetMs: 0,
  combatLogs: [],
  lastShotCell: null,
  errorBanner: null,
  busyAction: false,

  initConnection: () => {
    if (initialized) return;
    initialized = true;

    wsClient.onConnectionChange((connected) => {
      set({ wsConnected: connected });
      if (connected) {
        // Auto-reconnect if player already had an active room in state or URL session
        const current = get();
        if (current.room && current.playerToken) {
          wsClient.send('JOIN_ROOM', {
            roomCode: current.room.roomCode,
            displayName: current.displayName,
            playerToken: current.playerToken,
          });
          return;
        }

        const urlRoom = parseUrlRoomCode();
        if (urlRoom) {
          const saved = loadRoomSession(urlRoom);
          if (saved && saved.playerToken) {
            set({ displayName: saved.displayName || current.displayName, busyAction: true });
            wsClient.send('JOIN_ROOM', {
              roomCode: urlRoom,
              displayName: saved.displayName || current.displayName || 'Player',
              playerToken: saved.playerToken,
            });
          }
        }
      }
    });

    wsClient.onMessage((msg: ServerMessage) => {
      handleServerMessage(msg, set, get);
    });

    wsClient.connect();
  },

  setDisplayName: (name: string) => {
    set({ displayName: name });
    saveDisplayName(name);
  },

  clearError: () => set({ errorBanner: null }),

  createRoom: (name: string) => {
    const clean = name.trim() || 'Commander';
    saveDisplayName(clean);
    set({ displayName: clean, errorBanner: null, busyAction: true, combatLogs: [], draftPlacements: [] });
    wsClient.send('CREATE_ROOM', { displayName: clean });
  },

  joinRoom: (roomCode: string, name: string, token?: string) => {
    const code = roomCode.trim().toUpperCase();
    if (!code) {
      set({ errorBanner: 'Vui lòng nhập mã phòng hợp lệ.' });
      return;
    }
    const cleanName = name.trim() || 'Commander';
    saveDisplayName(cleanName);
    const saved = token ?? loadRoomSession(code)?.playerToken;
    set({ displayName: cleanName, errorBanner: null, busyAction: true });
    wsClient.send('JOIN_ROOM', {
      roomCode: code,
      displayName: cleanName,
      playerToken: saved || undefined,
    });
  },

  setDraftPlacements: (placements: ShipPlacement[], syncToServer = true) => {
    set({ draftPlacements: placements, errorBanner: null });
    if (syncToServer && placements.length === 5) {
      wsClient.send('PLACE_SHIPS', { ships: placements });
    }
  },

  randomizeShips: () => {
    set({ errorBanner: null });
    wsClient.send('RANDOMIZE_SHIPS', {});
  },

  setReady: (ready: boolean) => {
    const { draftPlacements } = get();
    if (ready && draftPlacements.length < 5) {
      set({ errorBanner: 'Bạn cần xếp đủ 5 tàu lên bàn cờ trước khi bấm Ready.' });
      return;
    }
    set({ errorBanner: null });
    wsClient.send('SET_READY', {
      ready,
      ships: ready ? draftPlacements : undefined,
    });
  },

  fireAt: (row: number, col: number) => {
    const { room, playerId, clockOffsetMs } = get();
    if (!room || room.state !== 'PLAYING') return;
    const estServerNow = Date.now() + clockOffsetMs;
    if (room.coinFlip && estServerNow < room.coinFlip.endsAtMs) return;
    if (!playerId || room.currentTurnId !== playerId) return;
    if (room.opponentBoard && room.opponentBoard.shots[row]?.[col] !== 'UNKNOWN') return;

    wsClient.send('FIRE', { row, col });
  },

  voteRematch: () => {
    wsClient.send('REMATCH_VOTE', {});
  },

  leaveRoom: () => {
    const currentCode = get().room?.roomCode;
    if (currentCode) {
      clearRoomSession(currentCode);
    }
    wsClient.send('LEAVE_ROOM', {});
    syncBrowserUrl(null);
    set({
      room: null,
      playerId: null,
      playerToken: null,
      draftPlacements: [],
      combatLogs: [],
      lastShotCell: null,
      errorBanner: null,
      busyAction: false,
    });
  },
}));

function handleServerMessage(
  msg: ServerMessage,
  set: (partial: Partial<GameStoreState> | ((s: GameStoreState) => Partial<GameStoreState>)) => void,
  get: () => GameStoreState
): void {
  switch (msg.type) {
    case 'ROOM_JOINED': {
      const p = msg.payload as {
        roomCode: string;
        playerId: string;
        playerToken: string;
        state: RoomView;
      };
      const offset = p.state.serverTimeMs ? p.state.serverTimeMs - Date.now() : 0;
      saveRoomSession({
        roomCode: p.roomCode,
        playerId: p.playerId,
        playerToken: p.playerToken,
        displayName: p.state.you.displayName,
      });
      syncBrowserUrl(p.roomCode);
      set({
        playerId: p.playerId,
        playerToken: p.playerToken,
        room: p.state,
        draftPlacements: p.state.myBoard.ships.length > 0 ? placementsFromShips(p.state.myBoard.ships) : get().draftPlacements,
        clockOffsetMs: offset,
        busyAction: false,
        errorBanner: null,
      });
      break;
    }

    case 'ROOM_STATE_UPDATED': {
      const p = msg.payload as { state: RoomView };
      const prevState = get().room?.state;
      const offset = p.state.serverTimeMs ? p.state.serverTimeMs - Date.now() : get().clockOffsetMs;
      const enteringFreshPlacing = prevState === 'FINISHED' && p.state.state === 'PLACING';

      set({
        room: p.state,
        clockOffsetMs: offset,
        draftPlacements: enteringFreshPlacing
          ? []
          : p.state.myBoard.ships.length > 0
          ? placementsFromShips(p.state.myBoard.ships)
          : get().draftPlacements,
        combatLogs: enteringFreshPlacing ? [] : get().combatLogs,
        lastShotCell: enteringFreshPlacing ? null : get().lastShotCell,
        busyAction: false,
      });
      break;
    }

    case 'SHIPS_UPDATED': {
      const p = msg.payload as { ships: PlacedShip[]; ready: boolean };
      set((s) => ({
        draftPlacements: placementsFromShips(p.ships),
        room: s.room
          ? {
              ...s.room,
              you: { ...s.room.you, fleetPlaced: p.ships.length === 5, ready: p.ready },
              myBoard: { ...s.room.myBoard, ships: p.ships },
            }
          : null,
      }));
      break;
    }

    case 'SHOT_RESOLVED': {
      const p = msg.payload as ShotResolvedPayload;
      set((s) => {
        if (!s.room) return {};
        const isMeShooter = p.shooterId === s.playerId;
        const offset = p.serverTimeMs ? p.serverTimeMs - Date.now() : s.clockOffsetMs;

        const nextRoom: RoomView = {
          ...s.room,
          serverTimeMs: p.serverTimeMs,
          currentTurnId: p.currentTurnId,
          turnDurationMs: p.turnDurationMs || s.room.turnDurationMs,
          turnDeadlineMs: p.turnDeadlineMs,
        };

        if (isMeShooter && s.room.opponentBoard) {
          const oppShots = cloneMatrix(s.room.opponentBoard.shots);
          const sunkShips = [...s.room.opponentBoard.sunkShips];
          let shipsRemaining = s.room.opponentBoard.shipsRemaining;
          let hitsLanded = s.room.opponentBoard.hitsLanded;

          if (p.result === 'HIT') {
            oppShots[p.row][p.col] = 'HIT';
            hitsLanded += 1;
          } else if (p.result === 'SUNK' && p.sunkShip) {
            hitsLanded += 1;
            const orient = p.sunkShip.orientation;
            for (let i = 0; i < p.sunkShip.size; i++) {
              const r = orient === 'V' ? p.sunkShip.row + i : p.sunkShip.row;
              const c = orient === 'H' ? p.sunkShip.col + i : p.sunkShip.col;
              oppShots[r][c] = 'SUNK';
            }
            if (!sunkShips.some((sh) => sh.id === p.sunkShip!.id)) {
              sunkShips.push(p.sunkShip);
              shipsRemaining = Math.max(0, shipsRemaining - 1);
            }
          } else {
            oppShots[p.row][p.col] = 'MISS';
          }

          nextRoom.opponentBoard = {
            ...s.room.opponentBoard,
            shots: oppShots,
            sunkShips,
            shipsRemaining,
            hitsLanded,
          };
        } else if (!isMeShooter) {
          const myShots = cloneMatrix(s.room.myBoard.shots);
          let myShips = s.room.myBoard.ships.map((sh) => ({ ...sh }));
          let hitsTaken = s.room.myBoard.hitsTaken;

          if (p.result === 'HIT') {
            myShots[p.row][p.col] = 'HIT';
            hitsTaken += 1;
          } else if (p.result === 'SUNK' && p.sunkShip) {
            hitsTaken += 1;
            const orient = p.sunkShip.orientation;
            for (let i = 0; i < p.sunkShip.size; i++) {
              const r = orient === 'V' ? p.sunkShip.row + i : p.sunkShip.row;
              const c = orient === 'H' ? p.sunkShip.col + i : p.sunkShip.col;
              myShots[r][c] = 'SUNK';
            }
            myShips = myShips.map((sh) =>
              sh.id === p.sunkShip!.id ? { ...sh, sunk: true, hits: sh.size } : sh
            );
          } else {
            myShots[p.row][p.col] = 'MISS';
          }

          nextRoom.myBoard = {
            ships: myShips,
            shots: myShots,
            hitsTaken,
          };
        }

        const logEntry: CombatEventLog = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          shooterId: p.shooterId,
          row: p.row,
          col: p.col,
          result: p.result,
          shipName: p.sunkShip?.name,
          timestamp: Date.now(),
        };

        return {
          room: nextRoom,
          clockOffsetMs: offset,
          lastShotCell: {
            target: isMeShooter ? 'enemy' : 'own',
            row: p.row,
            col: p.col,
            result: p.result,
          },
          combatLogs: [logEntry, ...s.combatLogs].slice(0, 10),
        };
      });
      break;
    }

    case 'TURN_CHANGED': {
      const p = msg.payload as TurnChangedPayload;
      set((s) => {
        if (!s.room) return {};
        const offset = p.serverTimeMs ? p.serverTimeMs - Date.now() : s.clockOffsetMs;
        return {
          clockOffsetMs: offset,
          room: {
            ...s.room,
            currentTurnId: p.currentTurnId,
            turnDurationMs: p.turnDurationMs || s.room.turnDurationMs,
            turnDeadlineMs: p.turnDeadlineMs,
            serverTimeMs: p.serverTimeMs,
          },
        };
      });
      break;
    }

    case 'OPPONENT_STATUS': {
      const p = msg.payload as { connected: boolean; reconnectDeadlineMs?: number };
      set((s) => {
        if (!s.room || !s.room.opponent) return {};
        return {
          room: {
            ...s.room,
            opponent: {
              ...s.room.opponent,
              connected: p.connected,
              reconnectDeadlineMs: p.reconnectDeadlineMs,
            },
          },
        };
      });
      break;
    }

    case 'GAME_OVER': {
      const p = msg.payload as {
        winnerId: string;
        reason: RoomView['finishReason'];
        enemyShips: PlacedShip[];
        state: RoomView;
      };
      set({
        room: {
          ...p.state,
          winnerId: p.winnerId,
          finishReason: p.reason,
          opponentBoard: p.state.opponentBoard
            ? {
                ...p.state.opponentBoard,
                revealedShips: p.enemyShips ?? p.state.opponentBoard.revealedShips,
              }
            : p.state.opponentBoard,
        },
      });
      break;
    }

    case 'REMATCH_UPDATED': {
      const p = msg.payload as { requesterId: string; acceptedPlayerIds: string[] };
      set((s) => {
        if (!s.room) return {};
        const myAccepted = p.acceptedPlayerIds.includes(s.room.you.id);
        const oppAccepted = s.room.opponent ? p.acceptedPlayerIds.includes(s.room.opponent.id) : false;
        return {
          room: {
            ...s.room,
            you: { ...s.room.you, rematchAccepted: myAccepted },
            opponent: s.room.opponent ? { ...s.room.opponent, rematchAccepted: oppAccepted } : undefined,
          },
        };
      });
      break;
    }

    case 'ERROR': {
      const p = msg.payload as { code: string; message: string };
      // If room expired while auto-reconnecting via stale URL session, clear stale token
      if (p.code === 'ROOM_NOT_FOUND') {
        const urlRoom = parseUrlRoomCode();
        if (urlRoom) clearRoomSession(urlRoom);
      }
      set({
        errorBanner: translateError(p.code, p.message),
        busyAction: false,
      });
      break;
    }
  }
}

function translateError(code: string, fallback: string): string {
  switch (code) {
    case 'ROOM_NOT_FOUND':
      return 'Không tìm thấy phòng hoặc phòng đã hết hạn.';
    case 'ROOM_FULL':
      return 'Phòng này đã đủ 2 người chơi.';
    case 'INVALID_PLACEMENT':
      return 'Vị trí đặt tàu không hợp lệ (tràn biên hoặc chồng lấn).';
    case 'FLEET_INCOMPLETE':
      return 'Vui lòng xếp đủ 5 tàu lên bàn cờ trước khi bấm Sẵn sàng.';
    case 'COOLDOWN_ACTIVE':
      return 'Đang chờ xử lý lượt.';
    case 'COIN_FLIP_ACTIVE':
      return 'Đang tung đồng xu chọn người đi trước...';
    case 'NOT_YOUR_TURN':
      return 'Chưa đến lượt của bạn! Hãy chờ đối thủ bắn.';
    case 'ALREADY_SHOT':
      return 'Ô này đã được bắn trước đó.';
    default:
      return fallback;
  }
}
