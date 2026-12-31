# Guess What - Project Summary

## Project Overview
Guess What is a web drawing party game for 2-4 players with three main modes:
1. **Puzzle (điệp tranh)**: Players draw pieces of the same picture in 40 seconds without seeing others' work
2. **Guess (vẽ & đoán)**: One player draws while others guess the word
3. **Escape (thoát nạn)**: Chain of challenges where failure costs lives

## Architecture Diagram

```
+----------------+       +------------------+       +------------------+
|   Frontend     | <---> |   Web Server     | <---> |   Database       |
| (web/ directory)|       | (server/index.js) |       | (data/game.sqlite)|
+----------------+       +------------------+       +------------------+
      |                         |                         |
      | HTTP/WS                 | HTTP/WS                 | SQL queries
      |                         |                         |
+----------------+       +------------------+       +------------------+
|  Themes (a,b,c)|       |  Mode Handlers   |       |  Game State      |
|  (CSS files)   |       |  (party.js,     |       |  (pieces, rooms) |
|  Pages (mode)  |       |  guess.js,     |       |  (stored in DB)  |
+----------------+       |  escape.js)    |       +------------------+
      |                 +------------------+
      |                         |
      |                         |
+----------------+       +------------------+
|   Build Tools  |       |   Deployment     |
| (scripts/)     |       | (Docker, Render) |
+----------------+       +------------------+
      |                         |
      |                         |
+----------------+       +------------------+
| GitHub Pages   |       | Render Service   |
| (dist/)        |       | (guess-what)     |
+----------------+       +------------------+

```

## Update Gateways

1. **GitHub Push** (Pages):
   - Commit to `feat/draw-game/base` branch
   - GitHub Actions workflow:
     1. Tests static build
     2. Runs `scripts/build-pages.js dist`
     3. Uploads `dist/` to GitHub Pages
   - Only affects single-player mode (no server connection)

2. **Render Manual Deploy**:
   - Service `guess-what` runs Docker container
   - User must manually click "Manual Deploy" in Render UI
   - Updates Docker image and restarts service
   - Database persists via `/data` volume

3. **Local Development**:
   - Run `npm start` for local server (http://localhost:3000)
   - Changes reflect immediately
   - Use `DB_PATH` env var for database location

## Packaging

1. **Docker**:
   - Built from `node:24-slim`
   - Copies server, shared, web, data, scripts
   - Sets up `/data` volume for database persistence
   - Runs as non-root user `node`
   - Exposes port 3000

2. **GitHub Pages**:
   - Single-player mode packaged as static files in `dist/`
   - Built by `scripts/build-pages.js`
   - Deployed via GitHub Actions workflow
   - Only `dist/` is published

3. **Render**:
   - Uses Docker image built from same Dockerfile
   - Free tier with sleep when idle
   - Requires manual "Manual Deploy" to update
   - Database persists in `/data` volume

## Key Notes

- **Database**: Must be persisted (Docker volume or local file)
- **Public Origin**: Required for HTTPS and proper client connections
- **TRUST_PROXY**: Only enable when behind a trusted reverse proxy
- **Protocol Version**: Server runs protocol 5, clients must support it
- **GitHub Pages**: Only supports single-player mode (no server connection)
- **Render**: Must manually deploy after code changes to update server