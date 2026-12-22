package main

import (
	"context"
	"encoding/json"
	"log"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/stdlib"
)

// A Run's events: the worker appends them to arena_run_events, and the sockets
// read them from there. A notification only says that there is something to
// read, so a lost one delays a message and loses nothing. With Postgres it is a
// NOTIFY, so the worker may be another process; with SQLite it stays in this
// one, and the sockets' own ticker covers the rest.

const (
	arenaEventStage  = "stage"
	arenaEventLog    = "log"
	arenaEventCheck  = "check"
	arenaEventResult = "result"

	arenaNotifyChannel = "arena_run"
)

type arenaRunEvent struct {
	Seq  int             `json:"seq"`
	Type string          `json:"type"`
	Data json.RawMessage `json:"data"`
}

var (
	arenaSubsMu sync.Mutex
	// arenaSubs holds who is waiting for news of a run. "" is the queue.
	arenaSubs = map[string]map[chan struct{}]bool{}
)

func arenaSubscribe(runID string) (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	arenaSubsMu.Lock()
	defer arenaSubsMu.Unlock()
	if arenaSubs[runID] == nil {
		arenaSubs[runID] = map[chan struct{}]bool{}
	}
	arenaSubs[runID][ch] = true
	return ch, func() {
		arenaSubsMu.Lock()
		defer arenaSubsMu.Unlock()
		delete(arenaSubs[runID], ch)
		if len(arenaSubs[runID]) == 0 {
			delete(arenaSubs, runID)
		}
	}
}

func arenaWake(runID string) {
	arenaSubsMu.Lock()
	defer arenaSubsMu.Unlock()
	for ch := range arenaSubs[runID] {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

// arenaNotify tells every process that a run, or with "" the queue, has news.
func arenaNotify(runID string) {
	if db.backend != "postgres" {
		arenaWake(runID)
		return
	}
	if _, err := db.Exec("SELECT pg_notify('"+arenaNotifyChannel+"', ?)", runID); err != nil {
		log.Printf("[ARENA] notify: %v", err)
		arenaWake(runID)
	}
}

// arenaListen relays Postgres notifications to this process's subscribers until
// ctx ends. It holds one connection of the pool.
func arenaListen(ctx context.Context) {
	if db.backend != "postgres" {
		return
	}
	for ctx.Err() == nil {
		err := func() error {
			conn, err := db.DB.Conn(ctx)
			if err != nil {
				return err
			}
			defer conn.Close()
			return conn.Raw(func(driverConn any) error {
				pg := driverConn.(*stdlib.Conn).Conn()
				if _, err := pg.Exec(ctx, "LISTEN "+arenaNotifyChannel); err != nil {
					return err
				}
				for {
					n, err := pg.WaitForNotification(ctx)
					if err != nil {
						return err
					}
					arenaWake(n.Payload)
				}
			})
		}()
		if ctx.Err() == nil {
			log.Printf("[ARENA] listening for run events: %v", err)
			time.Sleep(2 * time.Second)
		}
	}
}

// arenaAppendMu keeps one process from numbering two events at once: a run's
// stages and its log lines come from different goroutines.
var arenaAppendMu sync.Mutex

// appendArenaEvent adds the run's next event. Only the process that claimed the
// run writes to it.
func appendArenaEvent(runID, kind string, data any) {
	arenaAppendMu.Lock()
	defer arenaAppendMu.Unlock()
	raw, err := json.Marshal(data)
	if err == nil {
		_, err = db.Exec(`INSERT INTO arena_run_events (run_id, seq, type, payload_json, created_at)
			SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ? FROM arena_run_events WHERE run_id = ?`,
			runID, kind, string(raw), arenaStamp(arenaNow()), runID)
	}
	if err != nil {
		log.Printf("[ARENA] run %s: add %s event: %v", runID, kind, err)
		return
	}
	arenaNotify(runID)
}

func arenaEventsAfter(runID string, after int) ([]arenaRunEvent, error) {
	rows, err := db.Query("SELECT seq, type, payload_json FROM arena_run_events WHERE run_id = ? AND seq > ? ORDER BY seq LIMIT 500", runID, after)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []arenaRunEvent{}
	for rows.Next() {
		var e arenaRunEvent
		var data string
		if err := rows.Scan(&e.Seq, &e.Type, &data); err != nil {
			return nil, err
		}
		e.Data = json.RawMessage(data)
		events = append(events, e)
	}
	return events, rows.Err()
}
