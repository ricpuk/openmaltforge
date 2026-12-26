package server

import (
	"net/http/httptest"
	"openmaltforge/web"
	"strings"
	"testing"
	"time"
)

func TestBrowserLinksAndRevision(t *testing.T) {
	s, err := Open(t.TempDir(), web.FS)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	handler := s.Handler()
	call := func(method, path, data string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "http://localhost"+path, strings.NewReader(data))
		r.Header.Set("X-OpenMaltForge", "1")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	for _, path := range []string{"/designer", "/batches", "/batches/b42/my-ale", "/batches/b42/sheet", "/recipes/r1", "/settings", "/equipment", "/partigyle/b42", "/brewing/2026-01-01/parti-gyle", "/tools/mash"} {
		w := call("GET", path, "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), `src="/js/navigation.js`) {
			t.Errorf("missing shell at %s (%d)", path, w.Code)
		}
	}
	for _, path := range []string{"/api/no-such-operation", "/js/missing.js", "/not-a-route"} {
		if w := call("GET", path, ""); w.Code != 404 {
			t.Errorf("%s returned %d", path, w.Code)
		}
	}
	if w := call("GET", "/js/freshness.js", ""); w.Code != 200 || !strings.Contains(w.Body.String(), "brewFreshness") {
		t.Fatal("missing freshness check")
	}
	const key = "X-OpenMaltForge-Revision"
	old := call("GET", "/api/etat", "").Header().Get(key)
	time.Sleep(3 * time.Millisecond)
	saved := call("PUT", "/api/etat", etat)
	newer := saved.Header().Get(key)
	if saved.Code != 204 || old == "" || newer == "" || old == newer {
		t.Fatalf("save %d, revisions %s and %s", saved.Code, old, newer)
	}
	check := call("HEAD", "/api/etat", "")
	if check.Code != 200 || check.Body.Len() != 0 || check.Header().Get(key) != newer || check.Header().Get("X-OpenMaltForge-Build") == "" || check.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("wrong HEAD response")
	}
}
