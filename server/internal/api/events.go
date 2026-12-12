package api

import "sync"

// Broker tells open event streams that a session received spans. It lives in
// this process, which is right for one instance (docs/adr/0007).
type Broker struct {
	mu   sync.Mutex
	subs map[string]map[chan []string]struct{}
}

func NewBroker() *Broker { return &Broker{subs: map[string]map[chan []string]struct{}{}} }

func (b *Broker) Subscribe(session string) (chan []string, func()) {
	ch := make(chan []string, 8)
	b.mu.Lock()
	if b.subs[session] == nil {
		b.subs[session] = map[chan []string]struct{}{}
	}
	b.subs[session][ch] = struct{}{}
	b.mu.Unlock()
	return ch, func() {
		b.mu.Lock()
		delete(b.subs[session], ch)
		if len(b.subs[session]) == 0 {
			delete(b.subs, session)
		}
		b.mu.Unlock()
	}
}

func (b *Broker) Count(session string) int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.subs[session])
}

// Publish never blocks: a stream that is not keeping up misses an update and
// catches up on the next one, because every update makes the page reload the list.
func (b *Broker) Publish(session string, traceIDs []string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for ch := range b.subs[session] {
		select {
		case ch <- traceIDs:
		default:
		}
	}
}
