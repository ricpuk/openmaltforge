package store

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPartiGyleRoundTrip(t *testing.T) {
	d := newDB(t)
	records := `[{"id":"a","recipe":{"bid":"a","pgLink":{"self":"a","side":"A","other":"b"},"pgDay":{"kettles":[{"rate":3},{"rate":2}],"rests":[[65,45,68,66]],"journal":"First rest"},"real":{"d_ferm":"1.050"}}},{"id":"b","recipe":{"bid":"b","pgLink":{"self":"b","side":"B","other":"a"},"real":{"d_ferm":"1.040"}}}]`
	state := []byte(strings.Replace(sample, `"brassins":[]`, `"brassins":`+records, 1))
	for range 2 {
		if err := Save(d, state); err != nil {
			t.Fatal(err)
		}
		var err error
		state, err = Load(d)
		if err != nil {
			t.Fatal(err)
		}
		var got struct{ Brassins json.RawMessage }
		if err = json.Unmarshal(state, &got); err != nil {
			t.Fatal(err)
		}
		if string(got.Brassins) != records {
			t.Fatalf("paired batch data changed: %s", got.Brassins)
		}
	}
}
