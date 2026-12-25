import React from 'react';
import { FLEET_SPECS, PlacedShip } from '../types/game';

interface FleetStatusProps {
  title: string;
  sunkShipIds: Set<string>;
}

export const FleetStatus: React.FC<FleetStatusProps> = ({ title, sunkShipIds }) => {
  return (
    <div className="medieval-panel rounded-lg px-3 py-2.5 w-full">
      <div className="text-[11px] font-display font-bold uppercase tracking-wider text-gold-200 mb-2 flex items-center justify-between">
        <span>{title}</span>
        <span className="font-mono text-xs text-sky-200">
          {FLEET_SPECS.length - sunkShipIds.size}/{FLEET_SPECS.length} còn sống
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {FLEET_SPECS.map((spec) => {
          const isSunk = sunkShipIds.has(spec.id);
          return (
            <div
              key={spec.id}
              title={`${spec.name} (${spec.size} ô)`}
              className={`relative flex flex-col items-center justify-between p-1.5 rounded border transition ${
                isSunk
                  ? 'bg-red-950/75 border-red-500/60 opacity-80'
                  : 'bg-stoneplate-900/75 border-gold-400/45'
              }`}
            >
              <div className="w-full h-6 flex items-center justify-center overflow-hidden">
                <img
                  src={spec.image}
                  alt={spec.name}
                  className={`max-w-full max-h-full object-contain ${
                    isSunk ? 'ship-damaged opacity-75' : ''
                  }`}
                />
              </div>
              <div className="flex items-center gap-0.5 mt-1">
                {Array.from({ length: spec.size }, (_, i) => (
                  <span
                    key={i}
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSunk ? 'bg-red-500' : 'bg-gold-300'
                    }`}
                  />
                ))}
              </div>
              {isSunk && (
                <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="w-full h-[2px] bg-red-500 rotate-[-28deg] shadow" />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export function extractSunkIds(ships: PlacedShip[] | undefined): Set<string> {
  const s = new Set<string>();
  ships?.forEach((sh) => {
    if (sh.sunk) s.add(sh.id);
  });
  return s;
}
