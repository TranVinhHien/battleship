package game

import "math/rand"

type ShotState string

const (
	ShotUnknown ShotState = "UNKNOWN"
	ShotMiss    ShotState = "MISS"
	ShotHit     ShotState = "HIT"
	ShotSunk    ShotState = "SUNK"
)

type ShotOutcome struct {
	Row      int         `json:"row"`
	Col      int         `json:"col"`
	Result   ShotState   `json:"result"`
	SunkShip *PlacedShip `json:"sunkShip,omitempty"`
	AllSunk  bool        `json:"allSunk"`
}

type OwnBoardView struct {
	Ships     []PlacedShip                   `json:"ships"`
	Shots     [BoardSize][BoardSize]ShotState `json:"shots"`
	HitsTaken int                            `json:"hitsTaken"`
}

type OpponentBoardView struct {
	Shots         [BoardSize][BoardSize]ShotState `json:"shots"`
	SunkShips     []PlacedShip                    `json:"sunkShips"`
	ShipsRemaining int                            `json:"shipsRemaining"`
	HitsLanded    int                             `json:"hitsLanded"`
	RevealedShips []PlacedShip                    `json:"revealedShips,omitempty"`
}

type Board struct {
	ships     map[string]*PlacedShip
	shipOrder []string
	shipGrid  [BoardSize][BoardSize]string
	shots     [BoardSize][BoardSize]ShotState
	hitsTaken int
}

func NewBoard() *Board {
	b := &Board{
		ships: make(map[string]*PlacedShip, len(FleetSpecs)),
	}
	b.ResetShots()
	return b
}

func (b *Board) ResetShots() {
	for r := 0; r < BoardSize; r++ {
		for c := 0; c < BoardSize; c++ {
			b.shots[r][c] = ShotUnknown
		}
	}
	b.hitsTaken = 0
}

func ValidatePlacements(placements []ShipPlacement) ([]PlacedShip, [BoardSize][BoardSize]string, error) {
	var grid [BoardSize][BoardSize]string
	if len(placements) != len(FleetSpecs) {
		return nil, grid, ErrInvalidShipCount
	}

	seen := make(map[string]bool, len(FleetSpecs))
	byID := make(map[string]PlacedShip, len(FleetSpecs))

	for _, pl := range placements {
		spec, ok := GetShipSpec(pl.ID)
		if !ok {
			return nil, grid, ErrUnknownShipID
		}
		if seen[pl.ID] {
			return nil, grid, ErrDuplicateShipID
		}
		seen[pl.ID] = true

		cells, err := ComputeShipCells(pl.Row, pl.Col, spec.Size, pl.Orientation)
		if err != nil {
			return nil, grid, err
		}
		for _, cell := range cells {
			if grid[cell.Row][cell.Col] != "" {
				return nil, grid, ErrShipOverlap
			}
			grid[cell.Row][cell.Col] = spec.ID
		}

		byID[spec.ID] = PlacedShip{
			ID:          spec.ID,
			Name:        spec.Name,
			Size:        spec.Size,
			Row:         pl.Row,
			Col:         pl.Col,
			Orientation: pl.Orientation,
			Hits:        0,
			Sunk:        false,
		}
	}

	// Return ships in canonical FleetSpecs order
	ordered := make([]PlacedShip, 0, len(FleetSpecs))
	for _, spec := range FleetSpecs {
		ordered = append(ordered, byID[spec.ID])
	}
	return ordered, grid, nil
}

func (b *Board) SetShips(placements []ShipPlacement) error {
	placed, grid, err := ValidatePlacements(placements)
	if err != nil {
		return err
	}

	b.ships = make(map[string]*PlacedShip, len(placed))
	b.shipOrder = make([]string, 0, len(placed))
	for i := range placed {
		shipCopy := placed[i].Clone()
		b.ships[shipCopy.ID] = &shipCopy
		b.shipOrder = append(b.shipOrder, shipCopy.ID)
	}
	b.shipGrid = grid
	b.ResetShots()
	return nil
}

func (b *Board) HasFleet() bool {
	return len(b.ships) == len(FleetSpecs)
}

func (b *Board) Placements() []ShipPlacement {
	out := make([]ShipPlacement, 0, len(b.shipOrder))
	for _, id := range b.shipOrder {
		s := b.ships[id]
		out = append(out, ShipPlacement{
			ID:          s.ID,
			Row:         s.Row,
			Col:         s.Col,
			Orientation: s.Orientation,
		})
	}
	return out
}

func (b *Board) Ships() []PlacedShip {
	out := make([]PlacedShip, 0, len(b.shipOrder))
	for _, id := range b.shipOrder {
		out = append(out, b.ships[id].Clone())
	}
	return out
}

func RandomPlacements(rng *rand.Rand) []ShipPlacement {
	var grid [BoardSize][BoardSize]bool
	result := make([]ShipPlacement, 0, len(FleetSpecs))

	for _, spec := range FleetSpecs {
		for {
			orient := OrientationHorizontal
			if rng.Intn(2) == 1 {
				orient = OrientationVertical
			}
			maxRow, maxCol := BoardSize, BoardSize
			if orient == OrientationHorizontal {
				maxCol = BoardSize - spec.Size + 1
			} else {
				maxRow = BoardSize - spec.Size + 1
			}
			row := rng.Intn(maxRow)
			col := rng.Intn(maxCol)

			cells, err := ComputeShipCells(row, col, spec.Size, orient)
			if err != nil {
				continue
			}
			conflict := false
			for _, cell := range cells {
				if grid[cell.Row][cell.Col] {
					conflict = true
					break
				}
			}
			if conflict {
				continue
			}
			for _, cell := range cells {
				grid[cell.Row][cell.Col] = true
			}
			result = append(result, ShipPlacement{
				ID:          spec.ID,
				Row:         row,
				Col:         col,
				Orientation: orient,
			})
			break
		}
	}
	return result
}

func (b *Board) ReceiveShot(row, col int) (ShotOutcome, error) {
	if ! b.HasFleet() {
		return ShotOutcome{}, ErrFleetNotPlaced
	}
	coord := Coord{Row: row, Col: col}
	if !coord.InBounds() {
		return ShotOutcome{}, ErrInvalidShotCoordinate
	}
	if b.shots[row][col] != ShotUnknown {
		return ShotOutcome{}, ErrCoordinateAlreadyFired
	}

	shipID := b.shipGrid[row][col]
	if shipID == "" {
		b.shots[row][col] = ShotMiss
		return ShotOutcome{
			Row:     row,
			Col:     col,
			Result:  ShotMiss,
			AllSunk: false,
		}, nil
	}

	ship := b.ships[shipID]
	ship.Hits++
	b.hitsTaken++

	if ship.Hits >= ship.Size {
		ship.Sunk = true
		for _, cell := range ship.Cells() {
			b.shots[cell.Row][cell.Col] = ShotSunk
		}
		sunkCopy := ship.Clone()
		return ShotOutcome{
			Row:      row,
			Col:      col,
			Result:   ShotSunk,
			SunkShip: &sunkCopy,
			AllSunk:  b.AllSunk(),
		}, nil
	}

	b.shots[row][col] = ShotHit
	return ShotOutcome{
		Row:     row,
		Col:     col,
		Result:  ShotHit,
		AllSunk: false,
	}, nil
}

func (b *Board) AllSunk() bool {
	if !b.HasFleet() {
		return false
	}
	for _, s := range b.ships {
		if !s.Sunk {
			return false
		}
	}
	return true
}

func (b *Board) OwnView() OwnBoardView {
	return OwnBoardView{
		Ships:     b.Ships(),
		Shots:     b.shots,
		HitsTaken: b.hitsTaken,
	}
}

func (b *Board) OpponentView(revealAll bool) OpponentBoardView {
	sunk := make([]PlacedShip, 0, len(b.shipOrder))
	remaining := 0
	for _, id := range b.shipOrder {
		s := b.ships[id]
		if s.Sunk {
			sunk = append(sunk, s.Clone())
		} else {
			remaining++
		}
	}

	view := OpponentBoardView{
		Shots:          b.shots,
		SunkShips:      sunk,
		ShipsRemaining: remaining,
		HitsLanded:     b.hitsTaken,
	}
	if revealAll {
		view.RevealedShips = b.Ships()
	}
	return view
}
