# Fjord Sextant — G1445

Physics Puzzle · Easy · Team T174

Players operate glacier-floe sextant rigs across narrow fjord channels, aligning
horizon mirrors at each station.

## Play

Open `index.html` in a browser, or serve the folder statically:

```
python -m http.server 8000
```

Controls: drag the scope vertically, scroll, or use `↑` `↓` (`Shift` = coarse
adjustment). `Space` restarts after a round.

## Rules

- The **true horizon** (gold) is the sea; the **mirror horizon** (teal, dashed) is
  the reflection in the index mirror.
- Rotating the drum moves the mirror horizon. Bring it onto the true horizon.
- The boat rolls, so the true horizon drifts — keep correcting while holding.
- Hold alignment within 0.25° for one second to fix the station.
- Five stations in 110 seconds; closer alignment scores more per station.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | HUD, scope canvas, sighting log |
| `styles.css` | Brass instrument chrome |
| `game.js` | Mirror geometry, roll model, alignment scoring, rendering |

## Implementation notes

- The mirror horizon offset is `2 × (drum − trueAngle)` degrees, the standard
  sextant double-angle relation, drawn at 9 px per degree.
- Boat roll moves only the true horizon, which forces active tracking rather than
  a single set-and-forget adjustment.
