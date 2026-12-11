/*
 * Sky Orbs — demo game for Forge Engine.
 * Collect every orb across the floating platforms. Fall and you return to the last checkpoint.
 */
(function () {
  'use strict';
  const { Engine, Entity, Component, Mesh, Physics, Vec3, Audio } = Forge;

  const canvas = document.getElementById('view');
  const engine = new Engine(canvas);
  const scene = engine.scene;
  const input = engine.input;

  const hud = {
    orbs: document.getElementById('orbs'),
    time: document.getElementById('time'),
    fps: document.getElementById('fps'),
    toast: document.getElementById('toast'),
    overlay: document.getElementById('overlay'),
    overlayTitle: document.getElementById('overlay-title'),
    overlayText: document.getElementById('overlay-text'),
  };

  // -------------------------------------------------------------------
  // Components
  // -------------------------------------------------------------------
  class Spinner extends Component {
    constructor(speed = 1.5, bob = 0.25) {
      super();
      this.speed = speed;
      this.bob = bob;
      this.phase = Math.random() * Math.PI * 2;
    }
    start() { this.baseY = this.entity.position[1]; }
    update(dt) {
      const e = this.entity;
      e.rotation[1] += this.speed * dt;
      e.rotation[0] += this.speed * 0.6 * dt;
      e.position[1] = this.baseY + Math.sin(e.scene.time * 2 + this.phase) * this.bob;
    }
  }

  // Moves back and forth between two points; exposes `delta` so riders can follow.
  class Mover extends Component {
    constructor(from, to, period = 4) {
      super();
      this.from = from;
      this.to = to;
      this.period = period;
      this.delta = [0, 0, 0];
    }
    update() {
      const e = this.entity;
      const t = 0.5 - 0.5 * Math.cos((e.scene.time / this.period) * Math.PI * 2);
      const next = Vec3.lerp(this.from, this.to, t);
      this.delta = Vec3.sub(next, e.position);
      e.position = next;
    }
  }

  class Particle extends Component {
    constructor(velocity, life) {
      super();
      this.velocity = velocity;
      this.life = this.maxLife = life;
    }
    update(dt) {
      const e = this.entity;
      this.velocity[1] -= 9 * dt;
      e.position = Vec3.add(e.position, Vec3.scale(this.velocity, dt));
      e.rotation[0] += 6 * dt;
      e.rotation[2] += 4 * dt;
      this.life -= dt;
      const s = Math.max(0, this.life / this.maxLife) * this.size;
      e.scale = [s, s, s];
      if (this.life <= 0) e.destroy();
    }
    start() { this.size = this.entity.scale[0]; }
  }

  class Cloud extends Component {
    constructor(speed) { super(); this.speed = speed; }
    update(dt) {
      const p = this.entity.position;
      p[0] += this.speed * dt;
      if (p[0] > 120) p[0] = -120;
    }
  }

  class PlayerController extends Component {
    constructor() {
      super();
      this.velocity = [0, 0, 0];
      this.grounded = false;
      this.ground = null;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.checkpoint = [0, 1, 4];
      this.bobTime = 0;
    }
    start() { this.checkpoint = [...this.entity.position]; }

    update(dt) {
      const e = this.entity;
      const cam = e.scene.camera;

      // --- Look ---
      const [mx, my] = input.consumeMouse();
      cam.yaw += mx * 0.0025 + input.axis(['ArrowLeft'], ['ArrowRight']) * 2.4 * dt;
      cam.pitch -= my * 0.0025;
      cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch));

      // --- Move ---
      const fwd = [Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)];
      const right = [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)];
      const f = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
      const s = input.axis(['KeyA'], ['KeyD']);
      let wish = Vec3.add(Vec3.scale(fwd, f), Vec3.scale(right, s));
      const len = Vec3.length(wish);
      if (len > 0) wish = Vec3.scale(wish, 1 / len);
      const speed = input.isDown('ShiftLeft') || input.isDown('ShiftRight') ? 10 : 6.5;
      const accel = this.grounded ? 14 : 5;
      const k = Math.min(1, accel * dt);
      this.velocity[0] += (wish[0] * speed - this.velocity[0]) * k;
      this.velocity[2] += (wish[2] * speed - this.velocity[2]) * k;

      // --- Jump (with coyote time and input buffering) ---
      this.coyote = this.grounded ? 0.1 : this.coyote - dt;
      this.jumpBuffer = input.wasPressed('Space') ? 0.12 : this.jumpBuffer - dt;
      if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.velocity[1] = 9;
        this.jumpBuffer = this.coyote = 0;
        Audio.tone({ freq: 300, to: 600, duration: 0.12, type: 'triangle', volume: 0.6 });
      }
      this.velocity[1] = Math.max(this.velocity[1] - 25 * dt, -40);

      // --- Ride moving platforms ---
      const mover = this.grounded && this.ground && this.ground.get(Mover);
      if (mover) Physics.moveAndSlide(e, mover.delta, e.scene);

      // --- Collide ---
      const wasGrounded = this.grounded;
      const hit = Physics.moveAndSlide(e, Vec3.scale(this.velocity, dt), e.scene);
      this.grounded = !!hit.ground;
      this.ground = hit.ground;
      if (hit.hitY) this.velocity[1] = hit.ceiling ? Math.min(0, this.velocity[1]) : 0;

      if (this.grounded) {
        if (!wasGrounded) Audio.tone({ freq: 140, to: 80, duration: 0.08, type: 'sine', volume: 0.5 });
        if (this.ground.tags.has('bounce')) {
          this.velocity[1] = 17;
          this.grounded = false;
          Audio.tone({ freq: 200, to: 900, duration: 0.3, type: 'sawtooth', volume: 0.5 });
        }
        if (this.ground.tags.has('checkpoint')) {
          const cp = [this.ground.position[0], this.ground.bounds().max[1] + 1, this.ground.position[2]];
          if (Vec3.distance(cp, this.checkpoint) > 0.5) {
            this.checkpoint = cp;
            this.ground.color = [0.45, 0.85, 0.55];
            toast('Checkpoint');
            Audio.tone({ freq: 520, to: 780, duration: 0.25, type: 'triangle', volume: 0.5 });
          }
        }
      }

      // --- Fell off the world ---
      if (e.position[1] < -25) {
        e.position = [...this.checkpoint];
        this.velocity = [0, 0, 0];
        Audio.tone({ freq: 400, to: 90, duration: 0.4, type: 'square', volume: 0.4 });
        toast('Back to checkpoint');
      }

      // --- Collect orbs ---
      for (const orb of Physics.overlapping(e, e.scene, 'orb')) {
        orb.destroy();
        game.collected++;
        burst(orb.position, orb.color);
        Audio.tone({ freq: 660, to: 1320, duration: 0.18, type: 'square', volume: 0.5 });
        if (game.collected === game.total) win();
      }

      // --- Camera with a little head bob ---
      const moving = this.grounded && Math.hypot(this.velocity[0], this.velocity[2]) > 1;
      this.bobTime += moving ? dt * Math.hypot(this.velocity[0], this.velocity[2]) * 1.6 : 0;
      const bob = moving ? Math.sin(this.bobTime) * 0.05 : 0;
      cam.position = [e.position[0], e.position[1] + 0.65 + bob, e.position[2]];
    }
  }

  // -------------------------------------------------------------------
  // Level building helpers
  // -------------------------------------------------------------------
  const PALETTE = {
    stone: [0.62, 0.6, 0.56],
    grass: [0.38, 0.62, 0.32],
    moving: [0.85, 0.6, 0.25],
    bounce: [0.9, 0.3, 0.55],
    checkpoint: [0.55, 0.65, 0.8],
    pillar: [0.3, 0.3, 0.34],
    orb: [1.0, 0.85, 0.25],
  };

  // Platform given by its top surface center (x, top, z) and size.
  function platform(x, top, z, sx, sz, opts = {}) {
    const sy = opts.thickness || 1;
    const tags = opts.tags || [];
    const color = opts.color || (tags.includes('checkpoint') ? PALETTE.checkpoint : PALETTE.grass);
    const p = scene.spawn({
      name: opts.name,
      mesh: Mesh.shared.box,
      position: [x, top - sy / 2, z],
      scale: [sx, sy, sz],
      color: [...color],
      checker: 1,
      solid: true,
      tags,
    });
    if (!opts.noPillar) {
      // Decorative rock column hanging beneath (non-solid, fades into fog).
      scene.spawn({
        mesh: Mesh.shared.box,
        position: [x, top - sy - 6, z],
        scale: [sx * 0.7, 12, sz * 0.7],
        color: PALETTE.pillar,
        rotation: [0, 0.1, 0],
      });
    }
    return p;
  }

  function moving(from, to, size, period) {
    const p = platform(from[0], from[1], from[2], size, size, {
      thickness: 0.6, color: PALETTE.moving, noPillar: true,
    });
    const off = [0, -0.3, 0];
    p.add(new Mover(Vec3.add(from, off), Vec3.add(to, off), period));
    return p;
  }

  function orb(x, y, z) {
    const o = scene.spawn({
      mesh: Mesh.shared.box,
      position: [x, y, z],
      scale: [0.5, 0.5, 0.5],
      color: [...PALETTE.orb],
      emissive: 0.85,
      tags: ['orb'],
      collider: { half: [0.5, 0.5, 0.5] }, // generous pickup radius
    });
    o.add(new Spinner());
    // Soft glow shell
    const glow = scene.spawn({
      mesh: Mesh.shared.sphere,
      position: [x, y, z],
      scale: [1.1, 1.1, 1.1],
      color: [1, 0.9, 0.5],
      emissive: 1,
      opacity: 0.25,
    });
    glow.add(new (class extends Component {
      update() {
        glow.position = o.position;
        if (o.destroyed) glow.destroy();
      }
    })());
    return o;
  }

  function burst(pos, color) {
    for (let i = 0; i < 18; i++) {
      const p = scene.spawn({
        mesh: Mesh.shared.box,
        position: [...pos],
        scale: [0.15, 0.15, 0.15],
        color,
        emissive: 1,
      });
      const v = [Math.random() * 2 - 1, Math.random() * 1.5 + 0.5, Math.random() * 2 - 1];
      p.add(new Particle(Vec3.scale(v, 4), 0.7 + Math.random() * 0.4));
    }
  }

  // -------------------------------------------------------------------
  // Level: "Sky Orbs"
  // -------------------------------------------------------------------
  function buildLevel() {
    scene.fogColor = [0.62, 0.76, 0.95];
    scene.fogDensity = 0.011;
    scene.ambient = [0.42, 0.47, 0.58];
    scene.light = { direction: [-0.45, -1, -0.35], color: [1.0, 0.94, 0.82] };

    // Sun
    scene.spawn({ mesh: Mesh.shared.sphere, position: [90, 110, 120], scale: [22, 22, 22], color: [1, 0.95, 0.75], emissive: 1 });

    // Clouds
    for (let i = 0; i < 26; i++) {
      const c = scene.spawn({
        mesh: Mesh.shared.box,
        position: [Math.random() * 240 - 120, -8 - Math.random() * 14, Math.random() * 200 - 130],
        scale: [8 + Math.random() * 12, 1.5 + Math.random() * 2, 6 + Math.random() * 8],
        color: [1, 1, 1],
        emissive: 0.6,
        opacity: 0.55,
      });
      c.add(new Cloud(0.5 + Math.random()));
    }

    // Route — each line: platform (x, top, z, width, depth)
    platform(0, 0, 0, 10, 10, { tags: ['checkpoint'], color: PALETTE.stone, name: 'start' });
    platform(0, 1, -10, 4, 4);                           orb(0, 2.2, -10);
    platform(5, 2, -16, 3, 3);                           orb(5, 3.2, -16);
    platform(11, 3, -18, 3, 3);                          orb(11, 4.2, -18);
    moving([17, 3, -18], [17, 3, -30], 3, 7);            orb(17, 4.4, -24);
    platform(17, 4, -36, 6, 6, { tags: ['checkpoint'] }); orb(17, 5.2, -36);
    platform(12, 4, -40, 2, 2, { tags: ['bounce'], color: PALETTE.bounce, thickness: 0.5 });
    orb(10.5, 10, -40.5);
    platform(6, 8, -42, 4, 4);                           orb(6, 9.2, -42);
    platform(1, 8, -47, 3, 3);
    moving([-5, 8, -50], [-13, 8, -50], 3, 6);           orb(-9, 9.4, -50);
    platform(-20, 9, -50, 6, 6, { tags: ['checkpoint'] }); orb(-20, 10.2, -50);
    platform(-21, 10, -44, 2, 2);
    platform(-19, 11, -40, 2, 2);                        orb(-19, 12.2, -40);
    platform(-16, 12, -36, 2, 2);                        orb(-16, 13.2, -36);
    moving([-16, 12, -31], [-16, 6, -31], 3, 8);
    platform(-16, 6, -24, 5, 5, { tags: ['checkpoint'] }); orb(-16, 7.2, -24);
    platform(-16, 6, -15, 1.2, 8, { color: PALETTE.stone, noPillar: true }); orb(-16, 7.2, -15);
    platform(-16, 5, -7, 4, 4, { color: PALETTE.stone }); orb(-16, 6.6, -7);

    // Goal beacon
    scene.spawn({ mesh: Mesh.shared.box, position: [-16, 12, -7], scale: [0.6, 14, 0.6], color: [0.6, 0.9, 1], emissive: 1, opacity: 0.35 });

    // Player
    const player = scene.spawn({ name: 'player', position: [0, 1, 0], collider: { half: [0.35, 0.9, 0.35] } });
    player.add(new PlayerController());
    scene.camera.position = [0, 1.65, 0];
    scene.camera.yaw = 0;
    scene.camera.pitch = -0.1;

    game.total = 0;
    for (const e of scene._pending) if (e.tags.has('orb')) game.total++;
  }

  // -------------------------------------------------------------------
  // Game state + HUD
  // -------------------------------------------------------------------
  const game = { collected: 0, total: 0, time: 0, started: false, won: false };

  let toastTimer = 0;
  function toast(msg) {
    hud.toast.textContent = msg;
    hud.toast.classList.add('show');
    toastTimer = 1.6;
  }

  function fmt(t) {
    const m = Math.floor(t / 60), s = t % 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  }

  function win() {
    game.won = true;
    Audio.tone({ freq: 523, duration: 0.15, type: 'triangle' });
    setTimeout(() => Audio.tone({ freq: 659, duration: 0.15, type: 'triangle' }), 150);
    setTimeout(() => Audio.tone({ freq: 784, duration: 0.4, type: 'triangle' }), 300);
    hud.overlayTitle.textContent = 'All orbs collected!';
    hud.overlayText.textContent = `Your time: ${fmt(game.time)} — press R to play again`;
    hud.overlay.classList.remove('hidden');
    document.exitPointerLock && document.exitPointerLock();
  }

  engine.onUpdate = (dt) => {
    if (!game.won) game.time += dt;
    hud.orbs.textContent = `${game.collected} / ${game.total}`;
    hud.time.textContent = fmt(game.time);
    hud.fps.textContent = `${engine.fps} fps · ${engine.renderer.drawCalls} draws`;
    toastTimer -= dt;
    if (toastTimer <= 0) hud.toast.classList.remove('show');
  };

  function play() {
    if (game.won) return;
    game.started = true;
    hud.overlay.classList.add('hidden');
    engine.paused = false;
    input.lockPointer();
  }
  function pause() {
    if (game.won || !game.started || engine.paused) return;
    hud.overlayTitle.textContent = 'Paused';
    hud.overlayText.textContent = 'Click to play';
    hud.overlay.classList.remove('hidden');
    engine.paused = true;
  }
  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (wasLocked && !locked) pause(); // Esc released the mouse
    wasLocked = locked;
  });
  hud.overlay.addEventListener('click', play);
  canvas.addEventListener('click', () => input.lockPointer());
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') pause();
    if (e.code === 'KeyR' && game.won) location.reload();
  });

  buildLevel();
  engine.paused = true;
  engine.start();
})();
