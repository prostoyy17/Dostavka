# syntax=docker/dockerfile:1
FROM node:24-alpine AS api
WORKDIR /app
RUN --mount=type=bind,target=/src \
    mkdir -p server data js /var/lib/mayr && \
    cp -R /src/server/vps /src/server/checkout server/ && \
    cp /src/data/catalog.js /src/data/photos.js data/ && cp /src/js/config.js js/ && \
    chmod -R a+rX server data js && chown node:node /var/lib/mayr
USER node
CMD ["node","server/vps/app.mjs"]

FROM caddy:2-alpine AS web
ARG STORE_HOST
RUN --mount=type=bind,target=/src \
    cp /src/deploy/Caddyfile /etc/caddy/Caddyfile && \
    cp -R /src/index.html /src/manifest.webmanifest /src/favicon.ico /src/css /src/js /src/assets /src/data /srv/ && \
    sed -i "s|https://prostoyy17.github.io/Dostavka/|https://${STORE_HOST}/|g" /srv/index.html && \
    printf "%s\n" "window.MAYR_DEPLOYMENT = {vps:true, api:'/api'};" >/srv/js/deployment.js
