# Guess What - Architecture Overview

## Core Components

### 1. Server Layer
- **Main Entry**: `server/index.js` (Node.js)
  - Creates HTTP server (port 3000)
  - Handles WebSocket upgrades (WS on `/ws`)
  - Manages game state through `hub.js`
  - Persistent storage via `store.js` (SQLite at `data/game.sqlite`)
- **Key Modules**:
  - `party.js`: Matchmaking and party management (shared across all modes)
  - `http.js`: HTTP request handling
  - `hub.js`: WebSocket hub for real-time communication
  - `limits.js`: Connection limits and rate limiting
  - `store.js`: Database operations (SQLite)

### 2. Protocol Layer
- **Protocol Version**: 5 (defined in `shared/config.js`)
- **Messages**: Piece removal, room creation, matchmaking, game state updates
- **Modes**:
  - `puzzle`: Drawing party (2-4 players, 40s per piece)
  - `guess`: Draw & guess (1 drawer, 2-8 guessers)
  - `escape`: Close Call (chain of challenges, 3 lives)

### 3. Frontend Layer
- **Web Directory**: `web/`
  - **Themes**: `web/themes/a.css`, `b.css`, `c.css` (Blinds Up, Paste Crew, Clack)
  - **Pages**: `web/pages/` (mode-specific UI)
  - **Components**: `web/net.js` (WebSocket client), `web/chat.js`, `web/people.js`
  - **Assets**: `web/assets/` (SVG, images, CSS)

### 4. Build & Deployment
- **Docker**: `Dockerfile`
  - Builds Node 24 image
  - Copies server, shared, web, data, scripts
  - Sets up `/data` volume for database persistence
  - Runs as non-root user `node`
- **Render**: `render.yaml`
  - Deploys Docker container
  - Free tier, sleeps when idle
  - Requires manual "Manual Deploy" to update
- **GitHub Pages**: `scripts/build-pages.js`
  - Builds single-player static version
  - Deployed via GitHub Actions workflow (`.github/workflows/static.yml`)
  - Only `dist/` folder is published

## Update Gateways

1. **GitHub Push** (Pages):
   - Commit changes to `feat/draw-game/base` branch
   - GitHub Actions workflow automatically:
     1. Tests static build
     2. Runs `scripts/build-pages.js dist`
     3. Uploads `dist/` as artifact
     4. Deploys to GitHub Pages

2. **Render Manual Deploy**:
   - Service `guess-what` runs Docker container
   - User must manually click "Manual Deploy" in Render UI
   - Updates Docker image and restarts service
   - Database persists via `/data` volume

3. **Local Development**:
   - Run `npm start` locally
   - Changes reflected immediately on http://localhost:3000
   - Use `DB_PATH` env var for custom database location

## Packaging

1. **Docker Image**:
   - Built from `node:24-slim`
   - Copies all server, shared, web, data files
   - Sets up `/data` volume for database persistence
   - Runs as non-root user `node`
   - Exposes port 3000

2. **GitHub Pages**:
   - Single-player mode packaged as static files in `dist/`
   - Built by `scripts/build-pages.js`
   - Deployed via GitHub Actions workflow
   - Only `dist/` is published to GitHub Pages

3. **Render**:
   - Uses Docker image built from same Dockerfile
   - Free tier with sleep when idle
   - Requires manual "Manual Deploy" to update
   - Database persists in `/data` volume

## Key Flow

1. **User Access**:
   - Local: http://localhost:3000
   - Render: https://guess-what-rcbu.onrender.com
   - GitHub Pages: https://heizdoobert.github.io/Art_game/

2. **Game Flow**:
   - Players join via matchmaking (party.js)
   - Server manages game state through hub
   - Real-time updates via WebSocket
   - Results stored in SQLite database

## Critical Notes

- **Database**: Must be persisted (Docker volume or local file)
- **Public Origin**: Required for HTTPS and proper client connections
- **TRUST_PROXY**: Only enable when behind a trusted reverse proxy
- **Protocol Version**: Server runs protocol 5, clients must support it
- **GitHub Pages**: Only supports single-player mode (no server connection)
- **Render**: Must manually deploy after code changes to update server