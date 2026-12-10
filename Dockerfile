FROM node:22.23.3-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY web/package.json web/package-lock.json ./web/
RUN npm ci && npm --prefix web ci
COPY . .
RUN npm run build && BROWSERARENA_RESULTS_DIR=/app/results npm --prefix web run build && mv results seed-results
ENV NODE_ENV=production
ENV BENCHMARK=hello-browser RUNS=100 PROVIDER="" CONCURRENCY=1
EXPOSE 3000
CMD ["sh", "scripts/start-service.sh"]
