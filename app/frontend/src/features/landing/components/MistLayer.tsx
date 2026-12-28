import { useEffect, useRef, useState } from 'react'
import { useBook } from '@/features/landing/book.context'
import { cn } from '@/lib/cn'

/**
 * Drifting mist along the bottom of the hero ("Mây" — cloud). A small WebGL fragment shader paints
 * domain-warped fractal noise: dense, billowing cloud at the bottom edge that thins upward along a
 * ragged top, drifting slowly sideways. It renders at half resolution (mist is soft anyway), only
 * while the hero is open and the tab is visible; reduced motion gets one still frame, and browsers
 * without WebGL get a plain white gradient.
 */

const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`

const FRAGMENT = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_flip;   // 1.0: dense along the top edge instead of the bottom
uniform float u_seed;   // offsets the noise so two layers never mirror each other
uniform float u_strength;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    value += amplitude * noise(p);
    p = turn * p;
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;            // y = 0 at the dense edge
  uv.y = mix(uv.y, 1.0 - uv.y, u_flip);
  vec2 p = vec2(uv.x * u_res.x / u_res.y, uv.y) * 2.4 + vec2(u_seed, 0.0);
  float t = u_time * 0.03;

  // Domain warping: the noise is sampled through another noise field, which gives billows.
  vec2 q = vec2(fbm(p + vec2(t, 0.0)), fbm(p + vec2(-0.7 * t, 0.3 * t) + 5.2));
  vec2 r = vec2(fbm(p + 3.0 * q + vec2(1.7 * t, 9.2)), fbm(p + 3.0 * q + vec2(8.3, -1.1 * t)));
  float cloud = fbm(p * 1.2 + 2.4 * r);

  // A ragged, billowing top edge: thick at the bottom, thinning upward.
  float top = 0.74 + 0.36 * (cloud - 0.5);
  float body = smoothstep(top, top - 0.42, uv.y);
  float density = clamp(body * (0.6 + 1.05 * cloud), 0.0, 1.0);
  density = mix(density, 1.0, smoothstep(0.16, 0.0, uv.y));   // solid at the very bottom

  // Light from above: billow tops white, hollows and undersides a cool slate so the mist reads on white.
  float light = smoothstep(0.32, 0.82, cloud + 0.18 * uv.y);
  vec3 shade = mix(vec3(0.76, 0.80, 0.87), vec3(1.0), light);
  density *= u_strength;
  gl_FragColor = vec4(shade * density, density);           // premultiplied alpha
}
`

const RESOLUTION_SCALE = 0.5

function supportsWebGL() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl'))
  } catch {
    return false
  }
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
}

const placements = {
  bottom: { box: 'bottom-0 h-[60%]', flip: 0, seed: 0, strength: 1 },
  top: { box: 'top-0 h-[32%]', flip: 1, seed: 17.3, strength: 0.85 },
} as const

export function MistLayer({ position = 'bottom' }: { position?: keyof typeof placements }) {
  const placement = placements[position]
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [fallback] = useState(() => !supportsWebGL())
  const { bookMode, activeId } = useBook()
  const pageOpen = !bookMode || activeId === 'gioi-thieu'

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, alpha: true })
    const vertex = gl && compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = gl && compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl?.createProgram()
    if (!gl || !vertex || !fragment || !program) return
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'a_pos')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const resolution = gl.getUniformLocation(program, 'u_res')
    const time = gl.getUniformLocation(program, 'u_time')
    gl.uniform1f(gl.getUniformLocation(program, 'u_flip'), placement.flip)
    gl.uniform1f(gl.getUniformLocation(program, 'u_seed'), placement.seed)
    gl.uniform1f(gl.getUniformLocation(program, 'u_strength'), placement.strength)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let visible = true
    let frame = 0
    const start = performance.now()

    const draw = (now: number) => {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(resolution, canvas.width, canvas.height)
      gl.uniform1f(time, (now - start) / 1000 + 40)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    const loop = (now: number) => {
      draw(now)
      frame = requestAnimationFrame(loop)
    }
    const run = () => {
      cancelAnimationFrame(frame)
      if (reduced || !visible || !pageOpen || document.hidden) {
        draw(start)
        return
      }
      frame = requestAnimationFrame(loop)
    }

    const resize = new ResizeObserver(() => {
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * RESOLUTION_SCALE))
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * RESOLUTION_SCALE))
      draw(performance.now())
    })
    resize.observe(canvas)
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      run()
    })
    intersection.observe(canvas)
    document.addEventListener('visibilitychange', run)
    run()

    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', run)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vertex)
      gl.deleteShader(fragment)
    }
  }, [pageOpen, placement])

  return (
    <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 z-30', placement.box)}>
      {fallback ? (
        <div className={cn('h-full w-full from-white via-white/70 to-transparent', position === 'top' ? 'bg-linear-to-b' : 'bg-linear-to-t')} />
      ) : (
        <canvas ref={canvasRef} className="block h-full w-full" />
      )}
    </div>
  )
}
