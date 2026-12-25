package room

import (
	"crypto/rand"
	"strings"
	"sync"
)

const roomCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // excludes ambiguous I, O, 0, 1

type Manager struct {
	mu    sync.RWMutex
	cfg   Config
	rooms map[string]*Room
}

func NewManager(cfg Config) *Manager {
	return &Manager{
		cfg:   cfg,
		rooms: make(map[string]*Room),
	}
}

func generateCode() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	out := make([]byte, 6)
	for i := range b {
		out[i] = roomCodeAlphabet[int(b[i])%len(roomCodeAlphabet)]
	}
	return string(out)
}

func NormalizeCode(code string) string {
	return strings.ToUpper(strings.TrimSpace(code))
}

func (m *Manager) CreateRoom() *Room {
	m.mu.Lock()
	defer m.mu.Unlock()

	var code string
	for {
		code = generateCode()
		if _, exists := m.rooms[code]; !exists {
			break
		}
	}

	rm := NewRoom(code, m.cfg, m.RemoveRoom)
	m.rooms[code] = rm
	return rm
}

func (m *Manager) GetRoom(code string) (*Room, bool) {
	norm := NormalizeCode(code)
	m.mu.RLock()
	defer m.mu.RUnlock()
	rm, ok := m.rooms[norm]
	return rm, ok
}

func (m *Manager) RemoveRoom(code string) {
	norm := NormalizeCode(code)
	m.mu.Lock()
	rm, ok := m.rooms[norm]
	if ok {
		delete(m.rooms, norm)
	}
	m.mu.Unlock()
	if ok && rm != nil {
		rm.Stop()
	}
}

func (m *Manager) Shutdown() {
	m.mu.Lock()
	list := make([]*Room, 0, len(m.rooms))
	for _, rm := range m.rooms {
		list = append(list, rm)
	}
	m.rooms = make(map[string]*Room)
	m.mu.Unlock()

	for _, rm := range list {
		rm.Stop()
	}
}
