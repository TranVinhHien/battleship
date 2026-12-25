package game

import "errors"

const BoardSize = 10

type Orientation string

const (
	OrientationHorizontal Orientation = "H"
	OrientationVertical   Orientation = "V"
)

type Coord struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

func (c Coord) InBounds() bool {
	return c.Row >= 0 && c.Row < BoardSize && c.Col >= 0 && c.Col < BoardSize
}

type ShipSpec struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int    `json:"size"`
}

var FleetSpecs = []ShipSpec{
	{ID: "carrier", Name: "Carrier", Size: 5},
	{ID: "battleship", Name: "Battleship", Size: 4},
	{ID: "cruiser", Name: "Cruiser", Size: 3},
	{ID: "submarine", Name: "Submarine", Size: 3},
	{ID: "destroyer", Name: "Destroyer", Size: 2},
}

const TotalFleetCells = 17

var fleetSpecMap = func() map[string]ShipSpec {
	m := make(map[string]ShipSpec, len(FleetSpecs))
	for _, s := range FleetSpecs {
		m[s.ID] = s
	}
	return m
}()

func GetShipSpec(id string) (ShipSpec, bool) {
	spec, ok := fleetSpecMap[id]
	return spec, ok
}

type ShipPlacement struct {
	ID          string      `json:"id"`
	Row         int         `json:"row"`
	Col         int         `json:"col"`
	Orientation Orientation `json:"orientation"`
}

type PlacedShip struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Size        int         `json:"size"`
	Row         int         `json:"row"`
	Col         int         `json:"col"`
	Orientation Orientation `json:"orientation"`
	Hits        int         `json:"hits"`
	Sunk        bool        `json:"sunk"`
}

var (
	ErrInvalidShipCount       = errors.New("must place all 5 required ships")
	ErrUnknownShipID          = errors.New("unknown ship id")
	ErrDuplicateShipID        = errors.New("duplicate ship id")
	ErrInvalidOrientation     = errors.New("ship orientation must be H or V")
	ErrShipOutOfBounds        = errors.New("ship extends outside the 10x10 board")
	ErrShipOverlap            = errors.New("ships cannot overlap")
	ErrFleetNotPlaced         = errors.New("fleet has not been placed")
	ErrInvalidShotCoordinate  = errors.New("shot coordinates must be between 0 and 9")
	ErrCoordinateAlreadyFired = errors.New("coordinate has already been fired upon")
)

func ComputeShipCells(row, col, size int, orientation Orientation) ([]Coord, error) {
	if orientation != OrientationHorizontal && orientation != OrientationVertical {
		return nil, ErrInvalidOrientation
	}
	cells := make([]Coord, 0, size)
	for i := 0; i < size; i++ {
		r, c := row, col
		if orientation == OrientationHorizontal {
			c += i
		} else {
			r += i
		}
		coord := Coord{Row: r, Col: c}
		if !coord.InBounds() {
			return nil, ErrShipOutOfBounds
		}
		cells = append(cells, coord)
	}
	return cells, nil
}

func (p PlacedShip) Cells() []Coord {
	cells, _ := ComputeShipCells(p.Row, p.Col, p.Size, p.Orientation)
	return cells
}

func (p PlacedShip) Clone() PlacedShip {
	return PlacedShip{
		ID:          p.ID,
		Name:        p.Name,
		Size:        p.Size,
		Row:         p.Row,
		Col:         p.Col,
		Orientation: p.Orientation,
		Hits:        p.Hits,
		Sunk:        p.Sunk,
	}
}
