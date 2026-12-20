FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund
COPY index.html vite.config.js tsconfig.json ./
COPY src/ src/
RUN npm run build

FROM nginx:alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

FROM runtime AS local
RUN echo 'listen 80;' > /etc/nginx/transport.conf

FROM runtime AS production
COPY nginx.https.conf /etc/nginx/transport.conf
