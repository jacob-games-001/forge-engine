# Forge Engine

A tiny, original 3D game engine for the web browser, written from scratch on WebGL2.
**One file. No libraries. No build step. No install.**

![version](https://img.shields.io/badge/version-0.1.0-blue) ![license](https://img.shields.io/badge/license-MIT-green)

## Try it

Download or clone this repository and open `index.html` in Chrome, Safari, Firefox or Edge.

- **Sky Orbs** (`examples/sky-orbs`): a first-person platformer showing off the engine
- **Hello Cube** (`examples/hello-cube`): the smallest Forge program; start here

## Use it in your game

Copy `engine/forge.js` into your project and load it with a script tag:

```html
<canvas id="c" style="width:100vw;height:100vh;display:block"></canvas>
<script src="forge.js"></script>
<script>
  const engine = new Forge.Engine(document.getElementById('c'));
  const cube = engine.scene.spawn({ mesh: Forge.Mesh.shared.box, color: [1, 0.4, 0.2] });

  cube.add(new (class extends Forge.Component {
    update(dt) { this.entity.rotation[1] += dt; }
  })());

  engine.scene.camera.position = [0, 1, 4];
  engine.scene.camera.pitch = -0.2;
  engine.start();
</script>
```

## Features

- **Rendering:** WebGL2 with directional light, ambient light, specular highlights, distance fog, checker texturing, and emissive and transparent materials
- **Entities and components:** attach behavior with `start`, `update(dt)` and `onDestroy`
- **Physics:** axis-aligned box collision with `moveAndSlide`, trigger overlaps and raycasts
- **Input:** keyboard, mouse and pointer-lock mouse look
- **Audio:** synthesized sound effects, so you don't need audio files
- **Game loop:** fixed 60 Hz simulation, pause and time scale

Full documentation is in **[docs/API.md](docs/API.md)**.

## Publishing your game

A Forge game is just a folder of web files. Zip it and upload it to [itch.io](https://itch.io) as an HTML game, or host it on GitHub Pages or Netlify. If you'd like, credit the engine with "Made with Forge Engine".

## Project layout

```
engine/forge.js        the engine
examples/hello-cube/   minimal example
examples/sky-orbs/     full demo game
docs/API.md            API reference
```

## License

Copyright (c) 2026 Jacob Burbea. Released under the [MIT License](LICENSE): free to use in any project, including commercial games. Keep the license notice with the engine.
