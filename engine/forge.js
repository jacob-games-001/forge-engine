/*
 * Forge Engine — a small, original 3D game engine built on raw WebGL2.
 * No external libraries. Load with a plain <script> tag; exposes `window.Forge`.
 * Copyright (c) 2026 Jacob Burbea. MIT License, see LICENSE.
 *
 * Modules:
 *   Forge.Vec3 / Forge.Mat4   math
 *   Forge.Mesh                procedural geometry (box, sphere, plane)
 *   Forge.Renderer            WebGL2 lit renderer with fog + checker texturing
 *   Forge.Entity / Component  scene objects with attachable behaviour
 *   Forge.Scene               entity container, camera, lighting
 *   Forge.Physics             AABB collision, move-and-slide
 *   Forge.Input               keyboard, mouse, pointer lock
 *   Forge.Audio               tiny synthesizer for sound effects
 *   Forge.Engine              fixed-timestep game loop that ties it together
 */
(function (global) {
  'use strict';

  // ===================================================================
  // Math
  // ===================================================================
  const Vec3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    normalize: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  };

  // Column-major 4x4 matrices stored in Float32Array(16), matching GLSL.
  const Mat4 = {
    identity() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },
    multiply(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const m = new Float32Array(16);
      m[0] = f / aspect;
      m[5] = f;
      m[10] = (far + near) / (near - far);
      m[11] = -1;
      m[14] = (2 * far * near) / (near - far);
      return m;
    },
    lookAt(eye, target, up) {
      const z = Vec3.normalize(Vec3.sub(eye, target));
      const x = Vec3.normalize(Vec3.cross(up, z));
      const y = Vec3.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -Vec3.dot(x, eye), -Vec3.dot(y, eye), -Vec3.dot(z, eye), 1,
      ]);
    },
    rotationX(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    },
    rotationY(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    },
    rotationZ(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    },
    // Translation * RotationY * RotationX * RotationZ * Scale
    fromTRS(p, r, s) {
      let m = Mat4.multiply(Mat4.rotationY(r[1]), Mat4.rotationX(r[0]));
      m = Mat4.multiply(m, Mat4.rotationZ(r[2]));
      for (let i = 0; i < 3; i++) {
        m[i] *= s[0];
        m[4 + i] *= s[1];
        m[8 + i] *= s[2];
      }
      m[12] = p[0];
      m[13] = p[1];
      m[14] = p[2];
      return m;
    },
    // Inverse-transpose of the upper 3x3, for transforming normals.
    normalMatrix(m) {
      const a = m[0], b = m[4], c = m[8];
      const d = m[1], e = m[5], f = m[9];
      const g = m[2], h = m[6], i = m[10];
      const C00 = e * i - f * h, C01 = -(d * i - f * g), C02 = d * h - e * g;
      const C10 = -(b * i - c * h), C11 = a * i - c * g, C12 = -(a * h - b * g);
      const C20 = b * f - c * e, C21 = -(a * f - c * d), C22 = a * e - b * d;
      const det = a * C00 + b * C01 + c * C02 || 1;
      const k = 1 / det;
      return new Float32Array([C00 * k, C10 * k, C20 * k, C01 * k, C11 * k, C21 * k, C02 * k, C12 * k, C22 * k]);
    },
  };

  // ===================================================================
  // Geometry — interleaved [x y z nx ny nz] vertices + Uint16 indices
  // ===================================================================
  class Mesh {
    constructor(vertices, indices) {
      this.vertices = new Float32Array(vertices);
      this.indices = new Uint16Array(indices);
      this.gpu = null; // filled lazily by the renderer
    }

    static box() {
      const faces = [
        { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
        { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
        { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
        { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
        { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
        { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
      ];
      const verts = [], idx = [];
      for (const { n, u, v } of faces) {
        const base = verts.length / 6;
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          for (let k = 0; k < 3; k++) verts.push(0.5 * (n[k] + su * u[k] + sv * v[k]));
          verts.push(n[0], n[1], n[2]);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      return new Mesh(verts, idx);
    }

    static sphere(lat = 16, lon = 24) {
      const verts = [], idx = [];
      for (let i = 0; i <= lat; i++) {
        const t = (i / lat) * Math.PI;
        for (let j = 0; j <= lon; j++) {
          const p = (j / lon) * Math.PI * 2;
          const x = Math.sin(t) * Math.cos(p), y = Math.cos(t), z = Math.sin(t) * Math.sin(p);
          verts.push(x * 0.5, y * 0.5, z * 0.5, x, y, z);
        }
      }
      const row = lon + 1;
      for (let i = 0; i < lat; i++) {
        for (let j = 0; j < lon; j++) {
          const a = i * row + j, b = a + row, c = b + 1, d = a + 1;
          idx.push(a, c, b, a, d, c);
        }
      }
      return new Mesh(verts, idx);
    }

    static plane() {
      return new Mesh(
        [-0.5, 0, 0.5, 0, 1, 0, 0.5, 0, 0.5, 0, 1, 0, 0.5, 0, -0.5, 0, 1, 0, -0.5, 0, -0.5, 0, 1, 0],
        [0, 1, 2, 0, 2, 3]
      );
    }
  }

  // Shared instances so every entity doesn't upload its own copy.
  Mesh.BOX = null;
  Mesh.SPHERE = null;
  Mesh.PLANE = null;
  Object.defineProperty(Mesh, 'shared', {
    value: {
      get box() { return Mesh.BOX || (Mesh.BOX = Mesh.box()); },
      get sphere() { return Mesh.SPHERE || (Mesh.SPHERE = Mesh.sphere()); },
      get plane() { return Mesh.PLANE || (Mesh.PLANE = Mesh.plane()); },
    },
  });

  // ===================================================================
  // Renderer
  // ===================================================================
  const VERT_SRC = `#version 300 es
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNormal;
  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat3 uNormalMat;
  out vec3 vNormal;
  out vec3 vWorld;
  void main() {
    vec4 world = uModel * vec4(aPos, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(uNormalMat * aNormal);
    gl_Position = uViewProj * world;
  }`;

  const FRAG_SRC = `#version 300 es
  precision highp float;
  in vec3 vNormal;
  in vec3 vWorld;
  uniform vec3 uColor;
  uniform vec3 uLightDir;     // direction light travels (normalized)
  uniform vec3 uLightColor;
  uniform vec3 uAmbient;
  uniform vec3 uCameraPos;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uEmissive;    // 0 = lit, 1 = fully self-lit
  uniform float uChecker;     // checker tile size in world units, 0 = off
  uniform float uOpacity;
  out vec4 outColor;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 base = uColor;
    if (uChecker > 0.0) {
      vec3 c = floor(vWorld / uChecker + 0.001);
      float k = mod(c.x + c.y + c.z, 2.0);
      base *= mix(0.82, 1.0, k);
    }
    vec3 L = -uLightDir;
    float diff = max(dot(n, L), 0.0);
    vec3 V = normalize(uCameraPos - vWorld);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(n, H), 0.0), 32.0) * 0.25 * step(0.0, diff);
    // Hemisphere-style ambient: brighter from above.
    vec3 amb = uAmbient * (0.75 + 0.25 * n.y);
    vec3 lit = base * (amb + uLightColor * diff) + uLightColor * spec;
    vec3 color = mix(lit, base, uEmissive);
    float dist = length(uCameraPos - vWorld);
    float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fog, 0.0, 1.0));
    outColor = vec4(pow(color, vec3(1.0 / 2.2)), uOpacity);
  }`;

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: true });
      if (!gl) throw new Error('WebGL2 is not available in this browser.');
      this.gl = gl;
      this.program = this._buildProgram(VERT_SRC, FRAG_SRC);
      this.u = {};
      const n = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(this.program, i);
        this.u[info.name] = gl.getUniformLocation(this.program, info.name);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.drawCalls = 0;
    }

    _buildProgram(vs, fs) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }

    _upload(mesh) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      mesh.gpu = { vao, count: mesh.indices.length };
    }

    resize() {
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const w = Math.floor(this.canvas.clientWidth * dpr);
      const h = Math.floor(this.canvas.clientHeight * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    render(scene) {
      const gl = this.gl;
      this.resize();
      const cam = scene.camera;
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const viewProj = Mat4.multiply(Mat4.perspective(cam.fov, aspect, cam.near, cam.far), cam.viewMatrix());

      const fog = scene.fogColor;
      gl.clearColor(Math.pow(fog[0], 1 / 2.2), Math.pow(fog[1], 1 / 2.2), Math.pow(fog[2], 1 / 2.2), 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.program);
      const u = this.u;
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform3fv(u.uLightDir, Vec3.normalize(scene.light.direction));
      gl.uniform3fv(u.uLightColor, scene.light.color);
      gl.uniform3fv(u.uAmbient, scene.ambient);
      gl.uniform3fv(u.uCameraPos, cam.position);
      gl.uniform3fv(u.uFogColor, fog);
      gl.uniform1f(u.uFogDensity, scene.fogDensity);

      // Opaque first, then transparent sorted back-to-front.
      const opaque = [], transparent = [];
      for (const e of scene.entities) {
        if (!e.mesh || !e.visible) continue;
        (e.opacity < 1 ? transparent : opaque).push(e);
      }
      transparent.sort(
        (a, b) => Vec3.distance(b.position, cam.position) - Vec3.distance(a.position, cam.position)
      );

      this.drawCalls = 0;
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      for (const e of opaque) this._draw(e);
      if (transparent.length) {
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        for (const e of transparent) this._draw(e);
        gl.depthMask(true);
      }
    }

    _draw(e) {
      const gl = this.gl, u = this.u;
      if (!e.mesh.gpu) this._upload(e.mesh);
      const model = e.worldMatrix();
      gl.uniformMatrix4fv(u.uModel, false, model);
      gl.uniformMatrix3fv(u.uNormalMat, false, Mat4.normalMatrix(model));
      gl.uniform3fv(u.uColor, e.color);
      gl.uniform1f(u.uEmissive, e.emissive);
      gl.uniform1f(u.uChecker, e.checker);
      gl.uniform1f(u.uOpacity, e.opacity);
      gl.bindVertexArray(e.mesh.gpu.vao);
      gl.drawElements(gl.TRIANGLES, e.mesh.gpu.count, gl.UNSIGNED_SHORT, 0);
      this.drawCalls++;
    }
  }

  // ===================================================================
  // Scene graph
  // ===================================================================
  class Component {
    // Override any of: start(), update(dt), onDestroy()
  }

  let nextId = 1;
  class Entity {
    constructor(opts = {}) {
      this.id = nextId++;
      this.name = opts.name || 'entity' + this.id;
      this.tags = new Set(opts.tags || []);
      this.position = opts.position ? [...opts.position] : [0, 0, 0];
      this.rotation = opts.rotation ? [...opts.rotation] : [0, 0, 0];
      this.scale = opts.scale ? [...opts.scale] : [1, 1, 1];
      this.mesh = opts.mesh || null;
      this.color = opts.color || [1, 1, 1];
      this.emissive = opts.emissive ?? 0;
      this.checker = opts.checker ?? 0;
      this.opacity = opts.opacity ?? 1;
      this.visible = opts.visible ?? true;
      this.solid = opts.solid ?? false;       // blocks physics bodies
      this.collider = opts.collider || null;  // { half: [x,y,z] } — defaults to scale/2
      this.components = [];
      this.scene = null;
      this.destroyed = false;
    }
    add(component) {
      component.entity = this;
      this.components.push(component);
      if (this.scene && component.start) component.start();
      return component;
    }
    get(Type) {
      return this.components.find((c) => c instanceof Type) || null;
    }
    destroy() {
      this.destroyed = true;
    }
    worldMatrix() {
      return Mat4.fromTRS(this.position, this.rotation, this.scale);
    }
    halfExtents() {
      return this.collider ? this.collider.half : [this.scale[0] / 2, this.scale[1] / 2, this.scale[2] / 2];
    }
    bounds() {
      const h = this.halfExtents(), p = this.position;
      return { min: [p[0] - h[0], p[1] - h[1], p[2] - h[2]], max: [p[0] + h[0], p[1] + h[1], p[2] + h[2]] };
    }
  }

  class Camera {
    constructor() {
      this.position = [0, 2, 5];
      this.yaw = 0;   // radians, 0 looks toward -Z
      this.pitch = 0; // radians, positive looks up
      this.fov = (70 * Math.PI) / 180;
      this.near = 0.05;
      this.far = 500;
    }
    forward() {
      const cp = Math.cos(this.pitch);
      return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    }
    viewMatrix() {
      return Mat4.lookAt(this.position, Vec3.add(this.position, this.forward()), [0, 1, 0]);
    }
  }

  class Scene {
    constructor() {
      this.entities = [];
      this.camera = new Camera();
      this.light = { direction: [-0.4, -1, -0.3], color: [1, 0.96, 0.88] };
      this.ambient = [0.35, 0.4, 0.5];
      this.fogColor = [0.55, 0.7, 0.9];
      this.fogDensity = 0.012;
      this.time = 0;
      this._pending = [];
    }
    add(entity) {
      entity.scene = this;
      this._pending.push(entity);
      return entity;
    }
    spawn(opts) {
      return this.add(new Entity(opts));
    }
    _flush() {
      while (this._pending.length) {
        const e = this._pending.shift();
        this.entities.push(e);
        for (const c of e.components) c.start && c.start();
      }
    }
    findByTag(tag) {
      return this.entities.filter((e) => e.tags.has(tag) && !e.destroyed);
    }
    find(name) {
      return this.entities.find((e) => e.name === name && !e.destroyed) || null;
    }
    update(dt) {
      this._flush();
      this.time += dt;
      for (const e of this.entities) {
        if (e.destroyed) continue;
        for (const c of e.components) c.update && c.update(dt);
      }
      if (this.entities.some((e) => e.destroyed)) {
        this.entities = this.entities.filter((e) => {
          if (e.destroyed) for (const c of e.components) c.onDestroy && c.onDestroy();
          return !e.destroyed;
        });
      }
    }
  }

  // ===================================================================
  // Physics — axis-aligned boxes, resolved one axis at a time
  // ===================================================================
  const Physics = {
    overlap(a, b) {
      return (
        a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
        a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
        a.min[2] < b.max[2] && a.max[2] > b.min[2]
      );
    },
    // Moves `entity` by `delta`, sliding along solids. Returns contact info.
    moveAndSlide(entity, delta, scene) {
      const result = { ground: null, hitX: false, hitY: false, hitZ: false, ceiling: false };
      const solids = scene.entities.filter((e) => e.solid && e !== entity && !e.destroyed);
      const half = entity.halfExtents();
      for (let axis = 0; axis < 3; axis++) {
        if (delta[axis] === 0) continue;
        entity.position[axis] += delta[axis];
        const box = entity.bounds();
        for (const s of solids) {
          const sb = s.bounds();
          if (!this.overlap(box, sb)) continue;
          if (delta[axis] > 0) entity.position[axis] = sb.min[axis] - half[axis] - 1e-4;
          else entity.position[axis] = sb.max[axis] + half[axis] + 1e-4;
          if (axis === 0) result.hitX = true;
          if (axis === 2) result.hitZ = true;
          if (axis === 1) {
            result.hitY = true;
            if (delta[1] < 0) result.ground = s;
            else result.ceiling = true;
          }
          box.min[axis] = entity.position[axis] - half[axis];
          box.max[axis] = entity.position[axis] + half[axis];
        }
      }
      return result;
    },
    // Entities with `tag` whose bounds overlap `entity`.
    overlapping(entity, scene, tag) {
      const b = entity.bounds();
      return scene.entities.filter(
        (e) => e !== entity && !e.destroyed && (!tag || e.tags.has(tag)) && this.overlap(b, e.bounds())
      );
    },
    // Ray vs solids; returns { entity, distance, point } or null.
    raycast(origin, dir, maxDist, scene, filter) {
      let best = null;
      for (const e of scene.entities) {
        if (e.destroyed || !(filter ? filter(e) : e.solid)) continue;
        const { min, max } = e.bounds();
        let tmin = 0, tmax = maxDist;
        let hit = true;
        for (let a = 0; a < 3; a++) {
          if (Math.abs(dir[a]) < 1e-9) {
            if (origin[a] < min[a] || origin[a] > max[a]) { hit = false; break; }
          } else {
            let t1 = (min[a] - origin[a]) / dir[a], t2 = (max[a] - origin[a]) / dir[a];
            if (t1 > t2) [t1, t2] = [t2, t1];
            tmin = Math.max(tmin, t1);
            tmax = Math.min(tmax, t2);
            if (tmin > tmax) { hit = false; break; }
          }
        }
        if (hit && (!best || tmin < best.distance)) {
          best = { entity: e, distance: tmin, point: Vec3.add(origin, Vec3.scale(dir, tmin)) };
        }
      }
      return best;
    },
  };

  // ===================================================================
  // Input
  // ===================================================================
  class Input {
    constructor(canvas) {
      this.canvas = canvas;
      this.down = new Set();
      this.pressed = new Set();
      this.mouseDX = 0;
      this.mouseDY = 0;
      this.mouseButtons = new Set();
      this.mousePressed = new Set();
      this.locked = false;
      addEventListener('keydown', (e) => {
        if (!this.down.has(e.code)) this.pressed.add(e.code);
        this.down.add(e.code);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      });
      addEventListener('keyup', (e) => this.down.delete(e.code));
      addEventListener('blur', () => this.down.clear());
      canvas.addEventListener('mousedown', (e) => {
        this.mouseButtons.add(e.button);
        this.mousePressed.add(e.button);
      });
      addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
      addEventListener('mousemove', (e) => {
        // Captured mouse, or click-and-drag look when capture isn't allowed.
        if (!this.locked && !this.mouseButtons.has(0)) return;
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      });
      document.addEventListener('pointerlockchange', () => {
        this.locked = document.pointerLockElement === canvas;
      });
    }
    isDown(code) { return this.down.has(code); }
    wasPressed(code) { return this.pressed.has(code); }
    wasClicked(button = 0) { return this.mousePressed.has(button); }
    // -1..1 along an axis from two keys sets, e.g. axis(['KeyA'], ['KeyD'])
    axis(neg, pos) {
      return (pos.some((k) => this.down.has(k)) ? 1 : 0) - (neg.some((k) => this.down.has(k)) ? 1 : 0);
    }
    consumeMouse() {
      const d = [this.mouseDX, this.mouseDY];
      this.mouseDX = this.mouseDY = 0;
      return d;
    }
    lockPointer() {
      if (this.locked || !this.canvas.requestPointerLock) return;
      try {
        const p = this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {}); // refused (e.g. sandboxed page): drag-to-look still works
      } catch (e) { /* ignore */ }
    }
    endFrame() {
      this.pressed.clear();
      this.mousePressed.clear();
    }
  }

  // ===================================================================
  // Audio — synthesized blips, no sound files needed
  // ===================================================================
  const Audio = {
    ctx: null,
    volume: 0.3,
    unlock() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone({ freq = 440, to = null, duration = 0.15, type = 'square', volume = 1 } = {}) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
      gain.gain.setValueAtTime(this.volume * volume, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    },
  };

  // ===================================================================
  // Engine — fixed-timestep simulation, variable-rate rendering
  // ===================================================================
  class Engine {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.renderer = new Renderer(canvas);
      this.input = new Input(canvas);
      this.scene = new Scene();
      this.step = 1 / (opts.tickRate || 60);
      this.timeScale = 1;
      this.paused = false;
      this.fps = 0;
      this.onUpdate = null; // optional global hook (dt)
      this._acc = 0;
      this._last = 0;
      this._frames = 0;
      this._fpsTimer = 0;
      this._running = false;
      const unlock = () => Audio.unlock();
      addEventListener('mousedown', unlock);
      addEventListener('keydown', unlock);
    }
    setScene(scene) {
      this.scene = scene;
      return scene;
    }
    start() {
      if (this._running) return;
      this._running = true;
      this._last = performance.now();
      const frame = (now) => {
        if (!this._running) return;
        const elapsed = Math.min((now - this._last) / 1000, 0.25);
        this._last = now;
        this._frames++;
        this._fpsTimer += elapsed;
        if (this._fpsTimer >= 0.5) {
          this.fps = Math.round(this._frames / this._fpsTimer);
          this._frames = 0;
          this._fpsTimer = 0;
        }
        if (!this.paused) {
          this._acc += elapsed * this.timeScale;
          let steps = 0;
          while (this._acc >= this.step && steps < 5) {
            this.scene.update(this.step);
            if (this.onUpdate) this.onUpdate(this.step);
            this.input.endFrame();
            this._acc -= this.step;
            steps++;
          }
          if (steps === 5) this._acc = 0;
        } else {
          this.input.endFrame();
        }
        this.scene._flush(); // newly spawned entities are visible even while paused
        this.renderer.render(this.scene);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    stop() {
      this._running = false;
    }
  }

  const VERSION = '0.1.0';

  global.Forge = { VERSION, Vec3, Mat4, Mesh, Renderer, Component, Entity, Camera, Scene, Physics, Input, Audio, Engine };
})(typeof window !== 'undefined' ? window : globalThis);
