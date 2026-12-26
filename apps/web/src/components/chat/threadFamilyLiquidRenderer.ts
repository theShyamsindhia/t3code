import { LIQUID_STATIONS } from "@t3tools/client-runtime/state/thread-family-liquid";

export type LiquidRgb = readonly [red: number, green: number, blue: number];

/** One thread's body, or the neck a fork flows through, in CSS pixels from the drawing's corner. */
export interface LiquidShape {
  readonly key: string;
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
  /** A body's half widths and heat by station, or a neck's circles as x, y and radius. */
  readonly outline: Float32Array;
  readonly kind: "body" | "neck";
  readonly strength: number;
  readonly softness: number;
  /** The thread's own colour and its rim; null for the drawing's heat colours. */
  readonly tint: { readonly body: LiquidRgb; readonly rim: LiquidRgb } | null;
}

export interface LiquidScene {
  readonly width: number;
  readonly height: number;
  /** The drawing sits around the middle of its place, so a new height moves its corner. */
  readonly centered: boolean;
  readonly shapes: ReadonlyArray<LiquidShape>;
  readonly dark: boolean;
}

export const NECK_CIRCLES = 10;
/** How far a body's glow reaches past its edge, before softness. */
const GLOW = 14;
const MARGIN = 34;
const CLOSED = -10;
const MAX_PIXEL_RATIO = 2;
const MAX_PIXEL_HEIGHT = 4096;

const QUAD = `#version 300 es
uniform vec4 box;
uniform vec2 size;
out vec2 at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = mix(box.xy, box.zw, corner);
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
}`;

// Every shape adds to one field, so shapes that come close run together. A body's edge is the
// envelope of circles along its middle, which stays round however its width changes.
const FIELD = `#version 300 es
precision highp float;
precision highp sampler2D;
const float SPREAD = 3.6;
const int STATIONS = ${LIQUID_STATIONS};
uniform sampler2D outlines;
uniform int row;
uniform bool neck;
uniform vec4 place; // x, top, bottom, widest
uniform vec2 look; // strength, softness
uniform vec4 body;
uniform vec4 rim;
in vec2 at;
layout(location = 0) out vec4 field; // amount, amount * strength, amount * softness, heat
layout(location = 1) out vec4 bodies;
layout(location = 2) out vec4 rims;

vec3 station(int index) { return texelFetch(outlines, ivec2(index, row), 0).xyz; }

void main() {
  float amount = 0.0;
  float heat = 0.0;
  if (neck) {
    for (int index = 0; index < ${NECK_CIRCLES}; index++) {
      vec3 circle = station(index);
      amount += exp((circle.z - distance(at, circle.xy)) / SPREAD);
    }
  } else {
    vec2 from = at - place.xy;
    float side = clamp(0.5 + from.x / 9.0, 0.0, 1.0);
    float gap = (place.z - place.y) / float(STATIONS - 1);
    int hop = max(1, int(round(1.9 / gap)));
    float stride = gap * float(hop);
    int last = (STATIONS - 1) / hop;
    float reach = max(0.0, place.w) + ${GLOW}.0 * look.y;
    int first = max(0, int(ceil((from.y - reach) / stride)));
    int final = min(last, int(floor((from.y + reach) / stride)));
    float edge = -99.0;
    int nearest = 0;
    for (int index = first; index <= final; index++) {
      vec3 here = station(index * hop);
      float depth = mix(here.x, here.y, side) - length(vec2(from.x, from.y - float(index) * stride));
      if (depth > edge) { edge = depth; nearest = index; }
    }
    if (nearest > 0 && nearest < last) {
      vec3 above = station((nearest - 1) * hop);
      vec3 below = station((nearest + 1) * hop);
      float a = mix(above.x, above.y, side) - length(vec2(from.x, from.y - float(nearest - 1) * stride));
      float b = mix(below.x, below.y, side) - length(vec2(from.x, from.y - float(nearest + 1) * stride));
      float bend = 2.0 * edge - a - b;
      if (bend > 1e-4) edge += min(1.0, (b - a) * (b - a) / (8.0 * bend));
    }
    float along = clamp(from.y / gap, 0.0, float(STATIONS) - 1.001);
    vec3 here = mix(station(int(along)), station(int(along) + 1), fract(along));
    float halfWidth = mix(here.x, here.y, side);
    // The circle level with this pixel, or a neck thinner than the stride would come out dotted.
    if (from.y >= 0.0 && from.y <= place.z - place.y) edge = max(edge, halfWidth - abs(from.x));
    amount = exp(edge / SPREAD);
    if (edge > 0.0) {
      float inside = halfWidth > 0.0 ? max(0.0, 1.0 - from.x * from.x / (halfWidth * halfWidth)) : 0.0;
      heat = pow(inside, 1.5) * here.z * look.x * look.x * min(1.0, edge / 2.5) * 1.15;
    }
  }
  if (amount < 0.012) discard;
  field = vec4(amount, amount * look.x, amount * look.y, heat);
  bodies = body * amount;
  rims = rim * amount;
}`;

const INK = `#version 300 es
precision highp float;
precision highp sampler2D;
const float SPREAD = 3.6;
uniform sampler2D fieldMap;
uniform sampler2D bodyMap;
uniform sampler2D rimMap;
uniform bool dark;
out vec4 ink;

vec4 rimAt(float edge) {
  vec4 colors[6] = vec4[6](
    dark ? vec4(0.745, 0.235, 0.157, 0.0) : vec4(1.0, 0.886, 0.431, 0.0),
    dark ? vec4(0.886, 0.329, 0.204, 0.34) : vec4(1.0, 0.831, 0.361, 0.42),
    dark ? vec4(1.0, 0.549, 0.298, 0.94) : vec4(1.0, 0.62, 0.259, 0.92),
    vec4(0.957, 0.322, 0.588, 1.0),
    vec4(0.62, 0.329, 0.933, 1.0),
    vec4(0.282, 0.408, 0.965, 1.0)
  );
  float stops[6] = float[6](8.0, 4.6, 2.3, 0.5, -1.2, -2.8);
  for (int index = 0; index < 5; index++) {
    if (edge >= stops[index + 1])
      return mix(colors[index + 1], colors[index], clamp((edge - stops[index + 1]) / (stops[index] - stops[index + 1]), 0.0, 1.0));
  }
  return colors[5];
}

vec3 coreAt(float heat) {
  vec3 low = mix(vec3(0.282, 0.463, 0.973), vec3(0.282, 0.612, 1.0), clamp(heat / 0.3, 0.0, 1.0));
  vec3 mid = mix(low, vec3(0.549, 0.831, 1.0), clamp((heat - 0.3) / 0.32, 0.0, 1.0));
  return mix(mid, vec3(1.0), clamp((heat - 0.62) / 0.38, 0.0, 1.0));
}

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  vec4 field = texelFetch(fieldMap, pixel, 0);
  if (field.x < 0.012) discard;
  float edge = -SPREAD * log(field.x) * field.x / field.z;
  if (edge >= 8.0) discard;
  float heat = min(1.0, field.w);
  vec4 outer = rimAt(edge);
  vec3 color = mix(outer.rgb, coreAt(heat), clamp((-edge - 0.8) / 2.6, 0.0, 1.0));
  vec4 body = texelFetch(bodyMap, pixel, 0);
  if (body.a > 0.001) {
    vec3 own = mix(body.rgb / body.a, vec3(1.0), heat * heat * 0.92);
    vec3 ownRim = texelFetch(rimMap, pixel, 0).rgb / body.a;
    color = mix(color, mix(own, ownRim, clamp((edge + 2.4) / 5.0, 0.0, 1.0)), min(1.0, body.a / field.x));
  }
  float alpha = outer.a * min(1.0, field.y / field.x);
  ink = vec4(color * alpha, alpha);
}`;

const lerp = (from: number, to: number, share: number) => from + (to - from) * share;

/** The same shape drained of its liquid, to grow from or shrink into. */
function drained(shape: LiquidShape): LiquidShape {
  const outline = shape.outline.slice();
  for (let index = 0; index < outline.length; index += 3) {
    if (shape.kind === "neck") outline[index + 2] = CLOSED;
    else outline.fill(CLOSED, index, index + 2).fill(0, index + 2, index + 3);
  }
  return { ...shape, outline };
}

function between(from: LiquidShape, to: LiquidShape, share: number): LiquidShape {
  return {
    ...to,
    x: lerp(from.x, to.x, share),
    top: lerp(from.top, to.top, share),
    bottom: lerp(from.bottom, to.bottom, share),
    strength: lerp(from.strength, to.strength, share),
    softness: lerp(from.softness, to.softness, share),
    outline: to.outline.map((value, index) => lerp(from.outline[index]!, value, share)),
  };
}

function moved(shape: LiquidShape, by: number): LiquidShape {
  if (shape.kind === "body") return { ...shape, top: shape.top + by, bottom: shape.bottom + by };
  return {
    ...shape,
    outline: shape.outline.map((value, index) => (index % 3 === 1 ? value + by : value)),
  };
}

/** The part of the drawing a shape can touch, glow included. */
function bounds(shape: LiquidShape) {
  const glow = GLOW * shape.softness;
  if (shape.kind === "body") {
    let widest = 0;
    for (let index = 0; index < shape.outline.length; index += 3) {
      widest = Math.max(widest, shape.outline[index]!, shape.outline[index + 1]!);
    }
    const reach = widest + glow;
    return {
      widest,
      left: shape.x - reach,
      right: shape.x + reach,
      top: shape.top - glow,
      bottom: shape.bottom + glow,
    };
  }
  const box = { widest: 0, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (let index = 0; index < shape.outline.length; index += 3) {
    const reach = Math.max(0, shape.outline[index + 2]!) + glow;
    box.left = Math.min(box.left, shape.outline[index]! - reach);
    box.right = Math.max(box.right, shape.outline[index]! + reach);
    box.top = Math.min(box.top, shape.outline[index + 1]! - reach);
    box.bottom = Math.max(box.bottom, shape.outline[index + 1]! + reach);
  }
  return box;
}

function link(gl: WebGL2RenderingContext, fragment: string, uniforms: ReadonlyArray<string>) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, QUAD],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const at = new Map(uniforms.map((name) => [name, gl.getUniformLocation(program, name)]));
  return { program, at: (name: string) => at.get(name) ?? null };
}

function texture(gl: WebGL2RenderingContext) {
  const created = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, created);
  for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
    gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
  }
  for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
  }
  return created;
}

/** What one graphics context holds; built again after the browser takes the context away. */
function prepare(gl: WebGL2RenderingContext) {
  // Half floats hold the sum of many shapes; without them there is no drawing.
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float"))
    return null;
  const field = link(gl, FIELD, [
    "box",
    "size",
    "outlines",
    "row",
    "neck",
    "place",
    "look",
    "body",
    "rim",
  ]);
  const ink = link(gl, INK, ["box", "size", "fieldMap", "bodyMap", "rimMap", "dark"]);
  if (field === null || ink === null) return null;
  const outlines = texture(gl);
  const layers = [texture(gl), texture(gl), texture(gl)];
  const buffer = gl.createFramebuffer();
  let width = 0;
  let height = 0;
  return {
    field,
    ink,
    outlines,
    layers,
    buffer,
    resize(nextWidth: number, nextHeight: number) {
      if (nextWidth === width && nextHeight === height) return true;
      width = nextWidth;
      height = nextHeight;
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      for (const [index, layer] of layers.entries()) {
        gl.bindTexture(gl.TEXTURE_2D, layer);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0 + index,
          gl.TEXTURE_2D,
          layer,
          0,
        );
      }
      gl.drawBuffers(layers.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    },
    dispose() {
      gl.deleteProgram(field.program);
      gl.deleteProgram(ink.program);
      for (const each of [outlines, ...layers]) gl.deleteTexture(each);
      gl.deleteFramebuffer(buffer);
    },
  };
}

/**
 * Draws bodies of liquid that run together, on the graphics chip. It paints when it is shown a new
 * scene and while shapes move to it, never otherwise. Null where the browser cannot.
 */
export function createLiquidRenderer(canvas: HTMLCanvasElement, onLost: () => void) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false });
  if (gl === null) return null;
  let parts = prepare(gl);
  if (parts === null) return null;
  const view = canvas.ownerDocument.defaultView ?? window;
  let scene: LiquidScene | null = null;
  let current = new Map<string, LiquidShape>();
  let frame = 0;
  let extent = { top: 0, height: 0 };

  const paint = (shapes: ReadonlyArray<LiquidShape>, { width, dark }: LiquidScene) => {
    if (parts === null || gl.isContextLost()) return;
    const ratio = Math.min(
      MAX_PIXEL_RATIO,
      view.devicePixelRatio || 1,
      MAX_PIXEL_HEIGHT / extent.height,
    );
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(extent.height * ratio));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${extent.height}px`;
    }
    canvas.style.top = `${extent.top}px`;
    if (!parts.resize(pixelWidth, pixelHeight)) return onLost();
    const { field, ink, outlines, layers, buffer } = parts;

    const stations = new Float32Array(shapes.length * LIQUID_STATIONS * 4);
    for (const [row, { outline }] of shapes.entries()) {
      for (let index = 0; index * 3 < outline.length; index += 1) {
        stations.set(
          outline.subarray(index * 3, index * 3 + 3),
          (row * LIQUID_STATIONS + index) * 4,
        );
      }
    }
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, outlines);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      LIQUID_STATIONS,
      Math.max(1, shapes.length),
      0,
      gl.RGBA,
      gl.FLOAT,
      shapes.length > 0 ? stations : null,
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(field.program);
    gl.uniform1i(field.at("outlines"), 0);
    gl.uniform2f(field.at("size"), width, extent.height);
    for (const [row, shape] of shapes.entries()) {
      const box = bounds(shape);
      const { tint } = shape;
      gl.uniform4f(field.at("box"), box.left, box.top, box.right, box.bottom);
      gl.uniform1i(field.at("row"), row);
      gl.uniform1i(field.at("neck"), shape.kind === "neck" ? 1 : 0);
      gl.uniform4f(field.at("place"), shape.x, shape.top, shape.bottom, box.widest);
      gl.uniform2f(field.at("look"), shape.strength, shape.softness);
      if (tint === null) {
        gl.uniform4f(field.at("body"), 0, 0, 0, 0);
        gl.uniform4f(field.at("rim"), 0, 0, 0, 0);
      } else {
        gl.uniform4f(field.at("body"), ...tint.body, 1);
        gl.uniform4f(field.at("rim"), ...tint.rim, 1);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(ink.program);
    for (const [index, name] of ["fieldMap", "bodyMap", "rimMap"].entries()) {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, layers[index]!);
      gl.uniform1i(ink.at(name), index);
    }
    gl.uniform1i(ink.at("dark"), dark ? 1 : 0);
    gl.uniform2f(ink.at("size"), 1, 1);
    gl.uniform4f(ink.at("box"), 0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  /** Shapes are placed from the drawing's corner; the canvas reaches past it for the glow. */
  const draw = (shapes: ReadonlyArray<LiquidShape>, next: LiquidScene) =>
    paint(
      shapes.map((shape) => moved(shape, -extent.top)),
      next,
    );
  const settle = (next: LiquidScene) => {
    current = new Map(next.shapes.map((shape) => [shape.key, shape]));
    extent = reach(next.shapes);
    draw(next.shapes, next);
  };
  const reach = (shapes: ReadonlyArray<LiquidShape>) => {
    const boxes = shapes.map(bounds);
    const top = Math.floor(Math.min(0, ...boxes.map((box) => box.top)) - MARGIN / 2);
    return {
      top,
      height: Math.ceil(Math.max(1, ...boxes.map((box) => box.bottom)) + MARGIN / 2) - top,
    };
  };

  const restore = () => {
    parts = prepare(gl);
    if (parts === null) onLost();
    else if (scene !== null) settle(scene);
  };
  const lost = (event: Event) => {
    event.preventDefault();
    view.cancelAnimationFrame(frame);
    parts = null;
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restore);

  return {
    /** Moves to `next` over `milliseconds`, or shows it at once when that is 0. */
    show(next: LiquidScene, milliseconds: number) {
      view.cancelAnimationFrame(frame);
      const jumped = scene !== null && next.centered ? (next.height - scene.height) / 2 : 0;
      scene = next;
      if (milliseconds <= 0) return settle(next);
      const goals = new Map(next.shapes.map((shape) => [shape.key, shape]));
      const moves = [
        ...next.shapes.map((to) => {
          const from = current.get(to.key);
          return { from: from === undefined ? drained(to) : moved(from, jumped), to };
        }),
        ...[...current.values()]
          .filter((shape) => !goals.has(shape.key))
          .map((shape) => {
            const from = moved(shape, jumped);
            return { from, to: drained(from) };
          }),
      ];
      extent = reach(moves.flatMap(({ from, to }) => [from, to]));
      const start = view.performance.now();
      const step = (now: number) => {
        const share = Math.min(1, Math.max(0, (now - start) / milliseconds));
        if (share >= 1) return settle(next);
        const eased = 1 - (1 - share) ** 3;
        const shapes = moves.map(({ from, to }) => between(from, to, eased));
        current = new Map(shapes.map((shape) => [shape.key, shape]));
        draw(shapes, next);
        frame = view.requestAnimationFrame(step);
      };
      step(start);
    },
    dispose() {
      view.cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restore);
      parts?.dispose();
      parts = null;
    },
  };
}
