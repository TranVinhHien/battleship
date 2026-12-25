import React, { useEffect, useState } from 'react';
import { Anchor, Check, Copy, LogOut, Wifi, WifiOff, AlertTriangle } from 'lucide-react';
import { RoomView } from '../types/game';

interface RoomHeaderProps {
  wsConnected: boolean;
  room: RoomView | null;
  clockOffsetMs: number;
  onLeaveRoom: () => void;
}

export const RoomHeader: React.FC<RoomHeaderProps> = ({
  wsConnected,
  room,
  clockOffsetMs,
  onLeaveRoom,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [oppReconnectSec, setOppReconnectSec] = useState<number | null>(null);

  useEffect(() => {
    const deadline = room?.opponent?.reconnectDeadlineMs;
    if (!room?.opponent || room.opponent.connected || !deadline) {
      setOppReconnectSec(null);
      return;
    }

    const update = () => {
      const estServerNow = Date.now() + clockOffsetMs;
      const sec = Math.max(0, Math.ceil((deadline - estServerNow) / 1000));
      setOppReconnectSec(sec);
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [room?.opponent?.connected, room?.opponent?.reconnectDeadlineMs, clockOffsetMs]);

  const handleCopyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}/room/${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.prompt('Sao chép link mời bên dưới:', url);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b-2 border-gold-400/80 bg-gradient-to-b from-stoneplate-700/95 via-stoneplate-800/95 to-stoneplate-900/95 backdrop-blur-md shadow-lg">
      <div className="max-w-6xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-gradient-to-b from-gold-300 via-gold-400 to-gold-600 p-[2px] shadow-md">
            <div className="w-full h-full rounded-full bg-stoneplate-900 flex items-center justify-center text-gold-200">
              <Anchor className="w-4 h-4" />
            </div>
          </div>
          <div>
            <h1 className="font-display text-base sm:text-lg font-bold tracking-wider text-gold-100 leading-tight drop-shadow">
              BATTLESHIPS <span className="text-gold-300">1v1</span>
            </h1>
            <p className="text-[10px] text-gold-200/75 uppercase tracking-[0.2em]">
              Hải Chiến Trung Cổ
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border shadow-inner ${
              wsConnected
                ? 'bg-emerald-950/65 text-emerald-200 border-emerald-400/50'
                : 'bg-amber-950/75 text-amber-200 border-amber-400/60 animate-pulse'
            }`}
          >
            {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {wsConnected ? 'Đã kết nối' : 'Đang kết nối lại...'}
          </span>

          {room && (
            <>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded bg-stoneplate-900/90 border border-gold-400/60 shadow-inner">
                <span className="text-[11px] text-gold-200/80 uppercase tracking-wider">Phòng:</span>
                <span className="font-mono font-bold text-gold-200 tracking-widest">
                  {room.roomCode}
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold uppercase tracking-wide bg-gradient-to-b from-cyan-600 to-cyan-900 hover:from-cyan-500 hover:to-cyan-800 text-white border border-gold-300/80 shadow transition"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Đã copy link!' : 'Link Mời'}
              </button>

              <button
                type="button"
                onClick={onLeaveRoom}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold bg-gradient-to-b from-rose-900/90 to-rose-950/90 hover:from-rose-800 hover:to-rose-900 text-rose-100 border border-gold-400/50 shadow transition"
                title="Rời phòng"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Rời phòng</span>
              </button>
            </>
          )}
        </div>
      </div>

      {room?.opponent && !room.opponent.connected && room.state !== 'FINISHED' && (
        <div className="bg-amber-950/90 border-t border-gold-400/50 px-4 py-2 text-center text-xs sm:text-sm text-amber-100 flex items-center justify-center gap-2">
          <AlertTriangle className="w-4 h-4 text-gold-300 shrink-0" />
          <span>
            Đối thủ <strong>{room.opponent.displayName}</strong> mất kết nối tạm thời. Chờ kết nối lại
            {oppReconnectSec !== null ? ` (${oppReconnectSec}s)...` : '...'}
          </span>
        </div>
      )}
    </header>
  );
};
