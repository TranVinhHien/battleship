package room

import (
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"

	"battleships/backend/internal/game"
)

type mockConn struct {
	id     string
	mu     sync.Mutex
	msgs   []ServerEnvelope
	closed bool
}

func newMockConn(id string) *mockConn {
	return &mockConn{id: id}
}

func (m *mockConn) ConnID() string { return m.id }

func (m *mockConn) Send(msg ServerEnvelope) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.msgs = append(m.msgs, msg)
}

func (m *mockConn) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.closed = true
}

func (m *mockConn) LastOfType(msgType string) (ServerEnvelope, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := len(m.msgs) - 1; i >= 0; i-- {
		if m.msgs[i].Type == msgType {
			return m.msgs[i], true
		}
	}
	return ServerEnvelope{}, false
}

func waitForMsg(t *testing.T, c *mockConn, msgType string, timeout time.Duration) ServerEnvelope {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if msg, ok := c.LastOfType(msgType); ok {
			return msg
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for message type %s on conn %s", msgType, c.id)
	return ServerEnvelope{}
}

func sampleFleet() []game.ShipPlacement {
	return []game.ShipPlacement{
		{ID: "carrier", Row: 0, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "battleship", Row: 1, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "cruiser", Row: 2, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "submarine", Row: 3, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "destroyer", Row: 4, Col: 0, Orientation: game.OrientationHorizontal},
	}
}

func TestTurnBasedCoinFlipHitContinuesMissSwitchesAndRematch(t *testing.T) {
	mgr := NewManager(Config{
		TurnDuration:    2 * time.Second,
		CoinFlipDelay:   60 * time.Millisecond,
		DisconnectGrace: 300 * time.Millisecond,
		IdleRoomTTL:     5 * time.Second,
	})
	defer mgr.Shutdown()

	rm := mgr.CreateRoom()
	c1 := newMockConn("c1")
	c2 := newMockConn("c2")
	c3 := newMockConn("c3")

	res1 := rm.JoinOrReconnect("Alice", "", c1, "req-1")
	res2 := rm.JoinOrReconnect("Bob", "", c2, "req-2")
	res3 := rm.JoinOrReconnect("Charlie", "", c3, "req-3")
	if res3.ErrCode != "ROOM_FULL" {
		t.Fatalf("expected ROOM_FULL, got %+v", res3)
	}

	rm.PlaceShips(res1.PlayerID, sampleFleet(), "p1-ships")
	waitForMsg(t, c1, "SHIPS_UPDATED", time.Second)
	rm.PlaceShips(res2.PlayerID, sampleFleet(), "p2-ships")
	waitForMsg(t, c2, "SHIPS_UPDATED", time.Second)

	rm.SetReady(res1.PlayerID, true, nil, "p1-ready")
	rm.SetReady(res2.PlayerID, true, nil, "p2-ready")
	time.Sleep(15 * time.Millisecond)

	stateMsg := waitForMsg(t, c1, "ROOM_STATE_UPDATED", time.Second)
	rawJSON, _ := json.Marshal(stateMsg)
	if strings.Contains(string(rawJSON), `"revealedShips"`) {
		t.Fatalf("security leak: revealedShips exposed during PLAYING: %s", string(rawJSON))
	}
	view := stateMsg.Payload.(RoomStateUpdatedPayload).State
	if view.CoinFlip == nil || view.CurrentTurnID == "" {
		t.Fatalf("expected CoinFlip and CurrentTurnID set when match starts, got %+v", view)
	}

	firstID := view.CurrentTurnID
	secondID := res2.PlayerID
	firstConn, secondConn := c1, c2
	if firstID == res2.PlayerID {
		secondID = res1.PlayerID
		firstConn, secondConn = c2, c1
	}

	// 1. Firing during coin flip must be rejected
	rm.Fire(firstID, 0, 0, "too-early")
	earlyErr := waitForMsg(t, firstConn, "ERROR", time.Second).Payload.(ErrorPayload)
	if earlyErr.Code != "COIN_FLIP_ACTIVE" {
		t.Fatalf("expected COIN_FLIP_ACTIVE during coin flip, got %+v", earlyErr)
	}

	// Wait for coin flip to finish
	time.Sleep(70 * time.Millisecond)

	// 2. Non-turn player CANNOT fire (NOT_YOUR_TURN)
	rm.Fire(secondID, 0, 0, "wrong-turn")
	turnErr := waitForMsg(t, secondConn, "ERROR", time.Second).Payload.(ErrorPayload)
	if turnErr.Code != "NOT_YOUR_TURN" {
		t.Fatalf("expected NOT_YOUR_TURN, got %+v", turnErr)
	}

	// 3. First player HIT keeps the turn!
	rm.Fire(firstID, 0, 0, "hit-1")
	hitMsg := waitForMsg(t, firstConn, "SHOT_RESOLVED", time.Second).Payload.(ShotResolvedPayload)
	if hitMsg.Result != game.ShotHit || hitMsg.CurrentTurnID != firstID || hitMsg.TurnChanged {
		t.Fatalf("expected HIT to keep turn with first player, got %+v", hitMsg)
	}

	// 4. First player MISS switches turn to second player!
	rm.Fire(firstID, 9, 9, "miss-1")
	time.Sleep(15 * time.Millisecond)
	missMsg := waitForMsg(t, firstConn, "SHOT_RESOLVED", time.Second).Payload.(ShotResolvedPayload)
	if missMsg.Result != game.ShotMiss || missMsg.CurrentTurnID != secondID || !missMsg.TurnChanged {
		t.Fatalf("expected MISS to pass turn to second player, got %+v", missMsg)
	}

	// 5. Reconnect preserves current turn and board state
	rm.HandleDisconnect(secondID, secondConn.ConnID())
	waitForMsg(t, firstConn, "OPPONENT_STATUS", time.Second)
	secondToken := res2.PlayerToken
	if secondID == res1.PlayerID {
		secondToken = res1.PlayerToken
	}
	reconn := newMockConn("reconn")
	rm.JoinOrReconnect("", secondToken, reconn, "reconn")
	reJoined := waitForMsg(t, reconn, "ROOM_JOINED", time.Second).Payload.(RoomJoinedPayload)
	if reJoined.State.CurrentTurnID != secondID || reJoined.State.State != StatePlaying {
		t.Fatalf("expected reconnect to preserve PLAYING and turn=%s, got %+v", secondID, reJoined.State)
	}

	// 6. Second player misses -> turn returns to first player, who sinks remaining 16 cells continuously!
	rm.Fire(secondID, 9, 8, "miss-back")
	time.Sleep(15 * time.Millisecond)

	for _, pl := range sampleFleet() {
		spec, _ := game.GetShipSpec(pl.ID)
		cells, _ := game.ComputeShipCells(pl.Row, pl.Col, spec.Size, pl.Orientation)
		for _, cell := range cells {
			if cell.Row == 0 && cell.Col == 0 {
				continue
			}
			rm.Fire(firstID, cell.Row, cell.Col, "")
		}
	}

	goMsg := waitForMsg(t, firstConn, "GAME_OVER", time.Second).Payload.(GameOverPayload)
	if goMsg.WinnerID != firstID || goMsg.Reason != ReasonAllSunk {
		t.Fatalf("expected first player victory, got %+v", goMsg)
	}

	// 7. Rematch resets back to PLACING
	rm.VoteRematch(firstID, "")
	rm.VoteRematch(secondID, "")
	time.Sleep(20 * time.Millisecond)
	remState, _ := reconn.LastOfType("ROOM_STATE_UPDATED")
	if remState.Payload.(RoomStateUpdatedPayload).State.State != StatePlacing {
		t.Fatalf("expected PLACING after rematch, got %+v", remState.Payload)
	}
}

func TestTurnTimeoutSwitchesTurn(t *testing.T) {
	mgr := NewManager(Config{
		TurnDuration:    100 * time.Millisecond,
		CoinFlipDelay:   0,
		DisconnectGrace: time.Second,
		IdleRoomTTL:     time.Second,
	})
	defer mgr.Shutdown()

	rm := mgr.CreateRoom()
	c1 := newMockConn("c1")
	c2 := newMockConn("c2")
	r1 := rm.JoinOrReconnect("Alice", "", c1, "")
	r2 := rm.JoinOrReconnect("Bob", "", c2, "")
	rm.SetReady(r1.PlayerID, true, sampleFleet(), "")
	rm.SetReady(r2.PlayerID, true, sampleFleet(), "")

	startMsg := waitForMsg(t, c1, "ROOM_STATE_UPDATED", time.Second).Payload.(RoomStateUpdatedPayload).State
	initialTurn := startMsg.CurrentTurnID

	timeoutMsg := waitForMsg(t, c1, "TURN_CHANGED", time.Second).Payload.(TurnChangedPayload)
	if timeoutMsg.Reason != "TIMEOUT" || timeoutMsg.CurrentTurnID == initialTurn {
		t.Fatalf("expected TURN_CHANGED(TIMEOUT) to switch away from %s, got %+v", initialTurn, timeoutMsg)
	}
}

func TestDisconnectTimeoutForfeitsMatch(t *testing.T) {
	mgr := NewManager(Config{
		TurnDuration:    5 * time.Second,
		CoinFlipDelay:   0,
		DisconnectGrace: 80 * time.Millisecond,
		IdleRoomTTL:     time.Second,
	})
	defer mgr.Shutdown()

	rm := mgr.CreateRoom()
	c1 := newMockConn("c1")
	c2 := newMockConn("c2")

	r1 := rm.JoinOrReconnect("Alice", "", c1, "")
	r2 := rm.JoinOrReconnect("Bob", "", c2, "")
	rm.SetReady(r1.PlayerID, true, sampleFleet(), "")
	rm.SetReady(r2.PlayerID, true, sampleFleet(), "")
	time.Sleep(15 * time.Millisecond)

	rm.HandleDisconnect(r2.PlayerID, "c2")

	goMsg := waitForMsg(t, c1, "GAME_OVER", time.Second).Payload.(GameOverPayload)
	if goMsg.WinnerID != r1.PlayerID || goMsg.Reason != ReasonDisconnectTimeout {
		t.Fatalf("expected Alice to win by DISCONNECT_TIMEOUT, got %+v", goMsg)
	}
}
