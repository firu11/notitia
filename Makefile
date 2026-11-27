.PHONY: build test types dev

build:
	cd web && npm ci && npm run build
	go build -o notes ./cmd/notes

test: build
	go test -race ./...
	cd web && npm test

types:
	go tool tygo generate

dev:
	NOTES_SECURE_COOKIE=false go run ./cmd/notes
