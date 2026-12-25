import React, { useState } from 'react';
import { Anchor, ArrowRight, Swords, Users } from 'lucide-react';
import { FLEET_SPECS } from '../types/game';

interface HomeScreenProps {
  initialName: string;
  invitedRoomCode: string;
  wsConnected: boolean;
  busy: boolean;
  onCreateRoom: (displayName: string) => void;
  onJoinRoom: (roomCode: string, displayName: string) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  initialName,
  invitedRoomCode,
  wsConnected,
  busy,
  onCreateRoom,
  onJoinRoom,
}) => {
  const [name, setName] = useState(initialName || '');
  const [roomInput, setRoomInput] = useState(invitedRoomCode || '');

  const effectiveName = name.trim() || 'Thuyền Trưởng';

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsConnected || busy) return;
    onCreateRoom(effectiveName);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsConnected || busy || !roomInput.trim()) return;
    onJoinRoom(roomInput.trim().toUpperCase(), effectiveName);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-14">
      {/* Medieval Title Banner */}
      <div className="text-center mb-7">
        <div className="inline-block medieval-banner px-8 py-3 rounded-sm mb-3">
          <div className="flex items-center justify-center gap-3">
            <Swords className="w-6 h-6 text-gold-300" />
            <h2 className="font-display text-2xl sm:text-4xl font-extrabold tracking-wider text-gold-100 drop-shadow">
              HẢI CHIẾN 1v1
            </h2>
            <Swords className="w-6 h-6 text-gold-300 scale-x-[-1]" />
          </div>
        </div>
        <p className="text-gold-100 font-medium text-sm sm:text-base max-w-lg mx-auto drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
          Lập phòng nhận link mời bạn bè, dàn trận 5 chiến hạm trung cổ và khai hỏa đánh chìm hạm đội đối phương!
        </p>

        {/* Mini Fleet Preview Strip */}
        <div className="mt-4 inline-flex items-center gap-3 medieval-panel px-4 py-2 rounded-lg">
          {FLEET_SPECS.map((ship) => (
            <div key={ship.id} className="flex flex-col items-center" title={`${ship.name} (${ship.size} ô)`}>
              <img
                src={ship.image}
                alt={ship.name}
                className="h-5 sm:h-6 w-auto object-contain drop-shadow"
              />
              <span className="text-[10px] font-bold text-gold-200 mt-0.5">{ship.size} ô</span>
            </div>
          ))}
        </div>
      </div>

      {/* Display Name Panel */}
      <div className="medieval-panel rounded-lg p-5 mb-5">
        <label className="block font-display text-xs font-bold uppercase tracking-wider text-gold-200 mb-2">
          Danh Xưng Thuyền Trưởng
        </label>
        <input
          type="text"
          maxLength={24}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nhập tên của bạn (VD: Alice)..."
          className="w-full px-4 py-3 rounded bg-stoneplate-900/90 border-2 border-gold-400/55 focus:border-gold-200 focus:outline-none text-gold-100 placeholder-slate-400 text-base shadow-inner"
        />
      </div>

      {invitedRoomCode ? (
        <form onSubmit={handleJoin} className="medieval-panel rounded-lg p-6 text-center">
          <div className="inline-flex items-center gap-2 text-gold-200 font-display text-xs font-bold uppercase tracking-wider mb-2">
            <Users className="w-4 h-4" />
            Chiến Thư Vào Phòng Đấu
          </div>
          <p className="text-slate-100 text-base mb-6">
            Bạn được mời tham gia phòng{' '}
            <span className="font-mono font-bold text-gold-200 px-3 py-1 rounded bg-stoneplate-900 border border-gold-400/60">
              {invitedRoomCode}
            </span>
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              type="submit"
              disabled={!wsConnected || busy}
              className="medieval-btn-hex h-12 w-full sm:w-64"
            >
              <span className="medieval-btn-hex-inner font-display font-bold text-sm uppercase tracking-wider px-5">
                Vào Phòng {invitedRoomCode}
                <ArrowRight className="w-4 h-4" />
              </span>
            </button>
            <button
              type="button"
              onClick={handleCreate}
              disabled={!wsConnected || busy}
              className="medieval-btn-hex medieval-btn-hex-slate h-12 w-full sm:w-48"
            >
              <span className="medieval-btn-hex-inner font-display font-bold text-xs uppercase tracking-wider px-4">
                Tạo Phòng Khác
              </span>
            </button>
          </div>
        </form>
      ) : (
        <div className="grid sm:grid-cols-2 gap-5">
          {/* Create Room */}
          <div className="medieval-panel rounded-lg p-6 flex flex-col justify-between items-center text-center">
            <div>
              <div className="w-12 h-12 mx-auto rounded-full bg-gradient-to-b from-gold-300 to-gold-600 p-[2px] mb-3 shadow">
                <div className="w-full h-full rounded-full bg-stoneplate-900 flex items-center justify-center text-gold-200">
                  <Anchor className="w-6 h-6" />
                </div>
              </div>
              <h3 className="font-display text-lg font-bold text-gold-100 mb-1.5">
                Tạo Phòng 1v1
              </h3>
              <p className="text-xs text-slate-200/85 leading-relaxed mb-6">
                Khởi tạo chiến trường riêng và gửi mã phòng / link mời cho đối thủ.
              </p>
            </div>
            <button
              type="button"
              disabled={!wsConnected || busy}
              onClick={handleCreate}
              className="medieval-btn-hex h-12 w-full max-w-[240px]"
            >
              <span className="medieval-btn-hex-inner font-display font-bold text-sm uppercase tracking-wider px-5">
                Tạo Phòng Mới
              </span>
            </button>
          </div>

          {/* Join Room by Code */}
          <form
            onSubmit={handleJoin}
            className="medieval-panel rounded-lg p-6 flex flex-col justify-between items-center text-center"
          >
            <div className="w-full">
              <div className="w-12 h-12 mx-auto rounded-full bg-gradient-to-b from-gold-300 to-gold-600 p-[2px] mb-3 shadow">
                <div className="w-full h-full rounded-full bg-stoneplate-900 flex items-center justify-center text-sky-200">
                  <Users className="w-6 h-6" />
                </div>
              </div>
              <h3 className="font-display text-lg font-bold text-gold-100 mb-1.5">
                Vào Bằng Mã Phòng
              </h3>
              <input
                type="text"
                maxLength={10}
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="VD: K7M9PX"
                className="w-full px-4 py-2 rounded bg-stoneplate-900/90 border-2 border-gold-400/50 focus:border-gold-200 focus:outline-none font-mono uppercase tracking-[0.25em] text-center text-lg text-gold-200 placeholder-slate-500 mt-1 mb-4"
              />
            </div>
            <button
              type="submit"
              disabled={!wsConnected || busy || roomInput.trim().length === 0}
              className="medieval-btn-hex medieval-btn-hex-amber h-12 w-full max-w-[240px]"
            >
              <span className="medieval-btn-hex-inner font-display font-bold text-sm uppercase tracking-wider px-5">
                Vào Phòng
                <ArrowRight className="w-4 h-4" />
              </span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
