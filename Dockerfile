FROM node:24-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.26-alpine AS backend
WORKDIR /app/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /notes ./cmd/notes

FROM alpine:3.23
RUN addgroup -g 10001 notes && adduser -D -u 10001 -G notes notes && mkdir /data && chown notes:notes /data
COPY --from=backend /notes /usr/local/bin/notes
COPY --from=frontend /app/frontend/dist /web
USER notes
ENV NOTES_DATA_DIR=/data NOTES_WEB_DIR=/web NOTES_PRODUCTION=true
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["notes"]
