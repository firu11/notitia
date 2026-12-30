# build the frontend
FROM --platform=$BUILDPLATFORM node:24-alpine AS frontend
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# cross-compile a static Go binary for the target platform
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS backend
ARG TARGETOS
ARG TARGETARCH
WORKDIR /app
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o notitia ./cmd/notitia

# runtime: config defaults expect /data and /web
FROM alpine:3.23
# git backs up the notes when the volume is a git repository
RUN apk add --no-cache git
COPY --from=backend /app/notitia /usr/local/bin/notitia
COPY --from=frontend /app/dist /web
# notes on the volume belong to an ordinary user, not root
RUN install -d -o 1000 -g 1000 /data
USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["notitia"]
