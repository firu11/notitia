.PHONY: build test types dev

build:
	cd frontend && npm ci && npm run build
	cd backend && go build -o ./bin/notitia ./cmd/notitia

test: build
	cd backend && go test -race ./...

types:
	cd backend && go tool tygo generate

# Vite serves the frontend with hot reload and proxies /api to Go
dev:
	trap 'kill 0' INT TERM EXIT; \
	(cd backend && NOTITIA_PRODUCTION=false NOTITIA_DATA_DIR=../data NOTITIA_WEB_DIR=../frontend/dist NOTITIA_SECURE_COOKIE=false go run ./cmd/notitia) & \
	cd frontend && npm run dev
