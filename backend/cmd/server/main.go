package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"battleships/backend/internal/room"
	"battleships/backend/internal/ws"
)

func spaFileHandler(staticDir string) http.Handler {
	fs := http.FileServer(http.Dir(staticDir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cleanPath := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
		fullPath := filepath.Join(staticDir, cleanPath)
		if info, err := os.Stat(fullPath); err == nil && !info.IsDir() {
			fs.ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
	})
}

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func main() {
	portFlag := flag.String("port", envOrDefault("PORT", "8080"), "HTTP listen port")
	originsFlag := flag.String("origins", envOrDefault("ALLOWED_ORIGINS", "*"), "Comma-separated allowed WebSocket origins")
	staticFlag := flag.String("static", envOrDefault("STATIC_DIR", ""), "Optional directory of built frontend SPA assets")
	flag.Parse()

	cfg := room.DefaultConfig()
	mgr := room.NewManager(cfg)
	wsHandler := ws.NewHandler(mgr, *originsFlag)

	mux := http.NewServeMux()
	wsHandler.RegisterRoutes(mux)
	if *staticFlag != "" {
		log.Printf("[battleships-server] serving SPA static assets from %s", *staticFlag)
		mux.Handle("/", spaFileHandler(*staticFlag))
	}

	srv := &http.Server{
		Addr:              ":" + *portFlag,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("[battleships-server] listening on :%s", *portFlag)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("[battleships-server] shutting down...")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	mgr.Shutdown()
}
