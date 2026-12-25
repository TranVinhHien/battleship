import React, { useMemo } from 'react';
import {
  BOARD_SIZE,
  COL_LABELS,
  Coord,
  FLEET_SPECS,
  PlacedShip,
  ROW_LABELS,
  ShipPlacement,
  ShotState,
  getShipCells,
  getShipSpec,
} from '../types/game';
import { Crosshair, Flame } from 'lucide-react';

interface PreviewOverlay {
  cells: Coord[];
  valid: boolean;
}

interface BoardGridProps {
  mode: 'placing' | 'own' | 'enemy';
  placements?: ShipPlacement[];
  ownShips?: PlacedShip[];
  sunkShips?: PlacedShip[];
  revealedShips?: PlacedShip[];
  shots?: ShotState[][];
  preview?: PreviewOverlay | null;
  selectedShipId?: string | null;
  canFire?: boolean;
  highlightCell?: { row: number; col: number } | null;
  disabled?: boolean;
  compact?: boolean;
  onCellClick?: (row: number, col: number) => void;
  onCellHover?: (coord: Coord | null) => void;
  onShipDragStart?: (shipId: string) => void;
  onCellDrop?: (row: number, col: number) => void;
}

interface RenderableShip {
  id: string;
  row: number;
  col: number;
  size: number;
  orientation: 'H' | 'V';
  image: string;
  sunk: boolean;
  revealedOnly: boolean;
}

export const BoardGrid: React.FC<BoardGridProps> = ({
  mode,
  placements = [],
  ownShips = [],
  sunkShips = [],
  revealedShips = [],
  shots,
  preview,
  selectedShipId,
  canFire = false,
  highlightCell,
  disabled = false,
  compact = false,
  onCellClick,
  onCellHover,
  onShipDragStart,
  onCellDrop,
}) => {
  const renderableShips = useMemo<RenderableShip[]>(() => {
    const out: RenderableShip[] = [];

    if (mode === 'placing' || mode === 'own') {
      const sunkSet = new Set(ownShips.filter((s) => s.sunk).map((s) => s.id));
      const source = placements.length > 0 ? placements : ownShips;
      source.forEach((pl) => {
        const spec = getShipSpec(pl.id);
        if (!spec) return;
        out.push({
          id: pl.id,
          row: pl.row,
          col: pl.col,
          size: spec.size,
          orientation: pl.orientation,
          image: spec.image,
          sunk: sunkSet.has(pl.id),
          revealedOnly: false,
        });
      });
    } else if (mode === 'enemy') {
      // ONLY show ships that have been completely sunk (all cells hit -> SUNK),
      // plus any un-sunk ships revealed after the match ends (FINISHED).
      const added = new Set<string>();
      sunkShips.forEach((sh) => {
        const spec = getShipSpec(sh.id);
        if (!spec) return;
        added.add(sh.id);
        out.push({
          id: sh.id,
          row: sh.row,
          col: sh.col,
          size: sh.size,
          orientation: sh.orientation,
          image: spec.image,
          sunk: true,
          revealedOnly: false,
        });
      });

      revealedShips.forEach((sh) => {
        if (added.has(sh.id)) return;
        const spec = getShipSpec(sh.id);
        if (!spec) return;
        out.push({
          id: sh.id,
          row: sh.row,
          col: sh.col,
          size: sh.size,
          orientation: sh.orientation,
          image: spec.image,
          sunk: sh.sunk,
          revealedOnly: !sh.sunk,
        });
      });
    }

    return out;
  }, [mode, placements, ownShips, sunkShips, revealedShips]);

  // Cells occupied by ships (for soft blue highlight behind ships on placing/own boards)
  const occupiedCellSet = useMemo(() => {
    const map = new Map<string, { shipId: string; sunk: boolean; revealedOnly: boolean }>();
    renderableShips.forEach((sh) => {
      const { cells } = getShipCells(sh.row, sh.col, sh.size, sh.orientation);
      cells.forEach((c) => {
        map.set(`${c.row},${c.col}`, {
          shipId: sh.id,
          sunk: sh.sunk,
          revealedOnly: sh.revealedOnly,
        });
      });
    });
    return map;
  }, [renderableShips]);

  const previewSet = useMemo(() => {
    const set = new Set<string>();
    preview?.cells.forEach((c) => set.add(`${c.row},${c.col}`));
    return set;
  }, [preview]);

  const gridSizeClass = compact
    ? 'w-[280px] h-[280px] sm:w-[340px] sm:h-[340px] md:w-[380px] md:h-[380px]'
    : 'w-[300px] h-[300px] sm:w-[400px] sm:h-[400px] md:w-[460px] md:h-[460px]';

  return (
    <div
      className="inline-block select-none"
      onMouseLeave={() => onCellHover?.(null)}
    >
      {/* Top Row: Numbers 1-10 (matches reference image, high-contrast gold-slate badge) */}
      <div className="flex items-end mb-2">
        <div className="w-7 sm:w-8 shrink-0 mr-1" />
        <div
          className={`grid grid-cols-10 bg-stoneplate-900/75 border border-gold-400/45 rounded-sm py-0.5 ${
            compact
              ? 'w-[280px] sm:w-[340px] md:w-[380px]'
              : 'w-[300px] sm:w-[400px] md:w-[460px]'
          }`}
        >
          {COL_LABELS.map((label) => (
            <div
              key={label}
              className="text-center text-[11px] sm:text-xs font-bold text-gold-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
            >
              {label}
            </div>
          ))}
        </div>
      </div>

      {/* Left Column A-J + Translucent 10x10 Board */}
      <div className="flex">
        <div
          className={`grid grid-rows-10 w-7 sm:w-8 shrink-0 mr-1 bg-stoneplate-900/75 border border-gold-400/45 rounded-sm ${
            compact
              ? 'h-[280px] sm:h-[340px] md:h-[380px]'
              : 'h-[300px] sm:h-[400px] md:h-[460px]'
          }`}
        >
          {ROW_LABELS.map((label) => (
            <div
              key={label}
              className="flex items-center justify-center text-[11px] sm:text-xs font-bold text-gold-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
            >
              {label}
            </div>
          ))}
        </div>

        {/* Relative Board Container */}
        <div className={`relative medieval-grid-frame rounded-[3px] ${gridSizeClass}`}>
          {/* Layer 1: 10x10 Grid Cells (background tints & interaction targets) */}
          <div className="absolute inset-0 grid grid-cols-10 grid-rows-10">
            {Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, idx) => {
              const row = Math.floor(idx / BOARD_SIZE);
              const col = idx % BOARD_SIZE;
              const key = `${row},${col}`;
              const occ = occupiedCellSet.get(key);
              const shot: ShotState = shots?.[row]?.[col] ?? 'UNKNOWN';
              const inPreview = previewSet.has(key);
              const isSelected = occ && selectedShipId === occ.shipId;
              const isHighlighted =
                highlightCell?.row === row && highlightCell?.col === col;
              const isInteractiveEnemy =
                mode === 'enemy' && !disabled && shot === 'UNKNOWN';

              let bgClass = 'bg-transparent';
              if (occ) {
                if (occ.sunk || shot === 'SUNK') {
                  bgClass = 'bg-red-900/45';
                } else if (occ.revealedOnly) {
                  bgClass = 'bg-amber-300/35';
                } else if (isSelected) {
                  bgClass = 'bg-sky-400/55 ring-1 ring-inset ring-sky-700';
                } else {
                  bgClass = 'bg-sky-300/42';
                }
              } else if (shot === 'MISS') {
                bgClass = 'bg-slate-900/20';
              } else if (shot === 'HIT') {
                bgClass = 'bg-orange-600/35';
              } else if (shot === 'SUNK') {
                bgClass = 'bg-red-900/45';
              }

              if (inPreview && preview) {
                bgClass = preview.valid
                  ? 'bg-emerald-400/55 ring-1 ring-inset ring-emerald-700'
                  : 'bg-rose-500/55 ring-1 ring-inset ring-rose-800';
              }

              return (
                <button
                  key={key}
                  type="button"
                  disabled={disabled && mode === 'enemy'}
                  draggable={mode === 'placing' && !disabled && Boolean(occ)}
                  onDragStart={() => {
                    if (mode === 'placing' && occ && onShipDragStart) {
                      onShipDragStart(occ.shipId);
                    }
                  }}
                  onDragOver={(e) => {
                    if (mode === 'placing' && !disabled) {
                      e.preventDefault();
                      onCellHover?.({ row, col });
                    }
                  }}
                  onDrop={(e) => {
                    if (mode === 'placing' && !disabled) {
                      e.preventDefault();
                      onCellDrop?.(row, col);
                    }
                  }}
                  onMouseEnter={() => onCellHover?.({ row, col })}
                  onClick={() => onCellClick?.(row, col)}
                  className={`relative border-[0.5px] border-slate-700/50 transition-colors duration-100 ${bgClass} ${
                    isInteractiveEnemy
                      ? canFire
                        ? 'hover:bg-sky-400/40 cursor-crosshair group'
                        : 'cursor-not-allowed'
                      : mode === 'placing' && !disabled
                      ? occ
                        ? 'cursor-grab active:cursor-grabbing hover:bg-sky-400/50'
                        : 'cursor-pointer hover:bg-sky-200/40'
                      : 'cursor-default'
                  } ${isHighlighted ? 'z-20 ring-2 ring-inset ring-gold-300' : ''}`}
                  aria-label={`Cell ${ROW_LABELS[row]}${COL_LABELS[col]}`}
                >
                  {isInteractiveEnemy && canFire && (
                    <Crosshair className="w-4 h-4 text-sky-900 opacity-0 group-hover:opacity-80 mx-auto transition-opacity" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Layer 2: Multi-cell Medieval Ship Sprites (pointer-events-none so grid clicks pass through cleanly) */}
          <div className="absolute inset-0 pointer-events-none z-10">
            {renderableShips.map((sh) => {
              const isHorizontal = sh.orientation === 'H';
              // Bounding box in % of the 10x10 board
              const leftPct = sh.col * 10;
              const topPct = sh.row * 10;
              const boxWidthPct = isHorizontal ? sh.size * 10 : 10;
              const boxHeightPct = isHorizontal ? 10 : sh.size * 10;

              // For vertical orientation, render an inner horizontal strip of width (size cells) and height (1 cell)
              // rotated 90deg around the box center so the sprite never squashes or clips.
              const spec = FLEET_SPECS.find((f) => f.id === sh.id);
              const isSelected = mode === 'placing' && selectedShipId === sh.id;

              return (
                <div
                  key={`${mode}_${sh.id}`}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${boxWidthPct}%`,
                    height: `${boxHeightPct}%`,
                  }}
                  className={`absolute flex items-center justify-center ${
                    sh.sunk && mode === 'enemy' ? 'animate-sunk-reveal' : ''
                  }`}
                >
                  <div
                    style={
                      isHorizontal
                        ? { width: '96%', height: '94%' }
                        : {
                            // Inside a (1 x size) cell vertical box: swap percentages using exact aspect math
                            width: `${sh.size * 96}%`,
                            height: `${(1 / sh.size) * 94}%`,
                            transform: 'rotate(90deg)',
                          }
                    }
                    className="relative flex items-center justify-center shrink-0"
                  >
                    <img
                      src={sh.image}
                      alt={spec?.name ?? sh.id}
                      draggable={false}
                      className={`w-full h-full object-contain transition-all duration-300 ${
                        sh.sunk
                          ? 'ship-damaged'
                          : sh.revealedOnly
                          ? 'opacity-70 saturate-75 drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]'
                          : isSelected
                          ? 'drop-shadow-[0_0_8px_rgba(56,189,248,0.95)] scale-[1.03]'
                          : 'drop-shadow-[0_3px_5px_rgba(0,0,0,0.5)]'
                      }`}
                    />

                    {/* Subtle cracked/burn overlay banner when ship is SUNK */}
                    {sh.sunk && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="w-[82%] h-[2px] bg-red-500/80 shadow-[0_0_8px_#ef4444] rotate-[-8deg]" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Layer 3: Shot Markers (Water Splash MISS / Burning Flame HIT / Charred Smoke SUNK) */}
          <div className="absolute inset-0 grid grid-cols-10 grid-rows-10 pointer-events-none z-20">
            {Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, idx) => {
              const row = Math.floor(idx / BOARD_SIZE);
              const col = idx % BOARD_SIZE;
              const shot: ShotState = shots?.[row]?.[col] ?? 'UNKNOWN';

              return (
                <div key={`m_${row}_${col}`} className="flex items-center justify-center relative">
                  {shot === 'MISS' && (
                    <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-slate-100/80 border-2 border-sky-800/70 shadow-sm" />
                  )}
                  {shot === 'HIT' && (
                    <div className="relative flex items-center justify-center animate-hit-pop">
                      <span className="absolute w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-orange-500/50 blur-[2px]" />
                      <Flame className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 fill-orange-500 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] relative" />
                    </div>
                  )}
                  {shot === 'SUNK' && (
                    <div className="relative flex items-center justify-center animate-smoke-float">
                      <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-400 fill-orange-600/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
