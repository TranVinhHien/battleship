package room

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	mathrand "math/rand"
	"strings"
	"time"

	"battleships/backend/internal/game"
)

type ServerEnvelope struct {
	Type    string `json:"type"`
	ReqID   string `json:"reqId,omitempty"`
	Payload any    `json:"payload"`
}

type PeerConn interface {
	ConnID() string
	Send(msg ServerEnvelope)
	Close()
}

type Config struct {
	TurnDuration    time.Duration
	CoinFlipDelay   time.Duration
	DisconnectGrace time.Duration
	IdleRoomTTL     time.Duration
}

func DefaultConfig() Config {
	return Config{
		TurnDuration:    30 * time.Second,
		CoinFlipDelay:   2600 * time.Millisecond,
		DisconnectGrace: 60 * time.Second,
		IdleRoomTTL:     15 * time.Minute,
	}
}

type PlayerSlot struct {
	ID                  string
	Token               string
	DisplayName         string
	Board               *game.Board
	Ready               bool
	Connected           bool
	ReconnectDeadlineMs int64
	RematchAccepted     bool
	Conn                PeerConn
}

type ErrorPayload struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type RoomJoinedPayload struct {
	RoomCode    string   `json:"roomCode"`
	PlayerID    string   `json:"playerId"`
	PlayerToken string   `json:"playerToken"`
	State       RoomView `json:"state"`
}

type RoomStateUpdatedPayload struct {
	State RoomView `json:"state"`
}

type ShipsUpdatedPayload struct {
	Ships []game.PlacedShip `json:"ships"`
	Ready bool              `json:"ready"`
}

type ShotResolvedPayload struct {
	ShooterID      string           `json:"shooterId"`
	TargetID       string           `json:"targetId"`
	Row            int              `json:"row"`
	Col            int              `json:"col"`
	Result         game.ShotState   `json:"result"`
	SunkShip       *game.PlacedShip `json:"sunkShip,omitempty"`
	CurrentTurnID  string           `json:"currentTurnId"`
	TurnChanged    bool             `json:"turnChanged"`
	TurnDurationMs int64            `json:"turnDurationMs"`
	TurnDeadlineMs int64            `json:"turnDeadlineMs"`
	ServerTimeMs   int64            `json:"serverTimeMs"`
}

type TurnChangedPayload struct {
	CurrentTurnID  string `json:"currentTurnId"`
	Reason         string `json:"reason"` // "TIMEOUT"
	TurnDurationMs int64  `json:"turnDurationMs"`
	TurnDeadlineMs int64  `json:"turnDeadlineMs"`
	ServerTimeMs   int64  `json:"serverTimeMs"`
}

type OpponentStatusPayload struct {
	Connected           bool  `json:"connected"`
	ReconnectDeadlineMs int64 `json:"reconnectDeadlineMs,omitempty"`
}

type GameOverPayload struct {
	WinnerID   string            `json:"winnerId"`
	Reason     FinishReason      `json:"reason"`
	EnemyShips []game.PlacedShip `json:"enemyShips"`
	State      RoomView          `json:"state"`
}

type RematchUpdatedPayload struct {
	RequesterID       string   `json:"requesterId"`
	AcceptedPlayerIDs []string `json:"acceptedPlayerIds"`
}

type roomCmd struct {
	fn func(now time.Time)
}

type Room struct {
	code          string
	cfg           Config
	state         RoomState
	players       [2]*PlayerSlot
	currentTurnID string
	turnDeadline  time.Time
	coinFlip      *CoinFlipInfo
	winnerID      string
	finishReason  FinishReason
	lastActiveAt  time.Time
	rng           *mathrand.Rand

	cmdCh   chan roomCmd
	stopCh  chan struct{}
	stopped chan struct{}
	onEmpty func(code string)
}

func NewRoom(code string, cfg Config, onEmpty func(code string)) *Room {
	if cfg.TurnDuration <= 0 {
		cfg.TurnDuration = 30 * time.Second
	}
	r := &Room{
		code:         code,
		cfg:          cfg,
		state:        StateWaiting,
		lastActiveAt: time.Now(),
		rng:          mathrand.New(mathrand.NewSource(time.Now().UnixNano())),
		cmdCh:        make(chan roomCmd, 64),
		stopCh:       make(chan struct{}),
		stopped:      make(chan struct{}),
		onEmpty:      onEmpty,
	}
	go r.loop()
	return r
}

func (r *Room) Code() string {
	return r.code
}

func (r *Room) Stop() {
	select {
	case <-r.stopCh:
	default:
		close(r.stopCh)
	}
	<-r.stopped
}

func (r *Room) loop() {
	defer close(r.stopped)
	tickInterval := 250 * time.Millisecond
	if r.cfg.DisconnectGrace > 0 && r.cfg.DisconnectGrace < tickInterval {
		tickInterval = r.cfg.DisconnectGrace / 3
	}
	if r.cfg.TurnDuration > 0 && r.cfg.TurnDuration < tickInterval {
		tickInterval = r.cfg.TurnDuration / 3
	}
	if tickInterval < 10*time.Millisecond {
		tickInterval = 10 * time.Millisecond
	}
	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()

	for {
		select {
		case <-r.stopCh:
			return
		case cmd := <-r.cmdCh:
			cmd.fn(time.Now())
		case now := <-ticker.C:
			r.onTick(now)
		}
	}
}

func (r *Room) enqueue(fn func(now time.Time)) bool {
	select {
	case <-r.stopCh:
		return false
	case r.cmdCh <- roomCmd{fn: fn}:
		return true
	}
}

func randomHex(bytesLen int) string {
	b := make([]byte, bytesLen)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func sanitizeDisplayName(name string, fallback string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return fallback
	}
	runes := []rune(trimmed)
	if len(runes) > 24 {
		return string(runes[:24])
	}
	return trimmed
}

type JoinResult struct {
	PlayerID    string
	PlayerToken string
	ErrCode     string
	ErrMsg      string
}

func (r *Room) JoinOrReconnect(displayName string, playerToken string, conn PeerConn, reqID string) JoinResult {
	resCh := make(chan JoinResult, 1)
	ok := r.enqueue(func(now time.Time) {
		r.lastActiveAt = now

		// 1. Check reconnect by secret playerToken
		if playerToken != "" {
			for idx, p := range r.players {
				if p != nil && p.Token == playerToken {
					oldConn := p.Conn
					if oldConn != nil && (conn == nil || oldConn.ConnID() != conn.ConnID()) {
						oldConn.Close()
					}
					p.Conn = conn
					p.Connected = conn != nil
					p.ReconnectDeadlineMs = 0
					if strings.TrimSpace(displayName) != "" {
						p.DisplayName = sanitizeDisplayName(displayName, p.DisplayName)
					}

					if conn != nil {
						conn.Send(ServerEnvelope{
							Type:  "ROOM_JOINED",
							ReqID: reqID,
							Payload: RoomJoinedPayload{
								RoomCode:    r.code,
								PlayerID:    p.ID,
								PlayerToken: p.Token,
								State:       r.buildViewFor(idx, now),
							},
						})
					}

					oppIdx := 1 - idx
					if opp := r.players[oppIdx]; opp != nil && opp.Conn != nil {
						opp.Conn.Send(ServerEnvelope{
							Type: "OPPONENT_STATUS",
							Payload: OpponentStatusPayload{
								Connected: true,
							},
						})
						opp.Conn.Send(ServerEnvelope{
							Type: "ROOM_STATE_UPDATED",
							Payload: RoomStateUpdatedPayload{
								State: r.buildViewFor(oppIdx, now),
							},
						})
					}

					resCh <- JoinResult{PlayerID: p.ID, PlayerToken: p.Token}
					return
				}
			}
		}

		// 2. New player joining an open slot (max 2 players)
		slotIdx := -1
		if r.players[0] == nil {
			slotIdx = 0
		} else if r.players[1] == nil {
			slotIdx = 1
		}

		if slotIdx == -1 {
			resCh <- JoinResult{
				ErrCode: "ROOM_FULL",
				ErrMsg:  "Room already has 2 players",
			}
			return
		}

		defaultName := "Player 1"
		if slotIdx == 1 {
			defaultName = "Player 2"
		}

		player := &PlayerSlot{
			ID:          "p_" + randomHex(6),
			Token:       randomHex(16),
			DisplayName: sanitizeDisplayName(displayName, defaultName),
			Board:       game.NewBoard(),
			Ready:       false,
			Connected:   conn != nil,
			Conn:        conn,
		}
		r.players[slotIdx] = player

		if r.players[0] != nil && r.players[1] != nil {
			r.state = StatePlacing
			r.winnerID = ""
			r.finishReason = ""
			r.currentTurnID = ""
			r.turnDeadline = time.Time{}
			r.coinFlip = nil
		} else {
			r.state = StateWaiting
		}

		if conn != nil {
			conn.Send(ServerEnvelope{
				Type:  "ROOM_JOINED",
				ReqID: reqID,
				Payload: RoomJoinedPayload{
					RoomCode:    r.code,
					PlayerID:    player.ID,
					PlayerToken: player.Token,
					State:       r.buildViewFor(slotIdx, now),
				},
			})
		}

		oppIdx := 1 - slotIdx
		if opp := r.players[oppIdx]; opp != nil && opp.Conn != nil {
			opp.Conn.Send(ServerEnvelope{
				Type: "ROOM_STATE_UPDATED",
				Payload: RoomStateUpdatedPayload{
					State: r.buildViewFor(oppIdx, now),
				},
			})
		}

		resCh <- JoinResult{PlayerID: player.ID, PlayerToken: player.Token}
	})

	if !ok {
		return JoinResult{ErrCode: "ROOM_CLOSED", ErrMsg: "Room is closed"}
	}
	return <-resCh
}

func (r *Room) PlaceShips(playerID string, placements []game.ShipPlacement, reqID string) {
	r.enqueue(func(now time.Time) {
		r.lastActiveAt = now
		_, p := r.findPlayer(playerID)
		if p == nil {
			return
		}
		if r.state != StatePlacing && r.state != StateWaiting {
			r.sendError(p, reqID, "INVALID_STATE", "Ships can only be placed before battle starts")
			return
		}
		if p.Ready {
			r.sendError(p, reqID, "ALREADY_READY", "Cancel Ready before moving ships")
			return
		}
		if err := p.Board.SetShips(placements); err != nil {
			r.sendError(p, reqID, "INVALID_PLACEMENT", err.Error())
			return
		}

		if p.Conn != nil {
			p.Conn.Send(ServerEnvelope{
				Type:  "SHIPS_UPDATED",
				ReqID: reqID,
				Payload: ShipsUpdatedPayload{
					Ships: p.Board.Ships(),
					Ready: p.Ready,
				},
			})
		}
		r.broadcastState(now)
	})
}

func (r *Room) RandomizeShips(playerID string, reqID string) {
	r.enqueue(func(now time.Time) {
		r.lastActiveAt = now
		_, p := r.findPlayer(playerID)
		if p == nil {
			return
		}
		if r.state != StatePlacing && r.state != StateWaiting {
			r.sendError(p, reqID, "INVALID_STATE", "Ships can only be randomized before battle starts")
			return
		}
		if p.Ready {
			r.sendError(p, reqID, "ALREADY_READY", "Cancel Ready before randomizing ships")
			return
		}

		placements := game.RandomPlacements(r.rng)
		if err := p.Board.SetShips(placements); err != nil {
			r.sendError(p, reqID, "INVALID_PLACEMENT", err.Error())
			return
		}

		if p.Conn != nil {
			p.Conn.Send(ServerEnvelope{
				Type:  "SHIPS_UPDATED",
				ReqID: reqID,
				Payload: ShipsUpdatedPayload{
					Ships: p.Board.Ships(),
					Ready: p.Ready,
				},
			})
		}
		r.broadcastState(now)
	})
}

func (r *Room) SetReady(playerID string, ready bool, optionalShips []game.ShipPlacement, reqID string) {
	r.enqueue(func(now time.Time) {
		r.lastActiveAt = now
		_, p := r.findPlayer(playerID)
		if p == nil {
			return
		}
		if r.state != StatePlacing {
			r.sendError(p, reqID, "INVALID_STATE", "Waiting for both players in PLACING phase")
			return
		}

		if len(optionalShips) > 0 && !p.Ready {
			if err := p.Board.SetShips(optionalShips); err != nil {
				r.sendError(p, reqID, "INVALID_PLACEMENT", err.Error())
				return
			}
		}

		if ready && !p.Board.HasFleet() {
			r.sendError(p, reqID, "FLEET_INCOMPLETE", "Place all 5 ships before clicking Ready")
			return
		}

		p.Ready = ready

		if r.players[0] != nil && r.players[1] != nil && r.players[0].Ready && r.players[1].Ready {
			r.startMatchWithCoinFlip(now)
		}

		r.broadcastStateWithReqID(playerID, reqID, now)
	})
}

func (r *Room) startMatchWithCoinFlip(now time.Time) {
	r.state = StatePlaying
	firstIdx := r.rng.Intn(2)
	firstPlayer := r.players[firstIdx]
	r.currentTurnID = firstPlayer.ID

	flipEnd := now.Add(r.cfg.CoinFlipDelay)
	r.coinFlip = &CoinFlipInfo{
		WinnerID:   firstPlayer.ID,
		WinnerName: firstPlayer.DisplayName,
		StartsAtMs: now.UnixMilli(),
		EndsAtMs:   flipEnd.UnixMilli(),
	}
	// Turn timer begins after the coin flip animation completes
	r.turnDeadline = flipEnd.Add(r.cfg.TurnDuration)
}

func (r *Room) Fire(playerID string, row, col int, reqID string) {
	r.enqueue(func(now time.Time) {
		r.lastActiveAt = now
		idx, shooter := r.findPlayer(playerID)
		if shooter == nil {
			return
		}
		if r.state != StatePlaying {
			r.sendError(shooter, reqID, "INVALID_STATE", "Match is not currently in PLAYING state")
			return
		}
		oppIdx := 1 - idx
		target := r.players[oppIdx]
		if target == nil {
			r.sendError(shooter, reqID, "NO_OPPONENT", "Opponent is not available")
			return
		}

		// Block firing while coin flip animation is still playing
		if r.coinFlip != nil && now.UnixMilli() < r.coinFlip.EndsAtMs {
			r.sendError(shooter, reqID, "COIN_FLIP_ACTIVE", "Coin flip is deciding who shoots first")
			return
		}

		// Strict turn-based enforcement: ONLY currentTurnID can fire!
		if r.currentTurnID != shooter.ID {
			r.sendError(shooter, reqID, "NOT_YOUR_TURN", "Wait for your opponent's turn")
			return
		}

		outcome, err := target.Board.ReceiveShot(row, col)
		if err != nil {
			code := "INVALID_SHOT"
			if errors.Is(err, game.ErrCoordinateAlreadyFired) {
				code = "ALREADY_SHOT"
			}
			r.sendError(shooter, reqID, code, err.Error())
			return
		}

		// Rule: HIT / SUNK keeps the turn! MISS switches turn to opponent!
		turnChanged := false
		if outcome.Result == game.ShotMiss {
			r.currentTurnID = target.ID
			turnChanged = true
		}
		r.turnDeadline = now.Add(r.cfg.TurnDuration)

		shotPayload := ShotResolvedPayload{
			ShooterID:      shooter.ID,
			TargetID:       target.ID,
			Row:            outcome.Row,
			Col:            outcome.Col,
			Result:         outcome.Result,
			SunkShip:       outcome.SunkShip,
			CurrentTurnID:  r.currentTurnID,
			TurnChanged:    turnChanged,
			TurnDurationMs: r.cfg.TurnDuration.Milliseconds(),
			TurnDeadlineMs: r.turnDeadline.UnixMilli(),
			ServerTimeMs:   now.UnixMilli(),
		}

		for i, pl := range r.players {
			if pl != nil && pl.Conn != nil {
				rID := ""
				if i == idx {
					rID = reqID
				}
				pl.Conn.Send(ServerEnvelope{
					Type:    "SHOT_RESOLVED",
					ReqID:   rID,
					Payload: shotPayload,
				})
			}
		}

		if outcome.AllSunk {
			r.finishMatch(shooter.ID, ReasonAllSunk, now)
		}
	})
}

func (r *Room) VoteRematch(playerID string, reqID string) {
	r.enqueue(func(now time.Time) {
		r.lastActiveAt = now
		_, p := r.findPlayer(playerID)
		if p == nil {
			return
		}
		if r.state != StateFinished {
			r.sendError(p, reqID, "INVALID_STATE", "Rematch is only available after match finishes")
			return
		}
		if r.players[0] == nil || r.players[1] == nil {
			r.sendError(p, reqID, "OPPONENT_LEFT", "Opponent has already left the room")
			return
		}

		p.RematchAccepted = true

		accepted := make([]string, 0, 2)
		for _, pl := range r.players {
			if pl != nil && pl.RematchAccepted {
				accepted = append(accepted, pl.ID)
			}
		}

		for _, pl := range r.players {
			if pl != nil && pl.Conn != nil {
				pl.Conn.Send(ServerEnvelope{
					Type:  "REMATCH_UPDATED",
					ReqID: reqID,
					Payload: RematchUpdatedPayload{
						RequesterID:       p.ID,
						AcceptedPlayerIDs: accepted,
					},
				})
			}
		}

		if r.players[0].RematchAccepted && r.players[1].RematchAccepted {
			for _, pl := range r.players {
				pl.Board = game.NewBoard()
				pl.Ready = false
				pl.RematchAccepted = false
			}
			r.winnerID = ""
			r.finishReason = ""
			r.currentTurnID = ""
			r.turnDeadline = time.Time{}
			r.coinFlip = nil
			r.state = StatePlacing
			r.broadcastState(now)
		}
	})
}

func (r *Room) LeaveRoom(playerID string, reqID string) {
	r.enqueue(func(now time.Time) {
		r.lastActiveAt = now
		idx, p := r.findPlayer(playerID)
		if p == nil {
			return
		}
		oppIdx := 1 - idx
		opp := r.players[oppIdx]

		if r.state == StatePlaying && opp != nil {
			p.Connected = false
			p.Conn = nil
			r.players[idx] = nil
			r.finishMatch(opp.ID, ReasonOpponentLeft, now)
			return
		}

		r.players[idx] = nil

		if opp == nil {
			if r.onEmpty != nil {
				go r.onEmpty(r.code)
			}
			return
		}

		r.players[0] = opp
		r.players[1] = nil
		opp.Ready = false
		opp.RematchAccepted = false
		if r.state == StatePlacing || r.state == StateFinished {
			opp.Board = game.NewBoard()
			r.winnerID = ""
			r.finishReason = ""
			r.currentTurnID = ""
			r.turnDeadline = time.Time{}
			r.coinFlip = nil
			r.state = StateWaiting
		}
		r.broadcastState(now)
	})
}

func (r *Room) HandleDisconnect(playerID string, connID string) {
	r.enqueue(func(now time.Time) {
		idx, p := r.findPlayer(playerID)
		if p == nil {
			return
		}
		if p.Conn == nil || p.Conn.ConnID() != connID {
			return
		}

		p.Conn = nil
		p.Connected = false
		r.lastActiveAt = now

		if r.state == StatePlaying || r.state == StatePlacing {
			deadline := now.Add(r.cfg.DisconnectGrace)
			p.ReconnectDeadlineMs = deadline.UnixMilli()
		}

		oppIdx := 1 - idx
		if opp := r.players[oppIdx]; opp != nil && opp.Conn != nil {
			opp.Conn.Send(ServerEnvelope{
				Type: "OPPONENT_STATUS",
				Payload: OpponentStatusPayload{
					Connected:           false,
					ReconnectDeadlineMs: p.ReconnectDeadlineMs,
				},
			})
			opp.Conn.Send(ServerEnvelope{
				Type: "ROOM_STATE_UPDATED",
				Payload: RoomStateUpdatedPayload{
					State: r.buildViewFor(oppIdx, now),
				},
			})
		}
	})
}

func (r *Room) onTick(now time.Time) {
	// 1. Check 30s turn timeout during PLAYING (only after coin flip ends)
	if r.state == StatePlaying && r.players[0] != nil && r.players[1] != nil {
		if (r.coinFlip == nil || now.UnixMilli() >= r.coinFlip.EndsAtMs) &&
			!r.turnDeadline.IsZero() && !now.Before(r.turnDeadline) {
			nextIdx := 0
			if r.players[0].ID == r.currentTurnID {
				nextIdx = 1
			}
			r.currentTurnID = r.players[nextIdx].ID
			r.turnDeadline = now.Add(r.cfg.TurnDuration)

			payload := TurnChangedPayload{
				CurrentTurnID:  r.currentTurnID,
				Reason:         "TIMEOUT",
				TurnDurationMs: r.cfg.TurnDuration.Milliseconds(),
				TurnDeadlineMs: r.turnDeadline.UnixMilli(),
				ServerTimeMs:   now.UnixMilli(),
			}
			for _, pl := range r.players {
				if pl != nil && pl.Conn != nil {
					pl.Conn.Send(ServerEnvelope{
						Type:    "TURN_CHANGED",
						Payload: payload,
					})
				}
			}
		}
	}

	// 2. Check disconnect grace deadlines during PLAYING or PLACING
	for idx, p := range r.players {
		if p == nil || p.Connected || p.ReconnectDeadlineMs == 0 {
			continue
		}
		if now.UnixMilli() >= p.ReconnectDeadlineMs {
			p.ReconnectDeadlineMs = 0
			oppIdx := 1 - idx
			opp := r.players[oppIdx]

			if r.state == StatePlaying {
				if opp != nil {
					r.finishMatch(opp.ID, ReasonDisconnectTimeout, now)
				}
				return
			}

			if r.state == StatePlacing {
				r.players[idx] = nil
				if opp != nil && opp.Connected {
					r.players[0] = opp
					r.players[1] = nil
					opp.Ready = false
					r.state = StateWaiting
					r.broadcastState(now)
				} else if opp == nil || !opp.Connected {
					if r.onEmpty != nil {
						go r.onEmpty(r.code)
					}
				}
				return
			}
		}
	}

	// 3. Reclaim completely disconnected idle rooms after IdleRoomTTL
	anyConnected := false
	for _, p := range r.players {
		if p != nil && p.Connected {
			anyConnected = true
			break
		}
	}
	if !anyConnected && r.cfg.IdleRoomTTL > 0 && now.Sub(r.lastActiveAt) >= r.cfg.IdleRoomTTL {
		if r.onEmpty != nil {
			go r.onEmpty(r.code)
		}
	}
}

func (r *Room) finishMatch(winnerID string, reason FinishReason, now time.Time) {
	r.state = StateFinished
	r.winnerID = winnerID
	r.finishReason = reason
	r.turnDeadline = time.Time{}

	for i, pl := range r.players {
		if pl == nil {
			continue
		}
		pl.ReconnectDeadlineMs = 0
		pl.RematchAccepted = false
		if pl.Conn == nil {
			continue
		}
		var enemyShips []game.PlacedShip
		if opp := r.players[1-i]; opp != nil && opp.Board.HasFleet() {
			enemyShips = opp.Board.Ships()
		}
		pl.Conn.Send(ServerEnvelope{
			Type: "GAME_OVER",
			Payload: GameOverPayload{
				WinnerID:   winnerID,
				Reason:     reason,
				EnemyShips: enemyShips,
				State:      r.buildViewFor(i, now),
			},
		})
	}
}

func (r *Room) findPlayer(playerID string) (int, *PlayerSlot) {
	for i, p := range r.players {
		if p != nil && p.ID == playerID {
			return i, p
		}
	}
	return -1, nil
}

func (r *Room) sendError(p *PlayerSlot, reqID, code, message string) {
	if p != nil && p.Conn != nil {
		p.Conn.Send(ServerEnvelope{
			Type:  "ERROR",
			ReqID: reqID,
			Payload: ErrorPayload{
				Code:    code,
				Message: message,
			},
		})
	}
}

func (r *Room) broadcastState(now time.Time) {
	r.broadcastStateWithReqID("", "", now)
}

func (r *Room) broadcastStateWithReqID(reqPlayerID, reqID string, now time.Time) {
	for i, p := range r.players {
		if p != nil && p.Conn != nil {
			rID := ""
			if p.ID == reqPlayerID {
				rID = reqID
			}
			p.Conn.Send(ServerEnvelope{
				Type:  "ROOM_STATE_UPDATED",
				ReqID: rID,
				Payload: RoomStateUpdatedPayload{
					State: r.buildViewFor(i, now),
				},
			})
		}
	}
}

func toPublicInfo(p *PlayerSlot) PlayerPublicInfo {
	return PlayerPublicInfo{
		ID:                  p.ID,
		DisplayName:         p.DisplayName,
		Connected:           p.Connected,
		FleetPlaced:         p.Board.HasFleet(),
		Ready:               p.Ready,
		RematchAccepted:     p.RematchAccepted,
		ReconnectDeadlineMs: p.ReconnectDeadlineMs,
	}
}

func (r *Room) buildViewFor(viewerIdx int, now time.Time) RoomView {
	me := r.players[viewerIdx]
	opp := r.players[1-viewerIdx]

	var deadlineMs int64
	if !r.turnDeadline.IsZero() && r.state == StatePlaying {
		deadlineMs = r.turnDeadline.UnixMilli()
	}

	var flipCopy *CoinFlipInfo
	if r.coinFlip != nil && r.state == StatePlaying {
		c := *r.coinFlip
		flipCopy = &c
	}

	view := RoomView{
		RoomCode:       r.code,
		State:          r.state,
		You:            toPublicInfo(me),
		MyBoard:        me.Board.OwnView(),
		CurrentTurnID:  r.currentTurnID,
		TurnDurationMs: r.cfg.TurnDuration.Milliseconds(),
		TurnDeadlineMs: deadlineMs,
		CoinFlip:       flipCopy,
		ServerTimeMs:   now.UnixMilli(),
		WinnerID:       r.winnerID,
		FinishReason:   r.finishReason,
	}

	if opp != nil {
		oppInfo := toPublicInfo(opp)
		view.Opponent = &oppInfo
		revealAll := r.state == StateFinished
		oppBoard := opp.Board.OpponentView(revealAll)
		view.OpponentBoard = &oppBoard
	}

	return view
}
