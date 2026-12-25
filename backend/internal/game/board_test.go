package game

import (
	"errors"
	"math/rand"
	"testing"
)

func validSampleFleet() []ShipPlacement {
	return []ShipPlacement{
		{ID: "carrier", Row: 0, Col: 0, Orientation: OrientationHorizontal},    // (0,0)..(0,4)
		{ID: "battleship", Row: 2, Col: 1, Orientation: OrientationVertical},   // (2,1)..(5,1)
		{ID: "cruiser", Row: 4, Col: 4, Orientation: OrientationHorizontal},    // (4,4)..(4,6)
		{ID: "submarine", Row: 6, Col: 8, Orientation: OrientationVertical},    // (6,8)..(8,8)
		{ID: "destroyer", Row: 9, Col: 0, Orientation: OrientationHorizontal},  // (9,0)..(9,1)
	}
}

func TestValidatePlacements(t *testing.T) {
	t.Run("valid 5-ship fleet", func(t *testing.T) {
		b := NewBoard()
		if err := b.SetShips(validSampleFleet()); err != nil {
			t.Fatalf("expected valid fleet, got error: %v", err)
		}
		if !b.HasFleet() {
			t.Fatalf("expected HasFleet() to be true")
		}
	})

	t.Run("Allows adjacent touching ships without overlap", func(t *testing.T) {
		fleet := []ShipPlacement{
			{ID: "carrier", Row: 0, Col: 0, Orientation: OrientationHorizontal},
			{ID: "battleship", Row: 1, Col: 0, Orientation: OrientationHorizontal},
			{ID: "cruiser", Row: 2, Col: 0, Orientation: OrientationHorizontal},
			{ID: "submarine", Row: 3, Col: 0, Orientation: OrientationHorizontal},
			{ID: "destroyer", Row: 4, Col: 0, Orientation: OrientationHorizontal},
		}
		b := NewBoard()
		if err := b.SetShips(fleet); err != nil {
			t.Fatalf("expected touching ships to be valid, got: %v", err)
		}
	})

	t.Run("rejects wrong ship count", func(t *testing.T) {
		fleet := validSampleFleet()[:4]
		_, _, err := ValidatePlacements(fleet)
		if !errors.Is(err, ErrInvalidShipCount) {
			t.Fatalf("expected ErrInvalidShipCount, got %v", err)
		}
	})

	t.Run("rejects out of bounds horizontal and vertical", func(t *testing.T) {
		fleetH := validSampleFleet()
		fleetH[0] = ShipPlacement{ID: "carrier", Row: 0, Col: 6, Orientation: OrientationHorizontal} // 6..10
		if _, _, err := ValidatePlacements(fleetH); !errors.Is(err, ErrShipOutOfBounds) {
			t.Fatalf("expected ErrShipOutOfBounds for horizontal overflow, got %v", err)
		}

		fleetV := validSampleFleet()
		fleetV[1] = ShipPlacement{ID: "battleship", Row: 7, Col: 1, Orientation: OrientationVertical} // 7..10
		if _, _, err := ValidatePlacements(fleetV); !errors.Is(err, ErrShipOutOfBounds) {
			t.Fatalf("expected ErrShipOutOfBounds for vertical overflow, got %v", err)
		}
	})

	t.Run("rejects overlapping ships", func(t *testing.T) {
		fleet := validSampleFleet()
		// Overlap cruiser with battleship at (4,1)
		fleet[2] = ShipPlacement{ID: "cruiser", Row: 4, Col: 0, Orientation: OrientationHorizontal} // (4,0),(4,1),(4,2)
		if _, _, err := ValidatePlacements(fleet); !errors.Is(err, ErrShipOverlap) {
			t.Fatalf("expected ErrShipOverlap, got %v", err)
		}
	})

	t.Run("rejects duplicate ship IDs and invalid orientations", func(t *testing.T) {
		dup := validSampleFleet()
		dup[4].ID = "carrier"
		if _, _, err := ValidatePlacements(dup); !errors.Is(err, ErrDuplicateShipID) {
			t.Fatalf("expected ErrDuplicateShipID, got %v", err)
		}

		badOrient := validSampleFleet()
		badOrient[0].Orientation = "DIAGONAL"
		if _, _, err := ValidatePlacements(badOrient); !errors.Is(err, ErrInvalidOrientation) {
			t.Fatalf("expected ErrInvalidOrientation, got %v", err)
		}
	})
}

func TestRandomPlacements500Iterations(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	for i := 0; i < 500; i++ {
		placements := RandomPlacements(rng)
		b := NewBoard()
		if err := b.SetShips(placements); err != nil {
			t.Fatalf("iteration %d generated invalid random fleet: %v", i, err)
		}
	}
}

func TestReceiveShotAndHiddenView(t *testing.T) {
	b := NewBoard()
	if err := b.SetShips(validSampleFleet()); err != nil {
		t.Fatalf("setup failed: %v", err)
	}

	// 1. Out of bounds shot
	if _, err := b.ReceiveShot(-1, 0); !errors.Is(err, ErrInvalidShotCoordinate) {
		t.Fatalf("expected ErrInvalidShotCoordinate, got %v", err)
	}
	if _, err := b.ReceiveShot(0, 10); !errors.Is(err, ErrInvalidShotCoordinate) {
		t.Fatalf("expected ErrInvalidShotCoordinate, got %v", err)
	}

	// 2. Miss shot
	miss, err := b.ReceiveShot(0, 9)
	if err != nil {
		t.Fatalf("unexpected error on miss: %v", err)
	}
	if miss.Result != ShotMiss || miss.SunkShip != nil || miss.AllSunk {
		t.Fatalf("unexpected miss outcome: %+v", miss)
	}

	// 3. Duplicate shot rejected
	if _, err := b.ReceiveShot(0, 9); !errors.Is(err, ErrCoordinateAlreadyFired) {
		t.Fatalf("expected ErrCoordinateAlreadyFired, got %v", err)
	}

	// 4. Hit then sink Destroyer at (9,0)..(9,1)
	hit, err := b.ReceiveShot(9, 0)
	if err != nil || hit.Result != ShotHit || hit.SunkShip != nil {
		t.Fatalf("expected HIT on destroyer first cell, got %+v (err=%v)", hit, err)
	}

	// Verify OpponentView while playing NEVER exposes un-sunk ships
	oppPlaying := b.OpponentView(false)
	if len(oppPlaying.RevealedShips) != 0 {
		t.Fatalf("security violation: OpponentView(false) exposed RevealedShips: %+v", oppPlaying.RevealedShips)
	}
	if len(oppPlaying.SunkShips) != 0 || oppPlaying.ShipsRemaining != 5 {
		t.Fatalf("expected 0 sunk ships and 5 remaining, got %+v", oppPlaying)
	}

	sink, err := b.ReceiveShot(9, 1)
	if err != nil || sink.Result != ShotSunk || sink.SunkShip == nil || sink.SunkShip.ID != "destroyer" {
		t.Fatalf("expected SUNK destroyer, got %+v (err=%v)", sink, err)
	}

	oppAfterSink := b.OpponentView(false)
	if oppAfterSink.Shots[9][0] != ShotSunk || oppAfterSink.Shots[9][1] != ShotSunk {
		t.Fatalf("expected both destroyer cells upgraded to SUNK, got %v, %v", oppAfterSink.Shots[9][0], oppAfterSink.Shots[9][1])
	}
	if len(oppAfterSink.SunkShips) != 1 || oppAfterSink.ShipsRemaining != 4 {
		t.Fatalf("expected 1 sunk ship and 4 remaining, got %+v", oppAfterSink)
	}

	// 5. Sink remaining 4 ships (15 cells) and verify AllSunk victory
	for _, pl := range validSampleFleet() {
		if pl.ID == "destroyer" {
			continue
		}
		spec, _ := GetShipSpec(pl.ID)
		cells, _ := ComputeShipCells(pl.Row, pl.Col, spec.Size, pl.Orientation)
		for _, cell := range cells {
			if _, err := b.ReceiveShot(cell.Row, cell.Col); err != nil {
				t.Fatalf("unexpected shot error at (%d,%d): %v", cell.Row, cell.Col, err)
			}
		}
	}

	if !b.AllSunk() {
		t.Fatalf("expected AllSunk() == true after all 17 ship cells hit")
	}

	oppFinished := b.OpponentView(true)
	if len(oppFinished.RevealedShips) != 5 {
		t.Fatalf("expected 5 RevealedShips when revealAll=true, got %d", len(oppFinished.RevealedShips))
	}
}
