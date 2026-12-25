import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Coins,
  Crosshair,
  Eye,
  Lock,
  LogOut,
  RotateCcw,
  Shield,
  Swords,
  Trophy,
} from 'lucide-react';
import {
  CombatEventLog,
  FinishReason,
  RoomView,
  formatCoord,
} from '../types/game';
import { BoardGrid } from '../components/BoardGrid';
import { FleetStatus, extractSunkIds } from '../components/FleetStatus';

const TOTAL_CELLS = 17;

interface BattleScreenProps {
  room: RoomView;
  clockOffsetMs: number;
  combatLogs: CombatEventLog[];
  lastShotCell: { target: 'enemy' | 'own'; row: number; col: number } | null;
  onFire: (row: number, col: number) => void;
  onVoteRematch: () => void;
  onLeaveRoom: () => void;
}

function formatFinishReason(reason: FinishReason | undefined, isVictory: boolean): string {
  switch (reason) {
    case 'ALL_SUNK':
      return isVictory
        ? 'Bạn đã đánh chìm toàn bộ 5 chiến hạm của đối phương!'
        : 'Toàn bộ hạm đội của bạn đã bị đánh chìm.';
    case 'OPPONENT_LEFT':
      return 'Đối thủ đã rời khỏi chiến trường.';
    case 'DISCONNECT_TIMEOUT':
      return isVictory
        ? 'Đối thủ mất kết nối quá 60 giây.'
        : 'Bạn đã mất kết nối quá 60 giây.';
    default:
      return 'Trận chiến đã kết thúc.';
  }
}

export const BattleScreen: React.FC<BattleScreenProps> = ({
  room,
  clockOffsetMs,
  combatLogs,
  lastShotCell,
  onFire,
  onVoteRematch,
  onLeaveRoom,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [hideResultModal, setHideResultModal] = useState(false);

  const isFinished = room.state === 'FINISHED';
  const isWinner = isFinished && room.winnerId === room.you.id;

  useEffect(() => {
    if (!isFinished) {
      setHideResultModal(false);
    }
  }, [isFinished]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 80);
    return () => window.clearInterval(id);
  }, []);

  const estServerNow = nowMs + clockOffsetMs;
  const isCoinFlipping =
    !isFinished && Boolean(room.coinFlip && estServerNow < room.coinFlip.endsAtMs);
  const coinFlipWinnerIsMe =
    Boolean(room.coinFlip && room.coinFlip.winnerId === room.you.id);

  const isMyTurn = !isFinished && !isCoinFlipping && room.currentTurnId === room.you.id;
  const canFire = isMyTurn;

  const turnDurationMs = room.turnDurationMs || 30_000;
  const turnRemainingMs =
    !isFinished && !isCoinFlipping && room.turnDeadlineMs
      ? Math.max(0, room.turnDeadlineMs - estServerNow)
      : turnDurationMs;
  const turnRemainingSec = Math.ceil(turnRemainingMs / 1000);
  const turnProgressPct = Math.min(100, Math.max(0, (turnRemainingMs / turnDurationMs) * 100));
  const isUrgent = !isFinished && !isCoinFlipping && turnRemainingSec <= 10;

  const myPlacements = useMemo(
    () =>
      room.myBoard.ships.map((s) => ({
        id: s.id,
        row: s.row,
        col: s.col,
        orientation: s.orientation,
      })),
    [room.myBoard.ships]
  );

  const mySunkIds = useMemo(() => extractSunkIds(room.myBoard.ships), [room.myBoard.ships]);
  const enemySunkIds = useMemo(
    () => new Set((room.opponentBoard?.sunkShips ?? []).map((s) => s.id)),
    [room.opponentBoard?.sunkShips]
  );

  const latestLog = combatLogs[0];

  const turnOwnerName =
    room.currentTurnId === room.you.id
      ? 'LƯỢT CỦA BẠN'
      : `LƯỢT CỦA ${(room.opponent?.displayName ?? 'ĐỐI THỦ').toUpperCase()}`;

  return (
    <div className="max-w-6xl mx-auto px-4 py-4 sm:py-6">
      {/* Medieval Turn & Timer HUD */}
      <div
        className={`medieval-panel rounded-lg p-3.5 sm:p-4 mb-5 transition-all ${
          isMyTurn ? 'ring-2 ring-emerald-400/70 shadow-emerald-500/20' : ''
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Score Comparison */}
          <div className="flex items-center justify-between md:justify-start gap-5">
            <div>
              <div className="text-[11px] font-display uppercase tracking-wider text-gold-200">
                {room.you.displayName} (Bạn)
              </div>
              <div className="text-xl font-extrabold text-sky-200 font-mono">
                {room.opponentBoard?.hitsLanded ?? 0}/{TOTAL_CELLS}{' '}
                <span className="text-xs font-sans font-normal text-slate-300">trúng</span>
              </div>
            </div>
            <div className="font-display font-bold text-gold-300 text-lg">VS</div>
            <div>
              <div className="text-[11px] font-display uppercase tracking-wider text-rose-200">
                {room.opponent?.displayName ?? 'Đối thủ'}
              </div>
              <div className="text-xl font-extrabold text-rose-300 font-mono">
                {room.myBoard.hitsTaken}/{TOTAL_CELLS}{' '}
                <span className="text-xs font-sans font-normal text-slate-300">trúng</span>
              </div>
            </div>
          </div>

          {/* Active Turn Indicator + 30s Countdown */}
          {!isFinished ? (
            <div className="flex-1 max-w-md">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold uppercase tracking-wider ${
                    isCoinFlipping
                      ? 'text-gold-200'
                      : isMyTurn
                      ? 'text-emerald-300'
                      : 'text-amber-200'
                  }`}
                >
                  {isCoinFlipping ? (
                    <>
                      <Coins className="w-4 h-4 animate-bounce text-gold-300" />
                      Đang tung đồng xu chọn lượt đầu...
                    </>
                  ) : isMyTurn ? (
                    <>
                      <Swords className="w-4 h-4 text-emerald-300" />
                      {turnOwnerName} — Bắn trúng bắn tiếp!
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4 text-amber-300" />
                      {turnOwnerName} — Chờ đối thủ bắn
                    </>
                  )}
                </span>

                {!isCoinFlipping && (
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-sm font-extrabold px-2 py-0.5 rounded border ${
                      isUrgent
                        ? 'bg-red-950/90 text-red-200 border-red-400 animate-pulse'
                        : 'bg-stoneplate-900/90 text-gold-200 border-gold-400/50'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {turnRemainingSec}s
                  </span>
                )}
              </div>

              <div className="w-full h-3 bg-stoneplate-900 rounded-full overflow-hidden border border-gold-400/60 shadow-inner">
                <div
                  className={`h-full transition-all duration-100 ${
                    isCoinFlipping
                      ? 'w-full bg-gradient-to-r from-gold-500 via-gold-200 to-gold-500 animate-pulse'
                      : isUrgent
                      ? 'bg-gradient-to-r from-red-600 via-orange-500 to-red-400'
                      : isMyTurn
                      ? 'bg-gradient-to-r from-emerald-500 via-cyan-400 to-sky-300'
                      : 'bg-gradient-to-r from-amber-600 via-gold-400 to-gold-200'
                  }`}
                  style={{ width: isCoinFlipping ? '100%' : `${turnProgressPct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span
                className={`px-3 py-1 rounded font-display text-xs font-bold uppercase tracking-wider border ${
                  isWinner
                    ? 'bg-emerald-900/75 text-emerald-200 border-gold-300'
                    : 'bg-rose-950/80 text-rose-200 border-rose-400/60'
                }`}
              >
                {isWinner ? 'CHIẾN THẮNG' : 'THẤT BẠI'}
              </span>
              {hideResultModal && (
                <button
                  type="button"
                  onClick={() => setHideResultModal(false)}
                  className="px-3 py-1.5 rounded text-xs font-bold bg-gradient-to-b from-cyan-600 to-cyan-900 text-white border border-gold-300/80 shadow"
                >
                  Mở Kết Quả / Chơi Lại
                </button>
              )}
            </div>
          )}
        </div>

        {latestLog && (
          <div className="mt-2.5 pt-2 border-t border-gold-400/25 text-xs text-slate-100 flex items-center gap-2">
            <span className="font-mono font-bold px-2 py-0.5 rounded bg-stoneplate-900 text-gold-200 border border-gold-400/40">
              {formatCoord(latestLog.row, latestLog.col)}
            </span>
            <span>
              {latestLog.shooterId === room.you.id ? 'Bạn' : room.opponent?.displayName ?? 'Đối thủ'}{' '}
              {latestLog.result === 'SUNK' ? (
                <strong className="text-red-300 uppercase">
                  ĐÁNH CHÌM {latestLog.shipName}! (Được bắn tiếp)
                </strong>
              ) : latestLog.result === 'HIT' ? (
                <strong className="text-emerald-300">bắn TRÚNG tàu! (Được bắn tiếp)</strong>
              ) : (
                <span className="text-amber-200">bắn trượt — chuyển lượt sang đối phương.</span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* Dual Translucent Medieval Battle Grids */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 items-start justify-items-center">
        {/* Enemy Target Radar */}
        <div className="flex flex-col items-center gap-3 w-full max-w-[420px]">
          <div
            className={`medieval-banner w-full py-1.5 px-4 flex items-center justify-between rounded-[2px] ${
              isMyTurn ? 'ring-2 ring-emerald-400/75' : ''
            }`}
          >
            <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-gold-100 flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-rose-300" />
              Đối Phương ({room.opponent?.displayName ?? 'Đối thủ'})
            </h3>
            <span
              className={`text-[11px] font-bold ${
                isMyTurn ? 'text-emerald-300' : 'text-amber-200/80'
              }`}
            >
              {isMyTurn ? 'Tới lượt bạn bắn' : 'Đang khóa lượt'}
            </span>
          </div>

          <div className={`relative transition-opacity ${!isFinished && !isMyTurn ? 'opacity-80' : ''}`}>
            <BoardGrid
              mode="enemy"
              compact
              shots={room.opponentBoard?.shots}
              sunkShips={room.opponentBoard?.sunkShips}
              revealedShips={room.opponentBoard?.revealedShips}
              canFire={canFire}
              disabled={isFinished || !canFire}
              highlightCell={
                lastShotCell?.target === 'enemy'
                  ? { row: lastShotCell.row, col: lastShotCell.col }
                  : null
              }
              onCellClick={(r, c) => onFire(r, c)}
            />
          </div>

          <FleetStatus title="Hạm đội đối phương" sunkShipIds={enemySunkIds} />
        </div>

        {/* Own Fleet Board */}
        <div className="flex flex-col items-center gap-3 w-full max-w-[420px]">
          <div
            className={`medieval-banner w-full py-1.5 px-4 flex items-center justify-between rounded-[2px] ${
              !isFinished && !isCoinFlipping && !isMyTurn ? 'ring-2 ring-amber-400/75' : ''
            }`}
          >
            <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-gold-100 flex items-center gap-2">
              <Shield className="w-4 h-4 text-sky-300" />
              Hạm Đội Của Bạn ({room.you.displayName})
            </h3>
            <span className="text-[11px] text-gold-200">
              {!isFinished && !isCoinFlipping && !isMyTurn ? 'Đang bị nhắm bắn' : 'Phòng thủ'}
            </span>
          </div>

          <BoardGrid
            mode="own"
            compact
            placements={myPlacements}
            ownShips={room.myBoard.ships}
            shots={room.myBoard.shots}
            disabled
            highlightCell={
              lastShotCell?.target === 'own'
                ? { row: lastShotCell.row, col: lastShotCell.col }
                : null
            }
          />

          <FleetStatus title="Tình trạng hạm đội bạn" sunkShipIds={mySunkIds} />
        </div>
      </div>

      {/* 3D Medieval Coin Flip Overlay */}
      {isCoinFlipping && room.coinFlip && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="medieval-panel rounded-xl px-8 py-7 max-w-sm w-full text-center flex flex-col items-center gap-4">
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-gold-200">
              Tung Đồng Xu Chọn Lượt
            </h2>

            <div className="coin-stage my-2">
              <div className="coin-3d">
                <div
                  className={`coin-face ${
                    coinFlipWinnerIsMe ? 'coin-face-front' : 'coin-face-back'
                  }`}
                >
                  {coinFlipWinnerIsMe ? (
                    <Swords className="w-10 h-10 text-stoneplate-900 mb-1" />
                  ) : (
                    <Shield className="w-10 h-10 text-slate-100 mb-1" />
                  )}
                  <span
                    className={`font-display text-xs font-extrabold uppercase tracking-wider ${
                      coinFlipWinnerIsMe ? 'text-stoneplate-900' : 'text-gold-100'
                    }`}
                  >
                    {coinFlipWinnerIsMe ? 'BẠN' : 'ĐỐI THỦ'}
                  </span>
                </div>
                <div
                  className={`coin-face ${
                    coinFlipWinnerIsMe ? 'coin-face-back' : 'coin-face-front'
                  }`}
                >
                  {coinFlipWinnerIsMe ? (
                    <Shield className="w-10 h-10 text-slate-100 mb-1" />
                  ) : (
                    <Swords className="w-10 h-10 text-stoneplate-900 mb-1" />
                  )}
                  <span
                    className={`font-display text-xs font-extrabold uppercase tracking-wider ${
                      coinFlipWinnerIsMe ? 'text-gold-100' : 'text-stoneplate-900'
                    }`}
                  >
                    {coinFlipWinnerIsMe ? 'ĐỐI THỦ' : 'BẠN'}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-sm text-slate-100">
              Người khai hỏa đầu tiên:{' '}
              <strong className="font-display text-base text-gold-200">
                {coinFlipWinnerIsMe ? `${room.you.displayName} (BẠN)` : room.coinFlip.winnerName}
              </strong>
            </div>
            <p className="text-xs text-gold-100/75">
              Mỗi lượt có 30 giây. Bắn trúng được bắn tiếp!
            </p>
          </div>
        </div>
      )}

      {/* Medieval Victory / Defeat Result Modal */}
      {isFinished && !hideResultModal && (
        <div className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="medieval-panel rounded-lg max-w-md w-full p-6 text-center">
            <div className="w-16 h-16 mx-auto rounded-full p-[3px] mb-4 bg-gradient-to-b from-gold-200 via-gold-400 to-gold-600 shadow-lg">
              <div
                className={`w-full h-full rounded-full flex items-center justify-center ${
                  isWinner ? 'bg-emerald-900 text-gold-200' : 'bg-rose-950 text-rose-300'
                }`}
              >
                <Trophy className="w-8 h-8" />
              </div>
            </div>

            <h2
              className={`font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wider drop-shadow ${
                isWinner ? 'text-gold-200' : 'text-rose-300'
              }`}
            >
              {isWinner ? 'Chiến Thắng!' : 'Thất Bại'}
            </h2>
            <p className="text-sm text-slate-100 mt-2">
              {formatFinishReason(room.finishReason, isWinner)}
            </p>

            <div className="grid grid-cols-2 gap-3 my-5 bg-stoneplate-900/85 p-3.5 rounded border border-gold-400/45">
              <div>
                <div className="text-[11px] text-gold-200/80 uppercase">Bạn bắn trúng</div>
                <div className="text-xl font-bold font-mono text-sky-200">
                  {room.opponentBoard?.hitsLanded ?? 0}/{TOTAL_CELLS}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gold-200/80 uppercase">Đối thủ bắn trúng</div>
                <div className="text-xl font-bold font-mono text-rose-300">
                  {room.myBoard.hitsTaken}/{TOTAL_CELLS}
                </div>
              </div>
            </div>

            {room.opponent?.rematchAccepted && !room.you.rematchAccepted && (
              <div className="mb-3 px-3 py-2 rounded bg-cyan-950/70 border border-gold-300/50 text-xs text-cyan-100">
                <strong>{room.opponent.displayName}</strong> muốn tái chiến ván mới!
              </div>
            )}

            <div className="flex flex-col items-center gap-3">
              {room.opponent && (
                <button
                  type="button"
                  disabled={room.you.rematchAccepted}
                  onClick={onVoteRematch}
                  className="medieval-btn-hex h-12 w-full max-w-[280px]"
                >
                  <span className="medieval-btn-hex-inner font-display font-bold text-sm uppercase tracking-wider px-4">
                    <RotateCcw className="w-4 h-4" />
                    {room.you.rematchAccepted
                      ? 'Chờ đối thủ (1/2)...'
                      : 'Chơi Lại (Rematch)'}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2.5 w-full max-w-[280px]">
                <button
                  type="button"
                  onClick={() => setHideResultModal(true)}
                  className="medieval-btn-hex medieval-btn-hex-slate h-10"
                >
                  <span className="medieval-btn-hex-inner font-semibold text-xs px-2">
                    <Eye className="w-3.5 h-3.5" />
                    Xem Bàn Cờ
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="medieval-btn-hex medieval-btn-hex-crimson h-10"
                >
                  <span className="medieval-btn-hex-inner font-semibold text-xs px-2">
                    <LogOut className="w-3.5 h-3.5" />
                    Phòng Mới
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
