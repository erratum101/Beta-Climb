import { memo, useEffect, useRef, useState } from 'react'

const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const GLOW_LOOP_MS = 12_000

const FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 u_resolution;
uniform vec2 u_size;
uniform float u_time;
uniform float u_radius;

const float PI = 3.14159265359;

float gaussian(float x) {
  return exp(-x * x);
}

// Analytic distance to the rounded outline, with a smooth interior join.
// Without this blend the medial diagonals of wide halos become visible.
float roundedBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - (halfSize - vec2(radius));
  float inner = min(max(q.x, q.y), 0.0);
  float softness = 22.0 * smoothstep(0.0, 14.0, -inner);
  float blend = max(softness - abs(q.x - q.y), 0.0);
  float smoothInner = inner + blend * blend / (4.0 * max(softness, 0.001));
  return length(max(q, 0.0)) + smoothInner - radius;
}

// Project along a ray onto the real rounded boundary. Unlike a nearest-side
// projection, this never jumps from one side to another across inner diagonals.
vec2 projectToContour(vec2 p, vec2 halfSize, float r) {
  vec2 ray = abs(p) / max(length(p), 0.001);
  vec2 a = halfSize - vec2(r);
  float t = min(halfSize.x / max(ray.x, 0.00001), halfSize.y / max(ray.y, 0.00001));
  vec2 hit = ray * t;
  if (hit.x > a.x && hit.y > a.y) {
    // Intersect the ray with the corner circle; the far root is the outline.
    float along = dot(ray, a);
    float across = ray.x * a.y - ray.y * a.x;
    t = along + sqrt(max(r * r - across * across, 0.0));
    hit = ray * t;
  }
  return hit * sign(p);
}

// Walking the actual perimeter: each straight side and each quarter-circle
// contributes its true arc length. Adjacent sections share the same endpoints.
float contourProgress(vec2 p, vec2 halfSize, float r) {
  vec2 a = halfSize - vec2(r);
  vec2 q = abs(p) - a;
  float h = 2.0 * a.x;
  float v = 2.0 * a.y;
  float c = PI * r * 0.5;
  float total = 2.0 * (h + v) + 4.0 * c;
  float s;

  if (q.x > 0.0 && q.y > 0.0) {
    float theta = atan(q.y, q.x);
    if (p.x >= 0.0 && p.y >= 0.0) s = h + r * (PI * 0.5 - theta);
    else if (p.x >= 0.0) s = h + c + v + r * theta;
    else if (p.y < 0.0) s = 2.0 * h + 2.0 * c + v + r * (PI * 0.5 - theta);
    else s = 2.0 * h + 3.0 * c + 2.0 * v + r * theta;
  } else if (q.x > q.y) {
    float y = clamp(p.y, -a.y, a.y);
    if (p.x >= 0.0) s = h + c + a.y - y;
    else s = 2.0 * h + 3.0 * c + v + a.y + y;
  } else {
    float x = clamp(p.x, -a.x, a.x);
    if (p.y >= 0.0) s = a.x + x;
    else s = h + 2.0 * c + v + a.x - x;
  }
  return s / max(total, 1.0);
}

float movingLight(float s, float center, float width) {
  float wrapped = abs(fract(s - center + 0.5) - 0.5);
  return gaussian(wrapped / width);
}

void main() {
  vec2 position = (gl_FragCoord.xy / u_resolution - 0.5) * u_size;
  vec2 halfSize = max(u_size * 0.5 - vec2(1.5), vec2(1.0));
  float radius = min(max(u_radius - 1.5, 1.0), min(halfSize.x, halfSize.y));
  float distanceToEdge = abs(roundedBox(position, halfSize, radius));

  // The main content is never tinted, and most fragments avoid the wave math.
  if (distanceToEdge > 96.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float s = contourProgress(projectToContour(position, halfSize, radius), halfSize, radius);
  // u_time is one normalized 12-second cycle. Integer harmonics keep both
  // the perimeter seam and the temporal loop continuous, including velocity.
  float phase = u_time;
  float angle = 2.0 * PI * phase;
  float breath = 0.5 + 0.5 * sin(4.0 * angle - 0.7);
  float ripple = 0.5 + 0.5 * sin(2.0 * PI * (2.0 * s - 2.0 * phase) + 0.55 * sin(2.0 * PI * (s + phase)));
  float swell = ripple * ripple;

  // Moving crests grow and contract as they flow over each rounded corner.
  float waveA = movingLight(s, phase + 0.12, mix(0.029, 0.075, 0.5 + 0.5 * sin(3.0 * angle)));
  float waveB = movingLight(s, -phase + 0.54, mix(0.035, 0.085, 0.5 + 0.5 * sin(3.0 * angle + 1.8)));
  float waveC = movingLight(s, phase + 0.72, mix(0.045, 0.095, 0.5 + 0.5 * cos(2.0 * angle)));
  // Smooth union avoids a visible crease when neighbouring wave crests meet.
  float crest = 1.0 - (1.0 - waveA) * (1.0 - waveB * 0.87) * (1.0 - waveC * 0.68);
  float energy = clamp(0.06 + 0.24 * breath + 0.38 * swell + 0.72 * crest, 0.0, 1.0);
  float pulse = smoothstep(0.08, 0.92, energy);

  // Crisp luminous core, warm near glow and a feathered ambient halo.
  // Every layer changes both intensity and width continuously.
  float core = gaussian(distanceToEdge / mix(3.0, 8.5, pulse));
  float nearGlow = gaussian((distanceToEdge - 4.0 * pulse) / mix(9.0, 23.0, pulse));
  float aura = gaussian(distanceToEdge / mix(20.0, 43.0, pulse));
  float fade = 1.0 - smoothstep(67.0, 96.0, distanceToEdge);

  float aAura = aura * mix(0.10, 0.40, pulse) * fade;
  float aNear = nearGlow * mix(0.28, 0.92, pulse) * fade;
  float aCore = core * mix(0.52, 1.0, pulse) * fade;

  vec3 deepOrange = vec3(0.91, 0.27, 0.025);
  vec3 orange = vec3(1.0, 0.42, 0.07);
  vec3 brightOrange = mix(vec3(0.992, 0.44, 0.082), vec3(1.0, 0.61, 0.19), pulse);

  // Composite into premultiplied RGBA for a clean, transparent canvas.
  vec3 light = deepOrange * aAura;
  float alpha = aAura;
  light = orange * aNear + light * (1.0 - aNear);
  alpha = aNear + alpha * (1.0 - aNear);
  light = brightOrange * aCore + light * (1.0 - aCore);
  alpha = aCore + alpha * (1.0 - aCore);
  // A fixed sub-level dither reduces colour banding in the dark gradient,
  // without adding flickering noise or tinting fully transparent pixels.
  float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5;
  float ditheredAlpha = clamp(alpha + noise * min(64.0 * alpha, 1.0) / 255.0, 0.0, 1.0);
  gl_FragColor = vec4(light * (ditheredAlpha / max(alpha, 0.00001)), ditheredAlpha);
}
`

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}

function createProgram(gl: WebGLRenderingContext) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
  if (!vertex || !fragment) {
    if (vertex) gl.deleteShader(vertex)
    if (fragment) gl.deleteShader(fragment)
    return null
  }
  const program = gl.createProgram()
  if (program) {
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
  }
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) return program
  if (program) gl.deleteProgram(program)
  return null
}

type GlowGeometry = { width: number; height: number; radius: number }

function readGeometry(element: HTMLElement): GlowGeometry {
  const { clientWidth: width, clientHeight: height } = element
  const radius = Math.min(Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 47, width / 2, height / 2)
  return { width, height, radius }
}

function roundedContour({ width, height, radius }: GlowGeometry) {
  const inset = 1.5
  const right = width - inset
  const bottom = height - inset
  const r = Math.max(0, Math.min(radius - inset, (right - inset) / 2, (bottom - inset) / 2))
  return `M ${inset + r} ${inset} H ${right - r} A ${r} ${r} 0 0 1 ${right} ${inset + r} V ${bottom - r} A ${r} ${r} 0 0 1 ${right - r} ${bottom} H ${inset + r} A ${r} ${r} 0 0 1 ${inset} ${bottom - r} V ${inset + r} A ${r} ${r} 0 0 1 ${inset + r} ${inset} Z`
}

/** GPU-rendered edge light with a rounded-path SVG fallback. */
export const VideoEdgeGlow = memo(function VideoEdgeGlow() {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [geometry, setGeometry] = useState<GlowGeometry | null>(null)

  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const measure = () => {
      const next = readGeometry(wrapper)
      setGeometry(previous => previous?.width === next.width && previous.height === next.height && previous.radius === next.radius ? previous : next)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(wrapper)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    setReady(false)
    let gl: WebGLRenderingContext | null
    try {
      gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power',
      })
    } catch {
      return
    }
    if (!gl) return
    const program = createProgram(gl)
    if (!program) return
    const buffer = gl.createBuffer()
    const position = gl.getAttribLocation(program, 'a_position')
    const resolution = gl.getUniformLocation(program, 'u_resolution')
    const size = gl.getUniformLocation(program, 'u_size')
    const time = gl.getUniformLocation(program, 'u_time')
    const radius = gl.getUniformLocation(program, 'u_radius')
    if (!buffer || position < 0 || !resolution || !size || !time || !radius) {
      if (buffer) gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      return
    }

    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const start = performance.now()
    let frame = 0
    let lastFrame = -Infinity
    let lost = false
    let painted = false
    let width = 0
    let height = 0

    function draw(now: number) {
      if (lost || !width || !height || !gl || gl.isContextLost()) return
      gl.uniform1f(time, motion.matches ? 0 : ((now - start) % GLOW_LOOP_MS) / GLOW_LOOP_MS)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      if (!painted) {
        painted = true
        setReady(true)
      }
    }

    function schedule() {
      if (!lost && !motion.matches && !document.hidden && !frame) {
        frame = requestAnimationFrame(tick)
      }
    }

    function tick(now: number) {
      frame = 0
      if (now - lastFrame >= 1000 / 60 - 1) {
        lastFrame = now
        draw(now)
      }
      schedule()
    }

    function resize() {
      if (!canvas || !gl || lost) return
      width = canvas.clientWidth
      height = canvas.clientHeight
      if (!width || !height) return
      // Retina detail with a bounded fill-rate on large/high-DPI displays.
      const ratio = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(2_800_000 / (width * height)))
      const pixelWidth = Math.max(1, Math.round(width * ratio))
      const pixelHeight = Math.max(1, Math.round(height * ratio))
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight
      gl.viewport(0, 0, pixelWidth, pixelHeight)
      gl.uniform2f(resolution, pixelWidth, pixelHeight)
      gl.uniform2f(size, width, height)
      gl.uniform1f(radius, readGeometry(canvas.parentElement ?? canvas).radius)
      draw(performance.now())
    }

    function updateMotion() {
      cancelAnimationFrame(frame)
      frame = 0
      if (motion.matches) draw(start)
      else schedule()
    }

    function contextLost() {
      lost = true
      cancelAnimationFrame(frame)
      frame = 0
      setReady(false)
    }

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(canvas)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', updateMotion)
    motion.addEventListener('change', updateMotion)
    canvas.addEventListener('webglcontextlost', contextLost)
    resize()
    schedule()

    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', updateMotion)
      motion.removeEventListener('change', updateMotion)
      canvas.removeEventListener('webglcontextlost', contextLost)
      if (!gl.isContextLost()) {
        gl.deleteBuffer(buffer)
        gl.deleteProgram(program)
      }
    }
  }, [])

  const path = geometry && geometry.width > 3 && geometry.height > 3 ? roundedContour(geometry) : null

  return <div ref={wrapperRef} className={`video-progress__glow${ready ? ' is-shader-ready' : ''}`} aria-hidden="true">
    {geometry && path && <svg className="video-progress__glow-fallback" viewBox={`0 0 ${geometry.width} ${geometry.height}`} preserveAspectRatio="none" fill="none">
      {['a', 'b', 'c'].map(pulse => <g key={pulse} className={`video-progress__glow-pulse video-progress__glow-pulse--${pulse}`} strokeLinecap="round">
        <path d={path} pathLength={1000} stroke="#fd7115" strokeWidth={46} className="video-progress__glow-halo" />
        <path d={path} pathLength={1000} stroke="#ff781e" strokeWidth={23} className="video-progress__glow-near" />
        <path d={path} pathLength={1000} stroke="#ff9b43" strokeWidth={9} className="video-progress__glow-core" />
      </g>)}
    </svg>}
    <canvas className="video-progress__glow-canvas" ref={canvasRef} />
  </div>
})
