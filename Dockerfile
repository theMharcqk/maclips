FROM node:22-slim

# Install ffmpeg, python3, and certificates
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    curl \
    python3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci

# Copy source code
COPY . .

# Build frontend UI
RUN npm run build

# Create persistent data directories
RUN mkdir -p /app/data/media /app/data/exports /app/data/cache /app/data/projects /app/data/bin

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
EXPOSE 8787

CMD ["node", "./node_modules/tsx/dist/cli.mjs", "server/index.ts", "--live"]
