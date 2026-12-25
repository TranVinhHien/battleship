import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Move,
  MousePointerClick,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Coord,
  FLEET_SPECS,
  Orientation,
  RoomView,
  ShipPlacement,
  getShipCells,
} from '../types/game';
import { BoardGrid } from '../components/BoardGrid';
import { ShipSelector } from '../components/ShipSelector';

interface PlacingScreenProps {
  room: RoomView;
  placements: ShipPlacement[];
  onChangePlacements: (next: ShipPlacement[], syncToServer?: boolean) => void;
  onRandomize: () => void;
  onSetReady: (ready: boolean) => void;
}

export const PlacingScreen: React.FC<PlacingScreenProps> = ({
  room,
  placements,
  onChangePlacements,
  onRandomize,
  onSetReady,
}) => {
  const [selectedShipId, setSelectedShipId] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<Orientation>('H');
  const [hoverCoord, setHoverCoord] = useState<Coord | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [draggingShipId, setDraggingShipId] = useState<string | null>(null);

  const autoRandomizedRef = useRef<string | null>(null);

  const isReady = room.you.ready;
  const isWaiting = room.state === 'WAITING';

  // Auto-populate a valid random fleet once when entering a fresh room (matches reference Deploy Fleet experience)
  useEffect(() => {
    const key = `${room.roomCode}_${room.state}`;
    if (
      (room.state === 'WAITING' || room.state === 'PLACING') &&
      placements.length === 0 &&
      room.myBoard.ships.length === 0 &&
      autoRandomizedRef.current !== key
    ) {
      autoRandomizedRef.current = key;
      onRandomize();
    }
  }, [room.roomCode, room.state, placements.length, room.myBoard.ships.length, onRandomize]);

  const canPlaceShipAt = useCallback(
    (shipId: string, row: number, col: number, orient: Orientation): boolean => {
      const spec = FLEET_SPECS.find((s) => s.id === shipId);
      if (!spec) return false;
      const { cells, inBounds } = getShipCells(row, col, spec.size, orient);
      if (!inBounds) return false;

      const occupied = new Set<string>();
      placements.forEach((pl) => {
        if (pl.id === shipId) return;
        const otherSpec = FLEET_SPECS.find((s) => s.id === pl.id);
        if (!otherSpec) return;
        getShipCells(pl.row, pl.col, otherSpec.size, pl.orientation).cells.forEach((c) =>
          occupied.add(`${c.row},${c.col}`)
        );
      });

      return cells.every((c) => !occupied.has(`${c.row},${c.col}`));
    },
    [placements]
  );

  const rotateShipInPlace = useCallback(
    (shipId: string) => {
      if (isReady) return;
      const existing = placements.find((p) => p.id === shipId);
      if (!existing) {
        setOrientation((prev) => (prev === 'H' ? 'V' : 'H'));
        return;
      }

      const nextOrient: Orientation = existing.orientation === 'H' ? 'V' : 'H';
      // Try rotating directly in place first
      if (canPlaceShipAt(shipId, existing.row, existing.col, nextOrient)) {
        const updated = placements.map((p) =>
          p.id === shipId ? { ...p, orientation: nextOrient } : p
        );
        setOrientation(nextOrient);
        onChangePlacements(updated, updated.length === 5);
        return;
      }

      // Smart nudge back inside board bounds if near edge (feels super smooth!)
      const spec = FLEET_SPECS.find((s) => s.id === shipId);
      if (!spec) return;
      const maxRow = nextOrient === 'V' ? 10 - spec.size : 9;
      const maxCol = nextOrient === 'H' ? 10 - spec.size : 9;
      const clampedRow = Math.min(existing.row, maxRow);
      const clampedCol = Math.min(existing.col, maxCol);
      if (canPlaceShipAt(shipId, clampedRow, clampedCol, nextOrient)) {
        const updated = placements.map((p) =>
          p.id === shipId
            ? { ...p, row: clampedRow, col: clampedCol, orientation: nextOrient }
            : p
        );
        setOrientation(nextOrient);
        onChangePlacements(updated, updated.length === 5);
      }
    },
    [isReady, placements, canPlaceShipAt, onChangePlacements]
  );

  // Keyboard shortcut 'R' to rotate selected ship
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'r' || e.key === 'R') {
        if (
          document.activeElement?.tagName === 'INPUT' ||
          document.activeElement?.tagName === 'TEXTAREA'
        ) {
          return;
        }
        e.preventDefault();
        if (selectedShipId) {
          rotateShipInPlace(selectedShipId);
        } else {
          setOrientation((prev) => (prev === 'H' ? 'V' : 'H'));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedShipId, rotateShipInPlace]);

  const placeShipAt = (shipId: string, row: number, col: number, orientOverride?: Orientation) => {
    if (isReady) return;
    const useOrient = orientOverride ?? orientation;
    if (!canPlaceShipAt(shipId, row, col, useOrient)) return;

    const filtered = placements.filter((p) => p.id !== shipId);
    const next: ShipPlacement[] = [
      ...filtered,
      { id: shipId, row, col, orientation: useOrient },
    ];
    onChangePlacements(next, next.length === 5);
  };

  const handleBoardCellClick = (row: number, col: number) => {
    if (isReady) return;

    // Reference UX: "Click to rotate" when clicking directly on an already-placed ship!
    const clickedShip = placements.find((pl) => {
      const spec = FLEET_SPECS.find((s) => s.id === pl.id);
      if (!spec) return false;
      return getShipCells(pl.row, pl.col, spec.size, pl.orientation).cells.some(
        (c) => c.row === row && c.col === col
      );
    });

    if (clickedShip) {
      setSelectedShipId(clickedShip.id);
      rotateShipInPlace(clickedShip.id);
      return;
    }

    if (selectedShipId) {
      placeShipAt(selectedShipId, row, col);
    }
  };

  const preview = useMemo(() => {
    if (isReady || !hoverCoord) return null;
    const activeId = draggingShipId ?? selectedShipId;
    if (!activeId) return null;
    const existing = placements.find((p) => p.id === activeId);
    const activeOrient = draggingShipId && existing ? existing.orientation : orientation;
    // Only show preview while dragging, or if selected ship isn't placed yet
    if (!draggingShipId && existing) return null;

    const spec = FLEET_SPECS.find((s) => s.id === activeId);
    if (!spec) return null;
    const { cells } = getShipCells(hoverCoord.row, hoverCoord.col, spec.size, activeOrient);
    const valid = canPlaceShipAt(activeId, hoverCoord.row, hoverCoord.col, activeOrient);
    return { cells, valid };
  }, [isReady, hoverCoord, draggingShipId, selectedShipId, placements, orientation, canPlaceShipAt]);

  const inviteUrl = `${window.location.origin}/room/${room.roomCode}`;

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      window.prompt('Sao chép link mời:', inviteUrl);
    }
  };

  const canReady = !isWaiting && placements.length === 5;

  return (
    <div className="max-w-5xl mx-auto px-4 py-4 sm:py-6 flex flex-col items-center">
      {/* Reference-style Top Banner: "Deploy Fleet" */}
      <div className="medieval-banner w-full max-w-[540px] py-2 px-6 text-center rounded-[2px] mb-3">
        <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-wider drop-shadow">
          Deploy Fleet — Xếp Hạm Đội
        </h2>
      </div>

      {/* Compact Room / Opponent Status Strip */}
      {isWaiting ? (
        <div className="medieval-panel rounded-lg px-4 py-2.5 mb-4 w-full max-w-[740px] flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm text-gold-100">
            <Loader2 className="w-4 h-4 animate-spin text-gold-300 shrink-0" />
            <span>
              Chờ người chơi thứ 2 (1/2) — Mã phòng:{' '}
              <strong className="font-mono text-gold-300 tracking-widest">{room.roomCode}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={copyInvite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-gradient-to-b from-cyan-600 to-cyan-900 hover:from-cyan-500 hover:to-cyan-800 text-white text-xs font-bold border border-gold-300/80 shadow transition shrink-0"
          >
            {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedInvite ? 'Đã copy link!' : 'Copy Link Mời'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 mb-4 w-full max-w-[600px]">
          <div className="medieval-panel rounded px-3 py-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-white truncate">
              <Users className="w-4 h-4 text-gold-300 shrink-0" />
              {room.you.displayName} (Bạn)
            </span>
            <span
              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${
                room.you.ready
                  ? 'bg-emerald-900/75 text-emerald-200 border-emerald-400/60'
                  : 'bg-stoneplate-900 text-gold-200 border-gold-400/40'
              }`}
            >
              {room.you.ready ? 'Ready' : 'Đang xếp'}
            </span>
          </div>

          <div className="medieval-panel rounded px-3 py-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-white truncate">
              <UserCheck className="w-4 h-4 text-sky-300 shrink-0" />
              {room.opponent?.displayName ?? 'Đối thủ'}
            </span>
            <span
              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${
                room.opponent?.ready
                  ? 'bg-emerald-900/75 text-emerald-200 border-emerald-400/60'
                  : 'bg-stoneplate-900 text-gold-200 border-gold-400/40'
              }`}
            >
              {room.opponent?.ready ? 'Ready' : 'Đang xếp'}
            </span>
          </div>
        </div>
      )}

      {/* Main Layout Matching Reference Image: [10x10 Translucent Grid] + [Right Tool Column] */}
      <div className="flex flex-col md:flex-row items-center md:items-stretch justify-center gap-5 sm:gap-7">
        {/* Center: Translucent 10x10 Board */}
        <div className="flex flex-col items-center gap-3">
          <BoardGrid
            mode="placing"
            placements={placements}
            preview={preview}
            selectedShipId={selectedShipId}
            disabled={isReady}
            onCellClick={handleBoardCellClick}
            onCellHover={setHoverCoord}
            onShipDragStart={(shipId) => {
              setDraggingShipId(shipId);
              setSelectedShipId(shipId);
              const existing = placements.find((p) => p.id === shipId);
              if (existing) setOrientation(existing.orientation);
            }}
            onCellDrop={(row, col) => {
              const targetId = draggingShipId ?? selectedShipId;
              if (targetId) {
                const existing = placements.find((p) => p.id === targetId);
                placeShipAt(targetId, row, col, existing?.orientation ?? orientation);
              }
              setDraggingShipId(null);
            }}
          />

          {/* Compact 5-ship unique icon tray directly below grid */}
          <div className="w-full max-w-[490px]">
            <ShipSelector
              placements={placements}
              selectedShipId={selectedShipId}
              ready={isReady}
              onSelectShip={(shipId) => {
                setSelectedShipId(shipId);
                const existing = placements.find((p) => p.id === shipId);
                if (existing) setOrientation(existing.orientation);
              }}
              onDragStartShip={(shipId) => {
                setDraggingShipId(shipId);
                setSelectedShipId(shipId);
                const existing = placements.find((p) => p.id === shipId);
                if (existing) setOrientation(existing.orientation);
              }}
            />
          </div>
        </div>

        {/* Right Side Control Column (matches reference Drag to move / Click to rotate / Round Shuffle) */}
        <div className="flex md:flex-col items-center justify-center gap-4 md:gap-5 md:w-32 shrink-0 md:pt-7">
          <div className="medieval-panel rounded-sm px-3 py-4 w-32 md:w-full flex flex-col items-center justify-center gap-5 text-center">
            <div className="flex flex-col items-center gap-1.5">
              <span className="text-xs sm:text-sm font-semibold text-white leading-tight drop-shadow">
                Drag to
                <br />
                move
              </span>
              <Move className="w-8 h-8 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]" />
              <span className="text-[10px] text-gold-200/80">(Kéo di chuyển)</span>
            </div>

            <div className="w-16 h-[1px] bg-gold-400/40" />

            <div className="flex flex-col items-center gap-1.5">
              <span className="text-xs sm:text-sm font-semibold text-white leading-tight drop-shadow">
                Click to
                <br />
                rotate
              </span>
              <MousePointerClick className="w-8 h-8 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]" />
              <span className="text-[10px] text-gold-200/80">(Chạm xoay / R)</span>
            </div>
          </div>

          {/* Glossy Round Cyan-Gold Randomize Button */}
          <button
            type="button"
            disabled={isReady}
            onClick={onRandomize}
            title="Xếp ngẫu nhiên hạm đội"
            className="medieval-btn-circle w-20 h-20 flex items-center justify-center shrink-0"
          >
            <div className="medieval-btn-circle-inner w-full h-full flex flex-col items-center justify-center text-white">
              <RefreshCw className="w-8 h-8 drop-shadow-[0_2px_3px_rgba(0,0,0,0.55)]" />
            </div>
          </button>
        </div>
      </div>

      {/* Bottom Center Hexagonal Gold-Bordered READY! Button (matches reference) */}
      <div className="mt-6 flex justify-center w-full">
        <button
          type="button"
          disabled={isWaiting || (!isReady && !canReady)}
          onClick={() => onSetReady(!isReady)}
          className={`medieval-btn-hex h-12 sm:h-14 w-64 sm:w-72 ${
            isReady ? 'medieval-btn-hex-amber' : ''
          }`}
        >
          <span className="medieval-btn-hex-inner font-display font-bold text-base sm:text-lg tracking-widest uppercase">
            {isWaiting
              ? 'CHỜ ĐỐI THỦ...'
              : isReady
              ? 'HỦY SẴN SÀNG'
              : 'READY!'}
          </span>
        </button>
      </div>
    </div>
  );
};
