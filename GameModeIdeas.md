# 3 New Game Mode Ideas for Guess What

Based on the existing codebase analysis (protocol v5, canvas rendering, stroke ops, SQLite storage, matchmaking system), here are 3 new game mode ideas that can be developed within 2-3 weeks:

## 1. Relay Rush
**Brief name and description**: A turn-based relay drawing mode where 2-4 players take sequential turns adding to a drawing within strict time limits.

**Core gameplay loop**: 
- Players join a room and are assigned sequential turn order
- Each player gets 30 seconds to add strokes to the drawing
- After time expires, the turn automatically passes to the next player
- Drawing evolves through 4 rounds (one contribution per player)
- Points awarded based on drawing quality, completion, and collaborative scoring

**Required new shared/ code (minimum)**:
- Relay turn management logic in `party.js` (turn tracking, auto-pass)
- Extended `draw.js` to support relay state (current turn, time remaining)
- New scoring system in `guess.js` or new `relay.js` file

**Required new web/ code (minimum)**:
- UI indicators showing current turn and time remaining
- Visual cues for turn passing between players
- Relay-specific chat or status panel

**How it integrates with existing matchmaking/party system**:
- Uses existing `createRoom` and `createParty` functions
- Adds relay-specific state machine to party room
- Leverages existing matchmaking queues and room codes

**One key differentiator from existing modes**:
- Simultaneous drawing in puzzle/guess modes vs strict turn-based relay in Relay Rush
- Players cannot see others' contributions until their turn passes

## 2. Canvas Capture
**Brief name and description**: A competitive mode where players draw strokes to claim colored territories on the canvas.

**Core gameplay loop**:
- Canvas is divided into colored territories (using existing palette system)
- Players draw strokes to claim territory for their team/color
- Score calculated based on area controlled at the end
- Players can challenge or defend claimed territories
- Time-limited rounds with scoring at the end

**Required new shared/ code (minimum)**:
- Territory claiming logic in `ops.js` or new `capture.js`
- Scoring system in `guess.js` or new `capture.js`
- Extended layout system to support territory definitions

**Required new web/ code (minimum)**:
- Color-coded territory indicators on canvas
- Visual feedback when claiming territory
- Scoreboard showing area control per player

**How it integrates with existing matchmaking/party system**:
- Uses existing `createRoom` with custom game mode
- Leverages existing color palette and stroke operations
- Integrates with existing matchmaking and room creation

**One key differentiator from existing modes**:
- Collaborative piece joining in puzzle mode vs competitive territory claiming in Canvas Capture
- Focus on area control rather than piece joining or word guessing

## 3. Memory Match
**Brief name and description**: A memory-based drawing mode where players draw image segments while others guess which segments belong to which player.

**Core gameplay loop**:
- Predefined image is divided into segments (4-8 pieces)
- Players take turns drawing one segment each within time limits
- After all segments are drawn, players guess which segment belongs to which player
- Correct guesses earn points; fastest guesses earn bonus points
- Multiple rounds with different images

**Required new shared/ code (minimum)**:
- Image segmentation logic in `layouts.js` or new `memory.js`
- Guess validation and scoring in `guess.js` or new `memory.js`
- Image management system for segment selection

**Required new web/ code (minimum)**:
- Segment highlighting during drawing phases
- Guess interface showing segment options
- Visual indicators showing which segments have been drawn

**How it integrates with existing matchmaking/party system**:
- Uses existing `createRoom` and party management
- Leverages existing drawing and guess validation systems
- Adds memory-specific state management to party rooms

**One key differentiator from existing modes**:
- Simultaneous or turn-based drawing in other modes vs memory-focused gameplay requiring recognition
- Drawing serves as memory aid rather than collaborative piece creation