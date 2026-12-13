# syntax=docker/dockerfile:1
# Image de l'interface : application Angular servie par nginx, qui relaie /api vers l'API.
#
#   docker build -f docker/web.Dockerfile -t partition-web .

# --- Construction ------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npx ng build --configuration production
# La CSP de nginx (script-src 'self') bloque le script intégré qui activerait une feuille de
# styles chargée en media="print" : la page s'afficherait sans styles. D'où
# « inlineCritical: false » dans angular.json, vérifié ici.
RUN if grep -q 'media="print"' dist/web/browser/index.html; then \
      echo "index.html charge ses styles en media=print : bloqué par la CSP" >&2; exit 1; \
    fi

# --- Service -----------------------------------------------------------------------------
# Variante « unprivileged » : écoute sur 8080 et tourne sous n'importe quel UID.
FROM nginxinc/nginx-unprivileged:1.30-alpine AS web
COPY docker/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/web/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /src/dist/web/browser /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/sante || exit 1
