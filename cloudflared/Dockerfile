FROM cloudflare/cloudflared:2026.12.2@sha256:1984c699f48667554b8249e4f4953bf3d217ec20a9f6974a3770fb79712087e4 AS upstream

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
COPY --from=upstream /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ENV NO_AUTOUPDATE=true
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/cloudflared"]
CMD ["version"]
