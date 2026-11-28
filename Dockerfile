FROM node:24-alpine AS frontend
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-alpine AS backend
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
COPY web/embed.go web/embed.go
COPY --from=frontend /app/web/dist web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /notes ./cmd/notes

FROM alpine:3.23
RUN addgroup -g 10001 notes && adduser -D -u 10001 -G notes notes && mkdir /data && chown notes:notes /data
COPY --from=backend /notes /usr/local/bin/notes
USER notes
ENV NOTES_DATA_DIR=/data NOTES_PRODUCTION=true
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["notes"]
