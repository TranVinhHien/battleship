import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { FLEET_SPECS, ShipPlacement } from '../types/game';

interface ShipSelectorProps {
  placements: ShipPlacement[];
  selectedShipId: string | null;
  ready: boolean;
  onSelectShip: (shipId: string) => void;
  onDragStartShip: (shipId: string) => void;
}

export const ShipSelector: React.FC<ShipSelectorProps> = ({
  placements,
  selectedShipId,
  ready,
  onSelectShip,
  onDragStartShip,
}) => {
  const placedIds = new Set(placements.map((p) => p.id));

  return (
    <div className="medieval-panel rounded-lg p-3 w-full">
      <div className="flex items-center justify-between mb-2">
        <span className="font-display text-xs font-bold uppercase tracking-wider text-gold-200">
          Hạm Đội ({placements.length}/5)
        </span>
        <span className="text-[11px] text-gold-100/75">1×2 • 2×3 • 1×4 • 1×5</span>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {FLEET_SPECS.map((spec) => {
          const isPlaced = placedIds.has(spec.id);
          const isSelected = selectedShipId === spec.id;

          return (
            <button
              key={spec.id}
              type="button"
              draggable={!ready}
              onDragStart={() => !ready && onDragStartShip(spec.id)}
              onClick={() => !ready && onSelectShip(spec.id)}
              className={`relative flex flex-col items-center justify-between p-1.5 rounded border transition ${
                ready
                  ? 'opacity-75 cursor-default bg-stoneplate-900/60 border-slate-600/50'
                  : isSelected
                  ? 'bg-sky-500/35 border-gold-200 ring-2 ring-sky-300/70 shadow'
                  : isPlaced
                  ? 'bg-stoneplate-900/80 border-emerald-400/55 hover:border-gold-300'
                  : 'bg-stoneplate-900/85 border-gold-500/40 hover:border-gold-300'
              }`}
              title={`${spec.name} (${spec.size} ô)`}
            >
              {isPlaced && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 absolute top-1 right-1" />
              )}
              <div className="w-full h-7 flex items-center justify-center">
                <img
                  src={spec.image}
                  alt={spec.name}
                  draggable={false}
                  className="max-w-full max-h-full object-contain drop-shadow"
                />
              </div>
              <span className="text-[10px] font-bold text-gold-100 mt-0.5 leading-tight truncate w-full text-center">
                {spec.size} ô
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
