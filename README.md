# GanjiStreet

Jenga + Tetris = GanjiStreet

![A tower falling across the street](img/falling.jpg)

A 3D browser game with real rigid-body physics. Four block towers stand on a street corner. Bring down as few as you can.

1. **Pull a brick.** Drag it out by its length. Drag further to pull harder.
2. **It becomes a tetromino.** Aim it, turn it, tip it over and drop it on any roof.
3. **Fill a 3×3 floor** with tetromino cells and it turns into three fresh bricks.

A landed piece scores its floor number, so taller roofs pay more. A full floor is worth 50. You have four towers, and the game ends when the last one falls. They can fall on each other.

About three in four floors have one slightly thin brick. It carries no weight and slides out easily, so feel for it.

## Controls

| | Touch or mouse | Keyboard |
| --- | --- | --- |
| Pull a brick | Drag it | |
| Aim the piece | Drag it | Arrow keys |
| Turn, tip, drop | Buttons | R, T, Space |
| Pick a tower | Tap it, or tap the map | 1 to 4 |
| Look around | Drag the background, pinch or scroll | Q, E |

## Run it

There is no build step, but the page uses JavaScript modules, so serve the folder instead of opening the file:

```
npm start
npm test
```

It is built for phones, upright or on their side: touches near a brick count, and slow devices draw fewer pixels to stay smooth.

`src/sim.js` holds the rules and physics and also runs in Node, which is how the tests play whole games. `src/scene.js` draws, `src/main.js` handles input, and `src/audio.js` makes the sounds.

Uses [three.js](https://threejs.org) 0.180.0 (MIT) and [Rapier](https://rapier.rs) 0.19.3 (Apache 2.0), both included in `libs/`.

## 2015

This began as a static three.js example, the start of an idea I never got around to building. The [original](2015/index.html) is still here.

![The 2015 wireframe demo](2015/gangistreet.gif)
