# syntax=docker/dockerfile:1
#
# Self-hosted single-container Rastrata: the accounting engine, web app, SQLite storage,
# automated backups, and the rastrata CLI in one image.
#
#   docker compose up -d
#
# Required environment variables (non-loopback mode):
#   RASTRATA_PASSWORD         Browser sign-in password (at least 12 characters), or
#   RASTRATA_PASSWORD_FILE    Absolute path to a mounted Docker Secret file
#
# Optional environment variables:
#   RASTRATA_PUBLIC_ORIGIN    Public URL behind your reverse proxy (e.g. https://books.example.com)
#   RASTRATA_ALLOWED_HOSTS    Comma-separated extra Host names
#   PORT / RASTRATA_API_PORT  Listening port (default: 7278; respects PaaS $PORT automatically)
#   RASTRATA_DATA_DIR         Persistent volume mount path (default: /data)

ARG BUN_IMAGE=docker.io/oven/bun:1.4.4
ARG GO_IMAGE=docker.io/library/golang:1.27.3-bookworm
ARG RUNTIME_IMAGE=docker.io/library/debian:bookworm-slim

# ---- 1. Cross-compile rastrata-service (with embedded web app) without QEMU ----
FROM --platform=$BUILDPLATFORM ${BUN_IMAGE} AS service-builder
ARG TARGETARCH
ARG VERSION=
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --filter '@rastrata/api' --filter '@rastrata/web'
RUN set -eux; \
    case "${TARGETARCH}" in \
      amd64) BUN_TARGET="bun-linux-x64" ;; \
      arm64) BUN_TARGET="bun-linux-arm64" ;; \
      *) echo "Unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    mkdir -p /out; \
    bun apps/api/tooling/build-service.ts \
      --target "${BUN_TARGET}" \
      ${VERSION:+--version "${VERSION}"} \
      --out /out/rastrata-service

# ---- 2. Cross-compile the MIT rastrata CLI without QEMU ----
FROM --platform=$BUILDPLATFORM ${GO_IMAGE} AS cli-builder
ARG TARGETARCH
ARG VERSION=0.0.0
ARG REVISION=unknown
WORKDIR /repo/apps/terminal
COPY apps/terminal/go.mod apps/terminal/go.sum ./
RUN go mod download
COPY apps/terminal/ ./
RUN set -eux; \
    mkdir -p /out; \
    GO_MODULE="github.com/Gant-Street/rastrata/apps/terminal"; \
    CGO_ENABLED=0 GOOS=linux GOARCH="${TARGETARCH}" GOTOOLCHAIN=local \
      go build -trimpath \
        -ldflags "-s -w -X ${GO_MODULE}/internal/buildinfo.Version=${VERSION} -X ${GO_MODULE}/internal/buildinfo.Channel=container -X ${GO_MODULE}/internal/buildinfo.Edition=whole -X ${GO_MODULE}/internal/buildinfo.Commit=${REVISION}" \
        -o /out/rastrata ./cmd/rastrata

# ---- 3. Minimal runtime image ----
FROM ${RUNTIME_IMAGE}
ARG VERSION=0.0.0
ARG REVISION=unknown
ARG CREATED=

LABEL org.opencontainers.image.title="Rastrata" \
      org.opencontainers.image.description="Open-source double-entry accounting for small businesses, built for AI agents." \
      org.opencontainers.image.url="https://rastrata.com" \
      org.opencontainers.image.documentation="https://rastrata.com/help/self-hosting/" \
      org.opencontainers.image.source="https://github.com/Gant-Street/rastrata" \
      org.opencontainers.image.vendor="Gant Street LLC" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.created="${CREATED}"

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates gosu tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 1000 rastrata \
 && useradd --uid 1000 --gid 1000 --home-dir /data --shell /usr/sbin/nologin rastrata \
 && mkdir -p /data \
 && chown 1000:1000 /data \
 && chmod 700 /data

COPY --from=service-builder /out/rastrata-service /usr/local/bin/rastrata-service
COPY --from=cli-builder /out/rastrata /usr/local/bin/rastrata
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/rastrata-service /usr/local/bin/rastrata /usr/local/bin/docker-entrypoint.sh

# Leave RASTRATA_API_PORT unset so PaaS providers injecting $PORT (Railway, Render) work automatically;
# otherwise rastrata-service defaults to port 7278.
ENV RASTRATA_BIND=0.0.0.0 \
    RASTRATA_DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 7278

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["/usr/local/bin/rastrata-service", "healthcheck"]

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["/usr/local/bin/rastrata-service", "serve"]
