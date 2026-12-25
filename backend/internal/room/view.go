package room

import "battleships/backend/internal/game"

type RoomState string

const (
	StateWaiting  RoomState = "WAITING"
	StatePlacing  RoomState = "PLACING"
	StatePlaying  RoomState = "PLAYING"
	StateFinished RoomState = "FINISHED"
)

type FinishReason string

const (
	ReasonAllSunk           FinishReason = "ALL_SUNK"
	ReasonOpponentLeft      FinishReason = "OPPONENT_LEFT"
	ReasonDisconnectTimeout FinishReason = "DISCONNECT_TIMEOUT"
)

type PlayerPublicInfo struct {
	ID                  string `json:"id"`
	DisplayName         string `json:"displayName"`
	Connected           bool   `json:"connected"`
	FleetPlaced         bool   `json:"fleetPlaced"`
	Ready               bool   `json:"ready"`
	RematchAccepted     bool   `json:"rematchAccepted"`
	ReconnectDeadlineMs int64  `json:"reconnectDeadlineMs,omitempty"`
}

type CoinFlipInfo struct {
	WinnerID   string `json:"winnerId"`
	WinnerName string `json:"winnerName"`
	StartsAtMs int64  `json:"startsAtMs"`
	EndsAtMs   int64  `json:"endsAtMs"`
}

type RoomView struct {
	RoomCode          string                  `json:"roomCode"`
	State             RoomState               `json:"state"`
	You               PlayerPublicInfo        `json:"you"`
	Opponent          *PlayerPublicInfo       `json:"opponent,omitempty"`
	MyBoard           game.OwnBoardView       `json:"myBoard"`
	OpponentBoard     *game.OpponentBoardView `json:"opponentBoard,omitempty"`
	CurrentTurnID     string                  `json:"currentTurnId,omitempty"`
	TurnDurationMs    int64                   `json:"turnDurationMs"`
	TurnDeadlineMs    int64                   `json:"turnDeadlineMs,omitempty"`
	CoinFlip          *CoinFlipInfo           `json:"coinFlip,omitempty"`
	ServerTimeMs      int64                   `json:"serverTimeMs"`
	WinnerID          string                  `json:"winnerId,omitempty"`
	FinishReason      FinishReason            `json:"finishReason,omitempty"`
}
