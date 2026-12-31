# ZOHRAN BILLIARD GAME

A realistic 3D billiards game for phones, tablets and desktop browsers. Created by Zohran.

- **Modes:** Practice, Play vs Computer (Easy / Medium / Hard), Two Player, each with 8-Ball or 9-Ball rules
- **Graphics:** Three.js / WebGL; every texture and model is generated in code
- **Physics:** Rapier (WebAssembly) rigid bodies, plus sliding, rolling and spin friction of the cloth
- **Sound:** synthesised with Web Audio, including the background music

## Run it

```bash
npm install
npm run dev       # development server
npm run build     # production build in dist/, works on any static host
npm run preview   # serve the production build
npm test          # physics, rules and computer opponent tests
```

## Controls

| | Touch / mouse | Keyboard |
|---|---|---|
| Aim | Drag, or tap a point; strip at the bottom for fine aim | ← → (Shift: fine) |
| Shoot | Pull the power slider down and release, or drag back from the cue ball | ↑ ↓ power, Space |
| Spin | Cue ball button | I J K L, C to centre |
| Camera | Pinch / wheel to zoom, drag vertically to tilt, view button | V, + −, W S |
| Other | | P pause, M sound, U undo (practice) |

Swipe-to-shoot and a separate Shoot button can be turned on in Settings.

## Code

| Folder | Contents |
|---|---|
| `src/core` | Dimensions and physics constants, table geometry (shared by physics and graphics), settings |
| `src/physics` | Rapier world, cloth friction, pockets, aim prediction |
| `src/rules` | 8-ball, 9-ball and practice rules as pure functions, racks |
| `src/ai` | Shot finder and computer player, which tries shots in its own physics world |
| `src/render` | Balls, table, room, cue, aiming guide, camera, lighting |
| `src/game` | Turn flow and shot execution |
| `src/input`, `src/ui`, `src/audio` | Controls, menus and HUD, sound |

### Physics notes

Dimensions are those of a regulation 9-foot table, in metres. Each step ends exactly when two bodies touch, so cut angles stay accurate at any speed. Balls on the cloth are held at table height (no jump shots); once a ball passes the edge of a pocket, gravity takes over and it falls in against the pocket walls, or rattles out.
