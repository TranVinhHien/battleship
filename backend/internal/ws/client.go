package ws

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"sync"
	"time"

	"battleships/backend/internal/room"
	"github.com/gorilla/websocket"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = 25 * time.Second
	maxMessageSize = 16 * 1024
)

type Client struct {
	id       string
	conn     *websocket.Conn
	mgr      *room.Manager
	sendCh   chan room.ServerEnvelope
	closeOne sync.Once
	closedCh chan struct{}

	mu          sync.Mutex
	currentRoom *room.Room
	playerID    string
}

func newConnID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return "ws_" + hex.EncodeToString(b)
}

func NewClient(conn *websocket.Conn, mgr *room.Manager) *Client {
	return &Client{
		id:       newConnID(),
		conn:     conn,
		mgr:      mgr,
		sendCh:   make(chan room.ServerEnvelope, 128),
		closedCh: make(chan struct{}),
	}
}

func (c *Client) ConnID() string {
	return c.id
}

func (c *Client) Send(msg room.ServerEnvelope) {
	select {
	case <-c.closedCh:
		return
	default:
	}

	select {
	case c.sendCh <- msg:
	case <-c.closedCh:
	default:
		// Slow/unresponsive consumer: close socket so client reconnects cleanly
		c.Close()
	}
}

func (c *Client) Close() {
	c.closeOne.Do(func() {
		close(c.closedCh)
		_ = c.conn.Close()
	})
}

func (c *Client) Start() {
	go c.writePump()
	go c.readPump()
}

func (c *Client) sendError(reqID, code, message string) {
	c.Send(room.ServerEnvelope{
		Type:  "ERROR",
		ReqID: reqID,
		Payload: room.ErrorPayload{
			Code:    code,
			Message: message,
		},
	})
}

func (c *Client) getBinding() (*room.Room, string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.currentRoom, c.playerID
}

func (c *Client) setBinding(rm *room.Room, playerID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.currentRoom = rm
	c.playerID = playerID
}

func (c *Client) detachIfBound(leaveExplicitly bool) {
	c.mu.Lock()
	oldRoom := c.currentRoom
	oldPlayer := c.playerID
	c.currentRoom = nil
	c.playerID = ""
	c.mu.Unlock()

	if oldRoom != nil && oldPlayer != "" {
		if leaveExplicitly {
			oldRoom.LeaveRoom(oldPlayer, "")
		} else {
			oldRoom.HandleDisconnect(oldPlayer, c.id)
		}
	}
}

func (c *Client) readPump() {
	defer func() {
		c.detachIfBound(false)
		c.Close()
	}()

	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
		return nil
	})

	for {
		_, raw, err := c.conn.ReadMessage()
		if err != nil {
			return
		}

		var env ClientEnvelope
		if err := json.Unmarshal(raw, &env); err != nil || env.Type == "" {
			c.sendError("", "BAD_MESSAGE", "Invalid JSON message envelope")
			continue
		}

		c.handleMessage(env)
	}
}

func (c *Client) handleMessage(env ClientEnvelope) {
	switch env.Type {
	case "PING":
		c.Send(room.ServerEnvelope{
			Type:    "PONG",
			ReqID:   env.ReqID,
			Payload: map[string]int64{"serverTimeMs": time.Now().UnixMilli()},
		})

	case "CREATE_ROOM":
		var p CreateRoomPayload
		if len(env.Payload) > 0 {
			if err := json.Unmarshal(env.Payload, &p); err != nil {
				c.sendError(env.ReqID, "BAD_PAYLOAD", "Invalid CREATE_ROOM payload")
				return
			}
		}
		c.detachIfBound(true)
		rm := c.mgr.CreateRoom()
		res := rm.JoinOrReconnect(p.DisplayName, "", c, env.ReqID)
		if res.ErrCode != "" {
			c.sendError(env.ReqID, res.ErrCode, res.ErrMsg)
			return
		}
		c.setBinding(rm, res.PlayerID)

	case "JOIN_ROOM":
		var p JoinRoomPayload
		if err := json.Unmarshal(env.Payload, &p); err != nil {
			c.sendError(env.ReqID, "BAD_PAYLOAD", "Invalid JOIN_ROOM payload")
			return
		}
		code := room.NormalizeCode(p.RoomCode)
		if code == "" {
			c.sendError(env.ReqID, "ROOM_NOT_FOUND", "Room code is required")
			return
		}
		rm, ok := c.mgr.GetRoom(code)
		if !ok {
			c.sendError(env.ReqID, "ROOM_NOT_FOUND", "Room not found or has expired")
			return
		}

		curRoom, _ := c.getBinding()
		if curRoom != nil && curRoom.Code() != rm.Code() {
			c.detachIfBound(true)
		}

		res := rm.JoinOrReconnect(p.DisplayName, p.PlayerToken, c, env.ReqID)
		if res.ErrCode != "" {
			c.sendError(env.ReqID, res.ErrCode, res.ErrMsg)
			return
		}
		c.setBinding(rm, res.PlayerID)

	case "PLACE_SHIPS":
		rm, pid := c.getBinding()
		if rm == nil || pid == "" {
			c.sendError(env.ReqID, "NOT_IN_ROOM", "Join a room first")
			return
		}
		var p PlaceShipsPayload
		if err := json.Unmarshal(env.Payload, &p); err != nil {
			c.sendError(env.ReqID, "BAD_PAYLOAD", "Invalid PLACE_SHIPS payload")
			return
		}
		rm.PlaceShips(pid, p.Ships, env.ReqID)

	case "RANDOMIZE_SHIPS":
		rm, pid := c.getBinding()
		if rm == nil || pid == "" {
			c.sendError(env.ReqID, "NOT_IN_ROOM", "Join a room first")
			return
		}
		rm.RandomizeShips(pid, env.ReqID)

	case "SET_READY":
		rm, pid := c.getBinding()
		if rm == nil || pid == "" {
			c.sendError(env.ReqID, "NOT_IN_ROOM", "Join a room first")
			return
		}
		var p SetReadyPayload
		if err := json.Unmarshal(env.Payload, &p); err != nil {
			c.sendError(env.ReqID, "BAD_PAYLOAD", "Invalid SET_READY payload")
			return
		}
		rm.SetReady(pid, p.Ready, p.Ships, env.ReqID)

	case "FIRE":
		rm, pid := c.getBinding()
		if rm == nil || pid == "" {
			c.sendError(env.ReqID, "NOT_IN_ROOM", "Join a room first")
			return
		}
		var p FirePayload
		if err := json.Unmarshal(env.Payload, &p); err != nil {
			c.sendError(env.ReqID, "BAD_PAYLOAD", "Invalid FIRE payload")
			return
		}
		rm.Fire(pid, p.Row, p.Col, env.ReqID)

	case "REMATCH_VOTE":
		rm, pid := c.getBinding()
		if rm == nil || pid == "" {
			c.sendError(env.ReqID, "NOT_IN_ROOM", "Join a room first")
			return
		}
		rm.VoteRematch(pid, env.ReqID)

	case "LEAVE_ROOM":
		c.detachIfBound(true)
		c.Send(room.ServerEnvelope{
			Type:    "ROOM_LEFT",
			ReqID:   env.ReqID,
			Payload: map[string]bool{"ok": true},
		})

	default:
		c.sendError(env.ReqID, "UNKNOWN_EVENT", "Unsupported event type: "+env.Type)
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		c.Close()
	}()

	for {
		select {
		case <-c.closedCh:
			return
		case msg := <-c.sendCh:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteJSON(msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
