package ws

import (
	"encoding/json"

	"battleships/backend/internal/game"
)

type ClientEnvelope struct {
	Type    string          `json:"type"`
	ReqID   string          `json:"reqId,omitempty"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

type CreateRoomPayload struct {
	DisplayName string `json:"displayName"`
}

type JoinRoomPayload struct {
	RoomCode    string `json:"roomCode"`
	DisplayName string `json:"displayName"`
	PlayerToken string `json:"playerToken,omitempty"`
}

type PlaceShipsPayload struct {
	Ships []game.ShipPlacement `json:"ships"`
}

type SetReadyPayload struct {
	Ready bool                 `json:"ready"`
	Ships []game.ShipPlacement `json:"ships,omitempty"`
}

type FirePayload struct {
	Row int `json:"row"`
	Col int `json:"col"`
}
