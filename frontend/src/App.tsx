import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { parseUrlRoomCode, useGameStore } from './store/useGameStore';
import { RoomHeader } from './components/RoomHeader';
import { HomeScreen } from './screens/HomeScreen';
import { PlacingScreen } from './screens/PlacingScreen';
import { BattleScreen } from './screens/BattleScreen';

export const App: React.FC = () => {
  const {
    wsConnected,
    displayName,
    room,
    draftPlacements,
    clockOffsetMs,
    combatLogs,
    lastShotCell,
    errorBanner,
    busyAction,
    initConnection,
    clearError,
    createRoom,
    joinRoom,
    setDraftPlacements,
    randomizeShips,
    setReady,
    fireAt,
    voteRematch,
    leaveRoom,
  } = useGameStore();

  useEffect(() => {
    initConnection();
  }, [initConnection]);

  const invitedRoomCode = parseUrlRoomCode();

  return (
    <div className="min-h-screen flex flex-col">
      <RoomHeader
        wsConnected={wsConnected}
        room={room}
        clockOffsetMs={clockOffsetMs}
        onLeaveRoom={leaveRoom}
      />

      {errorBanner && (
        <div className="max-w-3xl mx-auto w-full px-4 mt-3">
          <div className="bg-rose-950/85 border-2 border-gold-400/70 text-rose-100 px-4 py-2.5 rounded shadow-lg text-sm flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={clearError}
              className="p-1 rounded hover:bg-rose-800/60 text-gold-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {!room ? (
          <HomeScreen
            initialName={displayName}
            invitedRoomCode={invitedRoomCode}
            wsConnected={wsConnected}
            busy={busyAction}
            onCreateRoom={createRoom}
            onJoinRoom={(code, name) => joinRoom(code, name)}
          />
        ) : room.state === 'WAITING' || room.state === 'PLACING' ? (
          <PlacingScreen
            room={room}
            placements={draftPlacements}
            onChangePlacements={setDraftPlacements}
            onRandomize={randomizeShips}
            onSetReady={setReady}
          />
        ) : (
          <BattleScreen
            room={room}
            clockOffsetMs={clockOffsetMs}
            combatLogs={combatLogs}
            lastShotCell={lastShotCell}
            onFire={fireAt}
            onVoteRematch={voteRematch}
            onLeaveRoom={leaveRoom}
          />
        )}
      </main>
    </div>
  );
};

export default App;
