package server

import (
	"io"
	"net/http"
	"sync"
	"time"
)

// hub fans a page change out to devices that are online.
type hub struct {
	mu   sync.Mutex
	subs map[chan struct{}]struct{}
}

func (h *hub) subscribe() chan struct{} {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.subs == nil {
		h.subs = map[chan struct{}]struct{}{}
	}
	ch := make(chan struct{}, 1)
	h.subs[ch] = struct{}{}
	return ch
}

func (h *hub) unsubscribe(ch chan struct{}) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.subs, ch)
}

// publish wakes every listener; a busy one keeps a single pending signal.
func (h *hub) publish() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

// events streams a signal when a page is saved or deleted.
func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	ctrl := http.NewResponseController(w)
	ch := s.hub.subscribe()
	defer s.hub.unsubscribe(ch)
	// a comment flushes the headers so the browser marks the stream open
	if _, err := io.WriteString(w, ": ok\n\n"); err != nil {
		return
	}
	if err := ctrl.Flush(); err != nil {
		return
	}
	// proxies drop idle streams; a comment keeps this one alive
	ping := time.NewTicker(15 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ch:
			if _, err := io.WriteString(w, "data: changed\n\n"); err != nil {
				return
			}
			if err := ctrl.Flush(); err != nil {
				return
			}
		case <-ping.C:
			if _, err := io.WriteString(w, ": ping\n\n"); err != nil {
				return
			}
			if err := ctrl.Flush(); err != nil {
				return
			}
		}
	}
}
