export const BOARD_SIZE = 10;
// Reference-matching layout: columns 1-10 across the top, rows A-J down the left
export const COL_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] as const;
export const ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;

export type Orientation = 'H' | 'V';
export type ShotState = 'UNKNOWN' | 'MISS' | 'HIT' | 'SUNK';
export type RoomState = 'WAITING' | 'PLACING' | 'PLAYING' | 'FINISHED';
export type FinishReason = 'ALL_SUNK' | 'OPPONENT_LEFT' | 'DISCONNECT_TIMEOUT';

export interface Coord {
  row: number;
  col: number;
}

export interface ShipSpec {
  id: string;
  name: string;
  size: number;
  image: string;
}

/**
 * 5 unique medieval warships:
 * 1x5 (carrier), 1x4 (battleship), 2x3 (cruiser, submarine), 1x2 (destroyer) = 17 cells
 */
export const FLEET_SPECS: ShipSpec[] = [
  { id: 'carrier', name: 'Chiến Hạm 5', size: 5, image: '/ships/carrier.png' },
  { id: 'battleship', name: 'Hộ Vệ Hạm 4', size: 4, image: '/ships/battleship.png' },
  { id: 'cruiser', name: 'Thập Tự Hạm 3', size: 3, image: '/ships/cruiser.png' },
  { id: 'submarine', name: 'Thiết Giáp Hạm 3', size: 3, image: '/ships/submarine.png' },
  { id: 'destroyer', name: 'Trinh Sát Hạm 2', size: 2, image: '/ships/destroyer.png' },
];

export interface ShipPlacement {
  id: string;
  row: number;
  col: number;
  orientation: Orientation;
}

export interface PlacedShip extends ShipPlacement {
  name: string;
  size: number;
  hits: number;
  sunk: boolean;
}

export interface OwnBoardView {
  ships: PlacedShip[];
  shots: ShotState[][];
  hitsTaken: number;
}

export interface OpponentBoardView {
  shots: ShotState[][];
  sunkShips: PlacedShip[];
  shipsRemaining: number;
  hitsLanded: number;
  revealedShips?: PlacedShip[];
}

export interface PlayerPublicInfo {
  id: string;
  displayName: string;
  connected: boolean;
  fleetPlaced: boolean;
  ready: boolean;
  rematchAccepted: boolean;
  reconnectDeadlineMs?: number;
}

export interface CoinFlipInfo {
  winnerId: string;
  winnerName: string;
  startsAtMs: number;
  endsAtMs: number;
}

export interface RoomView {
  roomCode: string;
  state: RoomState;
  you: PlayerPublicInfo;
  opponent?: PlayerPublicInfo;
  myBoard: OwnBoardView;
  opponentBoard?: OpponentBoardView;
  currentTurnId?: string;
  turnDurationMs: number;
  turnDeadlineMs?: number;
  coinFlip?: CoinFlipInfo;
  serverTimeMs: number;
  winnerId?: string;
  finishReason?: FinishReason;
}

export interface ShotResolvedPayload {
  shooterId: string;
  targetId: string;
  row: number;
  col: number;
  result: ShotState;
  sunkShip?: PlacedShip;
  currentTurnId: string;
  turnChanged: boolean;
  turnDurationMs: number;
  turnDeadlineMs: number;
  serverTimeMs: number;
}

export interface TurnChangedPayload {
  currentTurnId: string;
  reason: string;
  turnDurationMs: number;
  turnDeadlineMs: number;
  serverTimeMs: number;
}

export interface CombatEventLog {
  id: string;
  shooterId: string;
  row: number;
  col: number;
  result: ShotState;
  shipName?: string;
  timestamp: number;
}

export function formatCoord(row: number, col: number): string {
  return `${ROW_LABELS[row] ?? '?'}${COL_LABELS[col] ?? '?'}`;
}

export function getShipSpec(id: string): ShipSpec | undefined {
  return FLEET_SPECS.find((s) => s.id === id);
}

/**
 * Pure UI helper for visual hover preview during ship placement.
 * Authoritative validation is always enforced by the Go server.
 */
export function getShipCells(
  row: number,
  col: number,
  size: number,
  orientation: Orientation
): { cells: Coord[]; inBounds: boolean } {
  const cells: Coord[] = [];
  let inBounds = true;
  for (let i = 0; i < size; i++) {
    const r = orientation === 'V' ? row + i : row;
    const c = orientation === 'H' ? col + i : col;
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) {
      inBounds = false;
    } else {
      cells.push({ row: r, col: c });
    }
  }
  return { cells, inBounds: inBounds && cells.length === size };
}
