# Forge Engine API reference (v0.1.0)

Everything lives in one global, `Forge`, created by `engine/forge.js`.

- [Engine](#engine)
- [Scene](#scene)
- [Entity](#entity)
- [Component](#component)
- [Camera](#camera)
- [Mesh](#mesh)
- [Physics](#physics)
- [Input](#input)
- [Audio](#audio)
- [Math](#math)

Conventions: vectors are plain arrays `[x, y, z]`, colors are `[r, g, b]` from 0 to 1, angles are in radians, and **+Y is up**. With yaw 0 the camera looks toward **−Z**.

---

## Engine

```js
const engine = new Forge.Engine(canvas, { tickRate: 60 });
engine.start();
```

| Member | Description |
|---|---|
| `renderer` | The `Forge.Renderer`; `renderer.drawCalls` is the number of draws last frame |
| `input` | The `Forge.Input` for this canvas |
| `scene` | The active `Forge.Scene` |
| `setScene(scene)` | Swap to another scene (for example, a new level) |
| `start()` / `stop()` | Run or stop the loop |
| `paused` | When `true`, updates stop but rendering continues |
| `timeScale` | `0.5` = slow motion, `2` = double speed |
| `fps` | Measured frames per second |
| `onUpdate = (dt) => {}` | Optional hook called after every simulation step |

Game logic runs at a fixed `tickRate` (60 Hz by default), so `dt` is always the same, whatever the monitor's refresh rate. Rendering happens once per display frame.

## Scene

| Member | Description |
|---|---|
| `spawn(options)` | Create an `Entity` from options and add it. Returns the entity. |
| `add(entity)` | Add an existing entity |
| `find(name)` | First entity with that name, or `null` |
| `findByTag(tag)` | Array of entities with that tag |
| `entities` | All live entities |
| `camera` | The scene's `Camera` |
| `light` | `{ direction: [x,y,z], color: [r,g,b] }`: the sun. `direction` is the way the light travels. |
| `ambient` | Ambient light color |
| `fogColor` | Fog color, also used as the sky color |
| `fogDensity` | `0` turns fog off; about `0.01` gives light haze |
| `time` | Seconds of simulated time |

Entities spawned during an update appear at the start of the next one.

## Entity

```js
const crate = scene.spawn({
  name: 'crate',
  tags: ['pushable'],
  mesh: Forge.Mesh.shared.box,
  position: [0, 1, 0],
  rotation: [0, Math.PI / 4, 0],
  scale: [1, 1, 1],
  color: [0.8, 0.5, 0.2],
  solid: true,
});
```

| Option / property | Default | Description |
|---|---|---|
| `name` | auto | For `scene.find` |
| `tags` | `[]` | Stored as a `Set` in `entity.tags` |
| `position`, `rotation`, `scale` | origin, none, 1 | Rotation is Euler `[x, y, z]`, applied Y, then X, then Z |
| `mesh` | `null` | Entities without a mesh are invisible, which is useful for players and triggers |
| `color` | white | Base color |
| `emissive` | `0` | `1` ignores lighting (glowing) |
| `checker` | `0` | Checker tile size in world units; `0` turns it off |
| `opacity` | `1` | Below 1 makes the entity transparent |
| `visible` | `true` | |
| `solid` | `false` | Blocks `Physics.moveAndSlide` |
| `collider` | scale / 2 | `{ half: [x, y, z] }` sets a custom box size |

Methods: `add(component)`, `get(ComponentClass)`, `destroy()`, `bounds()` (returns `{min, max}`), `halfExtents()`, `worldMatrix()`.

Colliders are axis-aligned boxes and ignore rotation.

## Component

Extend `Forge.Component` to give entities behavior. Every method is optional.

```js
class Bobber extends Forge.Component {
  constructor(height) { super(); this.height = height; }
  start() { this.baseY = this.entity.position[1]; }          // once, when added to the scene
  update(dt) {                                              // every tick
    const t = this.entity.scene.time;
    this.entity.position[1] = this.baseY + Math.sin(t) * this.height;
  }
  onDestroy() {}                                            // when the entity is removed
}
entity.add(new Bobber(0.5));
```

Inside a component, `this.entity` is the owner and `this.entity.scene` is its scene.

## Camera

| Property | Default | Description |
|---|---|---|
| `position` | `[0, 2, 5]` | |
| `yaw` | `0` | Turn left/right; positive turns right |
| `pitch` | `0` | Look up/down; positive looks up |
| `fov` | 70° | Vertical field of view in radians |
| `near`, `far` | `0.05`, `500` | Clip distances |

`forward()` returns the unit vector the camera faces.

## Mesh

Use `Forge.Mesh.shared.box`, `.sphere` or `.plane`. These are unit size (1×1×1) and centered on the origin; size them with `scale`.

To build your own geometry, call `new Forge.Mesh(vertices, indices)`. Vertices are interleaved `[x, y, z, nx, ny, nz, ...]`. Indices are triangles wound counter-clockwise when viewed from the front.

## Physics

| Function | Description |
|---|---|
| `Physics.moveAndSlide(entity, delta, scene)` | Move by `delta`, sliding along solid entities. Returns `{ ground, ceiling, hitX, hitY, hitZ }`; `ground` is the entity landed on. |
| `Physics.overlapping(entity, scene, tag?)` | Entities whose bounds overlap this one, optionally filtered by tag. Use it for pickups and triggers. |
| `Physics.raycast(origin, dir, maxDist, scene, filter?)` | Nearest hit `{ entity, distance, point }` or `null`. `dir` must be normalized. By default it tests solid entities only. |
| `Physics.overlap(boxA, boxB)` | Test two `{min, max}` boxes |

Gravity and velocity are handled by your own components. See `PlayerController` in `examples/sky-orbs/game.js` for a full character controller with jumping, coyote time and moving platforms.

## Input

Key names are [`KeyboardEvent.code`](https://developer.mozilla.org/docs/Web/API/KeyboardEvent/code) values, for example `'KeyW'`, `'Space'`, `'ShiftLeft'` or `'ArrowUp'`.

| Method | Description |
|---|---|
| `isDown(code)` | Key is held |
| `wasPressed(code)` | Key went down this tick |
| `wasClicked(button = 0)` | Mouse button went down this tick |
| `axis(negKeys, posKeys)` | −1, 0 or 1, e.g. `axis(['KeyA'], ['KeyD'])` |
| `consumeMouse()` | `[dx, dy]` mouse movement since the last call (while the pointer is locked) |
| `lockPointer()` | Capture the mouse for FPS controls; call it from a click |
| `locked` | Whether the pointer is captured |

## Audio

```js
Forge.Audio.tone({ freq: 440, to: 880, duration: 0.2, type: 'square', volume: 1 });
```

`type` is `'sine'`, `'square'`, `'sawtooth'` or `'triangle'`. `to` slides the pitch. `Forge.Audio.volume` sets the master volume. Browsers only allow sound after the first click or key press, and the engine handles that for you.

## Math

`Forge.Vec3`: `add`, `sub`, `scale`, `dot`, `cross`, `length`, `normalize`, `distance`, `lerp`. Every function returns a new array.

`Forge.Mat4`: `identity`, `multiply`, `perspective`, `lookAt`, `rotationX/Y/Z`, `fromTRS`, `normalMatrix`. These use column-major `Float32Array`s, the same layout as WebGL.
