package ws

import (
	"encoding/json"
	"net/http"
	"strings"

	"battleships/backend/internal/room"
	"github.com/gorilla/websocket"
)

type Handler struct {
	mgr            *room.Manager
	allowedOrigins map[string]bool
	upgrader       websocket.Upgrader
}

func NewHandler(mgr *room.Manager, allowedOriginsCSV string) *Handler {
	origins := make(map[string]bool)
	for _, o := range strings.Split(allowedOriginsCSV, ",") {
		trimmed := strings.TrimSpace(o)
		if trimmed != "" {
			origins[trimmed] = true
		}
	}

	h := &Handler{
		mgr:            mgr,
		allowedOrigins: origins,
	}
	h.upgrader = websocket.Upgrader{
		ReadBufferSize:  4096,
		WriteBufferSize: 4096,
		CheckOrigin: func(r *http.Request) bool {
			if len(h.allowedOrigins) == 0 || h.allowedOrigins["*"] {
				return true
			}
			origin := r.Header.Get("Origin")
			return h.allowedOrigins[origin]
		},
	}
	return h
}

func (h *Handler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/ws", h.handleWS)
	mux.HandleFunc("/api/health", h.handleHealth)
}

func (h *Handler) handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	client := NewClient(conn, h.mgr)
	client.Start()
}

func (h *Handler) handleHealth(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	_ = json.NewEncoder(w).Encode(map[string]string{
		"status": "ok",
	})
}
