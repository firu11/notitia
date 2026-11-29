.PHONY: build test types dev

build:
	cd frontend && npm ci && npm run build
	cd backend && go build -o ./bin/notes ./cmd/notes

test: build
	cd backend && go test -race ./...

types:
	cd backend && go tool tygo generate

# Vite serves the frontend with hot reload and proxies /api to Go
dev:
	trap 'kill 0' INT TERM EXIT; \
	(cd backend && NOTES_PRODUCTION=false NOTES_DATA_DIR=../data NOTES_WEB_DIR=../frontend/dist NOTES_SECURE_COOKIE=false go run ./cmd/notes) & \
	cd frontend && npm run dev
