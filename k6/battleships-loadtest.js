import { WebSocket } from 'k6/websockets';
import { setTimeout, clearTimeout } from 'k6/timers';
import { Counter, Trend, Rate } from 'k6/metrics';

/**
 * Battleships 1v1 — k6 WebSocket Load Test
 *
 * 1 VU = 1 Room = 2 real concurrent WebSocket players (Player A & Player B)
 * Default target: ROOMS=5000 => 5,000 concurrent rooms = 10,000 players!
 *
 * Quick smoke test (10 rooms = 20 players):
 *   k6 run -e ROOMS=10 -e RAMP_UP=5s -e HOLD=15s -e RAMP_DOWN=5s k6/battleships-loadtest.js
 *
 * Full target test (5,000 rooms = 10,000 players):
 *   k6 run k6/battleships-loadtest.js
 *   (or override WS_URL, ROOMS, RAMP_UP, HOLD, RAMP_DOWN, SHOT_THINK_MS)
 */

const WS_URL = __ENV.WS_URL || 'ws://localhost:8080/ws';
const TARGET_ROOMS = parseInt(__ENV.ROOMS || '5000', 10);
const RAMP_UP = __ENV.RAMP_UP || '90s';
const HOLD = __ENV.HOLD || '60s';
const RAMP_DOWN = __ENV.RAMP_DOWN || '30s';
const SHOT_THINK_MS = parseInt(__ENV.SHOT_THINK_MS || '900', 10);
const MAX_MATCH_MS = parseInt(__ENV.MAX_MATCH_MS || '90000', 10);
const PLAY_FULL_MATCH = (__ENV.PLAY_FULL_MATCH || 'true') === 'true';

// Custom metrics
const roomsCreated = new Counter('bs_rooms_created');
const roomsMatched = new Counter('bs_rooms_matched');
const matchesStarted = new Counter('bs_matches_started');
const matchesFinished = new Counter('bs_matches_finished');
const shotsFired = new Counter('bs_shots_fired');
const shotsErrors = new Counter('bs_shots_errors');
const wsErrors = new Counter('bs_ws_errors');
const connectFailRate = new Rate('bs_connect_fail_rate');

const roomCreateMs = new Trend('bs_room_create_ms', true);
const roomJoinMs = new Trend('bs_room_join_ms', true);
const shotLatencyMs = new Trend('bs_shot_latency_ms', true);

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  scenarios: {
    concurrent_rooms: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: RAMP_UP, target: TARGET_ROOMS },
        { duration: HOLD, target: TARGET_ROOMS },
        { duration: RAMP_DOWN, target: 0 },
      ],
      gracefulRampDown: '10s',
      gracefulStop: '15s',
    },
  },
  thresholds: {
    bs_connect_fail_rate: ['rate<0.02'],
    bs_shot_latency_ms: ['p(95)<250', 'p(99)<600'],
  },
};

function buildAllCoords() {
  const coords = [];
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 10; c++) {
      coords.push({ row: r, col: c });
    }
  }
  // Fisher-Yates shuffle so each bot fires uniquely
  for (let i = coords.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = coords[i];
    coords[i] = coords[j];
    coords[j] = tmp;
  }
  return coords;
}

function sendJSON(ws, type, reqId, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, reqId, payload: payload || {} }));
  }
}

export default function () {
  const roomTag = `vu${__VU}_it${__ITER}`;
  const wsA = new WebSocket(WS_URL);
  let wsB = null;

  let playerAId = null;
  let playerBId = null;
  let roomCode = null;
  let matchStarted = false;
  let finished = false;

  let createSentAt = 0;
  let joinSentAt = 0;
  const pendingShotTimestamps = {};
  const coordsA = buildAllCoords();
  const coordsB = buildAllCoords();
  let idxA = 0;
  let idxB = 0;

  let activeTimers = [];
  function trackTimeout(fn, delayMs) {
    const id = setTimeout(() => {
      activeTimers = activeTimers.filter((t) => t !== id);
      if (!finished) fn();
    }, delayMs);
    activeTimers.push(id);
    return id;
  }

  function cleanup() {
    if (finished) return;
    finished = true;
    for (const id of activeTimers) {
      clearTimeout(id);
    }
    activeTimers = [];
    try {
      if (wsA && wsA.readyState === WebSocket.OPEN) wsA.close();
    } catch (_) {}
    try {
      if (wsB && wsB.readyState === WebSocket.OPEN) wsB.close();
    } catch (_) {}
  }

  // Hard timeout per match so VUs recycle cleanly
  trackTimeout(() => cleanup(), MAX_MATCH_MS);

  function scheduleShot(shooterLabel, ws, coords, isA) {
    if (finished || !PLAY_FULL_MATCH) return;
    const delay = SHOT_THINK_MS + Math.floor(Math.random() * 250);
    trackTimeout(() => {
      if (finished || ws.readyState !== WebSocket.OPEN) return;
      const nextIdx = isA ? idxA++ : idxB++;
      if (nextIdx >= coords.length) return;
      const cell = coords[nextIdx];
      const reqId = `fire_${shooterLabel}_${nextIdx}`;
      pendingShotTimestamps[reqId] = Date.now();
      shotsFired.add(1);
      sendJSON(ws, 'FIRE', reqId, { row: cell.row, col: cell.col });
    }, delay);
  }

  function handleStateUpdate(state) {
    if (!state || finished) return;

    if (state.state === 'PLAYING' && !matchStarted) {
      matchStarted = true;
      matchesStarted.add(1);

      const now = Date.now();
      const serverNow = state.serverTimeMs || now;
      const flipEndsMs = state.coinFlip ? state.coinFlip.endsAtMs : serverNow;
      const waitMs = Math.max(50, flipEndsMs - serverNow + 120);

      trackTimeout(() => {
        if (state.currentTurnId === playerAId) {
          scheduleShot('A', wsA, coordsA, true);
        } else if (state.currentTurnId === playerBId && wsB) {
          scheduleShot('B', wsB, coordsB, false);
        }
      }, waitMs);
    }
  }

  function connectPlayerB(code) {
    wsB = new WebSocket(WS_URL);

    wsB.addEventListener('open', () => {
      connectFailRate.add(false);
      joinSentAt = Date.now();
      sendJSON(wsB, 'JOIN_ROOM', `join_${roomTag}`, {
        roomCode: code,
        displayName: `BotB_${__VU}`,
      });
    });

    wsB.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        wsErrors.add(1);
        return;
      }

      if (msg.type === 'ROOM_JOINED') {
        playerBId = msg.payload.playerId;
        if (joinSentAt > 0) roomJoinMs.add(Date.now() - joinSentAt);
        roomsMatched.add(1);

        // Both players randomize and get ready
        sendJSON(wsB, 'RANDOMIZE_SHIPS', `randB_${roomTag}`);
        trackTimeout(() => sendJSON(wsB, 'SET_READY', `rdyB_${roomTag}`, { ready: true }), 150);
        sendJSON(wsA, 'RANDOMIZE_SHIPS', `randA_${roomTag}`);
        trackTimeout(() => sendJSON(wsA, 'SET_READY', `rdyA_${roomTag}`, { ready: true }), 150);
      } else if (msg.type === 'ROOM_STATE_UPDATED') {
        handleStateUpdate(msg.payload && msg.payload.state);
      } else if (msg.type === 'SHOT_RESOLVED') {
        if (msg.reqId && pendingShotTimestamps[msg.reqId]) {
          shotLatencyMs.add(Date.now() - pendingShotTimestamps[msg.reqId]);
          delete pendingShotTimestamps[msg.reqId];
        }
        const p = msg.payload;
        if (p && p.currentTurnId === playerBId) {
          scheduleShot('B', wsB, coordsB, false);
        }
      } else if (msg.type === 'TURN_CHANGED') {
        const p = msg.payload;
        if (p && p.currentTurnId === playerBId) {
          scheduleShot('B', wsB, coordsB, false);
        }
      } else if (msg.type === 'GAME_OVER') {
        matchesFinished.add(1);
        cleanup();
      } else if (msg.type === 'ERROR') {
        if (msg.reqId && msg.reqId.startsWith('fire_')) {
          shotsErrors.add(1);
          delete pendingShotTimestamps[msg.reqId];
        }
      }
    });

    wsB.addEventListener('error', () => {
      connectFailRate.add(true);
      wsErrors.add(1);
      cleanup();
    });

    wsB.addEventListener('close', () => {
      if (!finished) cleanup();
    });
  }

  wsA.addEventListener('open', () => {
    connectFailRate.add(false);
    createSentAt = Date.now();
    sendJSON(wsA, 'CREATE_ROOM', `create_${roomTag}`, {
      displayName: `BotA_${__VU}`,
    });
  });

  wsA.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (_) {
      wsErrors.add(1);
      return;
    }

    if (msg.type === 'ROOM_JOINED') {
      playerAId = msg.payload.playerId;
      roomCode = msg.payload.roomCode;
      if (createSentAt > 0) roomCreateMs.add(Date.now() - createSentAt);
      roomsCreated.add(1);
      connectPlayerB(roomCode);
    } else if (msg.type === 'ROOM_STATE_UPDATED') {
      handleStateUpdate(msg.payload && msg.payload.state);
    } else if (msg.type === 'SHOT_RESOLVED') {
      if (msg.reqId && pendingShotTimestamps[msg.reqId]) {
        shotLatencyMs.add(Date.now() - pendingShotTimestamps[msg.reqId]);
        delete pendingShotTimestamps[msg.reqId];
      }
      const p = msg.payload;
      if (p && p.currentTurnId === playerAId) {
        scheduleShot('A', wsA, coordsA, true);
      }
    } else if (msg.type === 'TURN_CHANGED') {
      const p = msg.payload;
      if (p && p.currentTurnId === playerAId) {
        scheduleShot('A', wsA, coordsA, true);
      }
    } else if (msg.type === 'GAME_OVER') {
      matchesFinished.add(1);
      cleanup();
    } else if (msg.type === 'ERROR') {
      if (msg.reqId && msg.reqId.startsWith('fire_')) {
        shotsErrors.add(1);
        delete pendingShotTimestamps[msg.reqId];
      }
    }
  });

  wsA.addEventListener('error', (e) => {
    console.error('wsA error:', e && e.error ? e.error : JSON.stringify(e));
    connectFailRate.add(true);
    wsErrors.add(1);
    cleanup();
  });

  wsA.addEventListener('close', () => {
    if (!finished) cleanup();
  });
}

export function handleSummary(data) {
  const m = data.metrics;
  const val = (name, key) =>
    m[name] && m[name].values && m[name].values[key] !== undefined
      ? m[name].values[key]
      : 0;

  const lines = [
    '',
    '============================================================',
    `  BATTLESHIPS 1v1 — k6 LOAD TEST SUMMARY`,
    `  Target: ${TARGET_ROOMS} rooms (${TARGET_ROOMS * 2} concurrent players)`,
    `  URL:    ${WS_URL}`,
    '------------------------------------------------------------',
    `  Rooms Created:      ${val('bs_rooms_created', 'count')}`,
    `  Rooms Matched:      ${val('bs_rooms_matched', 'count')}`,
    `  Matches Started:    ${val('bs_matches_started', 'count')}`,
    `  Matches Finished:   ${val('bs_matches_finished', 'count')}`,
    `  Shots Fired:        ${val('bs_shots_fired', 'count')}`,
    `  Shot Errors:        ${val('bs_shots_errors', 'count')}`,
    `  WS Errors:          ${val('bs_ws_errors', 'count')}`,
    `  Connect Fail Rate:  ${(val('bs_connect_fail_rate', 'rate') * 100).toFixed(2)}%`,
    '------------------------------------------------------------',
    `  Room Create Latency: avg=${val('bs_room_create_ms', 'avg').toFixed(1)}ms  p95=${val('bs_room_create_ms', 'p(95)').toFixed(1)}ms`,
    `  Room Join Latency:   avg=${val('bs_room_join_ms', 'avg').toFixed(1)}ms  p95=${val('bs_room_join_ms', 'p(95)').toFixed(1)}ms`,
    `  Shot Latency:        avg=${val('bs_shot_latency_ms', 'avg').toFixed(1)}ms  p50=${val('bs_shot_latency_ms', 'med').toFixed(1)}ms  p95=${val('bs_shot_latency_ms', 'p(95)').toFixed(1)}ms  p99=${val('bs_shot_latency_ms', 'p(99)').toFixed(1)}ms`,
    '============================================================',
    '',
  ];

  return {
    stdout: lines.join('\n'),
  };
}
