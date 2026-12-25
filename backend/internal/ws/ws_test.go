package ws

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"battleships/backend/internal/game"
	"battleships/backend/internal/room"
	"github.com/gorilla/websocket"
)

type rawServerEnv struct {
	Type    string          `json:"type"`
	ReqID   string          `json:"reqId"`
	Payload json.RawMessage `json:"payload"`
}

func readUntilType(t *testing.T, conn *websocket.Conn, targetType string) rawServerEnv {
	t.Helper()
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		_, data, err := conn.ReadMessage()
		if err != nil {
			t.Fatalf("failed reading waiting for %s: %v", targetType, err)
		}
		var env rawServerEnv
		if err := json.Unmarshal(data, &env); err != nil {
			t.Fatalf("invalid server json: %v", err)
		}
		if env.Type == targetType {
			return env
		}
	}
}

func sendClientMsg(t *testing.T, conn *websocket.Conn, msgType, reqID string, payload any) {
	t.Helper()
	var raw json.RawMessage
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal payload: %v", err)
		}
		raw = b
	}
	if err := conn.WriteJSON(ClientEnvelope{
		Type:    msgType,
		ReqID:   reqID,
		Payload: raw,
	}); err != nil {
		t.Fatalf("write ws message %s: %v", msgType, err)
	}
}

func testFleet() []game.ShipPlacement {
	return []game.ShipPlacement{
		{ID: "carrier", Row: 0, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "battleship", Row: 1, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "cruiser", Row: 2, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "submarine", Row: 3, Col: 0, Orientation: game.OrientationHorizontal},
		{ID: "destroyer", Row: 4, Col: 0, Orientation: game.OrientationHorizontal},
	}
}

func TestTwoPlayersEndToEndWebSocketTurnBasedMatch(t *testing.T) {
	mgr := room.NewManager(room.Config{
		TurnDuration:    5 * time.Second,
		CoinFlipDelay:   30 * time.Millisecond,
		DisconnectGrace: 2 * time.Second,
		IdleRoomTTL:     5 * time.Second,
	})
	defer mgr.Shutdown()

	mux := http.NewServeMux()
	NewHandler(mgr, "*").RegisterRoutes(mux)
	srv := httptest.NewServer(mux)
	defer srv.Close()

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"

	dial := func() *websocket.Conn {
		c, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
		if err != nil {
			t.Fatalf("dial ws failed: %v", err)
		}
		return c
	}

	c1 := dial()
	defer c1.Close()
	c2 := dial()
	defer c2.Close()

	// 1. Create & Join room
	sendClientMsg(t, c1, "CREATE_ROOM", "r1", CreateRoomPayload{DisplayName: "Commander1"})
	var joined1 room.RoomJoinedPayload
	_ = json.Unmarshal(readUntilType(t, c1, "ROOM_JOINED").Payload, &joined1)

	sendClientMsg(t, c2, "JOIN_ROOM", "r2", JoinRoomPayload{
		RoomCode:    joined1.RoomCode,
		DisplayName: "Commander2",
	})
	var joined2 room.RoomJoinedPayload
	_ = json.Unmarshal(readUntilType(t, c2, "ROOM_JOINED").Payload, &joined2)

	// 2. Both Ready -> PLAYING + Coin Flip decides first turn
	sendClientMsg(t, c1, "SET_READY", "r1-rdy", SetReadyPayload{Ready: true, Ships: testFleet()})
	sendClientMsg(t, c2, "SET_READY", "r2-rdy", SetReadyPayload{Ready: true, Ships: testFleet()})

	var playingView room.RoomStateUpdatedPayload
	for {
		env := readUntilType(t, c1, "ROOM_STATE_UPDATED")
		_ = json.Unmarshal(env.Payload, &playingView)
		if playingView.State.State == room.StatePlaying {
			if strings.Contains(string(env.Payload), `"revealedShips"`) {
				t.Fatalf("hidden ship coordinates leaked in PLAYING JSON: %s", string(env.Payload))
			}
			break
		}
	}

	firstConn, secondConn := c1, c2
	firstID := joined1.PlayerID
	if playingView.State.CurrentTurnID == joined2.PlayerID {
		firstConn, secondConn = c2, c1
		firstID = joined2.PlayerID
	}

	// Wait for coin flip to complete
	time.Sleep(45 * time.Millisecond)

	// Verify second player gets NOT_YOUR_TURN
	sendClientMsg(t, secondConn, "FIRE", "wrong", FirePayload{Row: 0, Col: 0})
	var errPayload room.ErrorPayload
	_ = json.Unmarshal(readUntilType(t, secondConn, "ERROR").Payload, &errPayload)
	if errPayload.Code != "NOT_YOUR_TURN" {
		t.Fatalf("expected NOT_YOUR_TURN, got %+v", errPayload)
	}

	// First player sinks all 17 cells consecutively (HIT/SUNK keeps turn!)
	for _, ship := range testFleet() {
		spec, _ := game.GetShipSpec(ship.ID)
		cells, _ := game.ComputeShipCells(ship.Row, ship.Col, spec.Size, ship.Orientation)
		for _, cell := range cells {
			sendClientMsg(t, firstConn, "FIRE", "", FirePayload{Row: cell.Row, Col: cell.Col})
			readUntilType(t, firstConn, "SHOT_RESOLVED")
		}
	}

	var goPayload room.GameOverPayload
	_ = json.Unmarshal(readUntilType(t, firstConn, "GAME_OVER").Payload, &goPayload)
	if goPayload.WinnerID != firstID || len(goPayload.EnemyShips) != 5 {
		t.Fatalf("expected winner %s with 5 revealed ships, got %+v", firstID, goPayload)
	}

	// Rematch returns to PLACING
	sendClientMsg(t, c1, "REMATCH_VOTE", "", nil)
	sendClientMsg(t, c2, "REMATCH_VOTE", "", nil)
	for {
		env := readUntilType(t, c1, "ROOM_STATE_UPDATED")
		var st room.RoomStateUpdatedPayload
		_ = json.Unmarshal(env.Payload, &st)
		if st.State.State == room.StatePlacing {
			break
		}
	}
}
