import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import gsap from 'gsap'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { palette } from '@/features/landing/components/robot/robot.palette'

const MAX_YAW = THREE.MathUtils.degToRad(40)
const MAX_PITCH = THREE.MathUtils.degToRad(20)
const HEAD_LAMBDA = 5
const EYE_LAMBDA = 14
const BLINK_MS = 170
const EYES_Y = 0.74
const SMILE_MS = 1800
const SHY_MS = 2600
const PET_COOLDOWN_MS = 2200

type LookTarget = { yaw: number; pitch: number; happy: boolean }

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/** A rounded box geometry owned by the component that made it. */
function useRoundedBox(width: number, height: number, depth: number, radius: number) {
  const geometry = useMemo(() => new RoundedBoxGeometry(width, height, depth, 5, radius), [width, height, depth, radius])
  useEffect(() => () => geometry.dispose(), [geometry])
  return geometry
}

function useHeart() {
  const geometry = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(0, -0.5)
    shape.bezierCurveTo(-0.15, -0.35, -0.6, -0.1, -0.6, 0.2)
    shape.bezierCurveTo(-0.6, 0.5, -0.25, 0.62, 0, 0.35)
    shape.bezierCurveTo(0.25, 0.62, 0.6, 0.5, 0.6, 0.2)
    shape.bezierCurveTo(0.6, -0.1, 0.15, -0.35, 0, -0.5)
    return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 4 })
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  return geometry
}

/** Pointer, touch and "look at the sign-in button" targets, translated into head angles. */
function useLookTarget(reduced: boolean) {
  const target = useRef<LookTarget>({ yaw: 0, pitch: 0, happy: false })
  const blinkAt = useRef(0)
  const smileUntil = useRef(0)
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => {
    if (reduced) {
      target.current = { yaw: 0, pitch: 0, happy: false }
      invalidate()
      return
    }

    const canvas = gl.domElement
    let pinned: Element | null = null

    const aimAt = (x: number, y: number) => {
      const rect = canvas.getBoundingClientRect()
      const headX = rect.left + rect.width / 2
      const headY = rect.top + rect.height * 0.32
      const nx = THREE.MathUtils.clamp((x - headX) / (window.innerWidth * 0.5), -1, 1)
      const ny = THREE.MathUtils.clamp((headY - y) / (window.innerHeight * 0.5), -1, 1)
      target.current.yaw = nx * MAX_YAW
      target.current.pitch = -ny * MAX_PITCH
      invalidate()
    }
    const aimAtElement = (element: Element) => {
      const rect = element.getBoundingClientRect()
      aimAt(rect.left + rect.width / 2, rect.top + rect.height / 2)
    }
    const lookTargetOf = (node: EventTarget | null) =>
      node instanceof Element ? node.closest('[data-robot-look]') : null

    const onPointer = (event: PointerEvent) => {
      if (!pinned) aimAt(event.clientX, event.clientY)
    }
    const onOver = (event: Event) => {
      const hit = lookTargetOf(event.target)
      if (!hit) return
      pinned = hit
      target.current.happy = true
      aimAtElement(hit)
    }
    const onOut = (event: PointerEvent | FocusEvent) => {
      const hit = lookTargetOf(event.target)
      if (!hit || hit !== pinned || hit.contains(event.relatedTarget as Node | null)) return
      pinned = null
      target.current.happy = false
      if (event instanceof PointerEvent) aimAt(event.clientX, event.clientY)
      else invalidate()
    }

    let blinkTimer = 0
    const scheduleBlink = () => {
      blinkTimer = window.setTimeout(() => {
        blinkAt.current = performance.now()
        invalidate()
        scheduleBlink()
      }, 2600 + Math.random() * 3200)
    }
    scheduleBlink()

    let smileTimer = 0
    let smileEndTimer = 0
    const scheduleSmile = () => {
      smileTimer = window.setTimeout(() => {
        smileUntil.current = performance.now() + SMILE_MS
        invalidate()
        smileEndTimer = window.setTimeout(invalidate, SMILE_MS)
        scheduleSmile()
      }, 5000 + Math.random() * 4000)
    }
    scheduleSmile()

    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('pointerdown', onPointer, { passive: true })
    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('focusin', onOver)
    document.addEventListener('focusout', onOut)
    return () => {
      window.clearTimeout(blinkTimer)
      window.clearTimeout(smileTimer)
      window.clearTimeout(smileEndTimer)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('focusin', onOver)
      document.removeEventListener('focusout', onOut)
    }
  }, [gl, invalidate, reduced])

  return { target, blinkAt, smileUntil }
}

/**
 * One eye. The round glowing eye blinks; when Mira smiles it folds into a "^" arc.
 */
function Eye({
  side,
  roundRef,
  smileRef,
}: {
  side: 1 | -1
  roundRef: RefObject<THREE.Group | null>
  smileRef: RefObject<THREE.Mesh | null>
}) {
  return (
    <group position={[0.28 * side, 0, 0]}>
      <group ref={roundRef}>
        <mesh scale={[1, 1.25, 0.4]}>
          <sphereGeometry args={[0.15, 32, 24]} />
          <meshStandardMaterial color={palette.indigo300} emissive={palette.indigo400} emissiveIntensity={0.9} roughness={0.3} />
        </mesh>
        <mesh position={[-0.05, 0.07, 0.07]}>
          <sphereGeometry args={[0.045, 16, 12]} />
          <meshBasicMaterial color={palette.white} />
        </mesh>
        <mesh position={[0.05, -0.06, 0.06]}>
          <sphereGeometry args={[0.022, 12, 8]} />
          <meshBasicMaterial color={palette.white} />
        </mesh>
      </group>
      <mesh ref={smileRef} position={[0, -0.04, 0.04]} scale={0}>
        <torusGeometry args={[0.12, 0.03, 12, 32, Math.PI]} />
        <meshStandardMaterial color={palette.indigo300} emissive={palette.indigo400} emissiveIntensity={0.9} roughness={0.3} />
      </mesh>
      {/* lashes on the outer corner */}
      {[
        [0.12, 0.17, 0.5],
        [0.165, 0.11, 0.95],
        [0.18, 0.04, 1.35],
      ].map(([x, y, angle]) => (
        <mesh key={x} position={[x * side, y, 0.03]} rotation={[0, 0, -angle * side]}>
          <boxGeometry args={[0.028, 0.1, 0.02]} />
          <meshBasicMaterial color={palette.white} />
        </mesh>
      ))}
    </group>
  )
}

type Vec3 = [number, number, number]

/** A capsule running from one joint to another, so arms can be placed by where they start and end. */
function Limb({ from, to, radius }: { from: Vec3; to: Vec3; radius: number }) {
  const { position, quaternion, length } = useMemo(() => {
    const start = new THREE.Vector3(...from)
    const end = new THREE.Vector3(...to)
    const direction = end.clone().sub(start)
    return {
      position: start.clone().add(end).multiplyScalar(0.5),
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()),
      length: direction.length(),
    }
  }, [from, to])

  return (
    <mesh position={position} quaternion={quaternion}>
      <capsuleGeometry args={[radius, Math.max(0.01, length - radius), 8, 16]} />
      <meshStandardMaterial color={palette.white} roughness={0.45} />
    </mesh>
  )
}

/**
 * Rubbing detection: the pointer has to move back and forth across Mira's head a few times
 * within a short window before it counts as a pat.
 */
function usePetting(onPet: () => void) {
  const rub = useRef({ lastX: 0, dir: 0, turns: 0, distance: 0, start: 0, cooldownUntil: 0, tracking: false })

  const onMove = (event: ThreeEvent<PointerEvent>) => {
    const r = rub.current
    const now = performance.now()
    const x = event.nativeEvent.clientX
    if (!r.tracking || now - r.start > 1500) {
      Object.assign(r, { lastX: x, dir: 0, turns: 0, distance: 0, start: now, tracking: true })
      return
    }
    const dx = x - r.lastX
    r.lastX = x
    if (Math.abs(dx) < 2) return
    const dir = Math.sign(dx)
    if (r.dir !== 0 && dir !== r.dir) r.turns += 1
    r.dir = dir
    r.distance += Math.abs(dx)
    if (r.turns >= 3 && r.distance > 120 && now > r.cooldownUntil) {
      r.cooldownUntil = now + PET_COOLDOWN_MS
      r.tracking = false
      onPet()
    }
  }
  const onLeave = () => {
    rub.current.tracking = false
  }
  return { onMove, onLeave }
}

/** Shows a hand cursor while the pointer is over Mira's head, on the canvas that received the event. */
function setCursor(event: ThreeEvent<PointerEvent>, cursor: string) {
  const canvas = event.nativeEvent.target
  if (canvas instanceof HTMLElement) canvas.style.cursor = cursor
}

function Robot({ reduced, onPet }: { reduced: boolean; onPet: () => void }) {
  const head = useRef<THREE.Group>(null)
  const leftArm = useRef<THREE.Group>(null)
  const blushes = useRef<(THREE.Mesh | null)[]>([])
  const shyUntil = useRef(0)
  const pose = useRef({ lift: 0, wave: 0 })
  const invalidate = useThree((state) => state.invalidate)
  const eyes = useRef<THREE.Group>(null)
  const leftRound = useRef<THREE.Group>(null)
  const rightRound = useRef<THREE.Group>(null)
  const leftSmile = useRef<THREE.Mesh>(null)
  const rightSmile = useRef<THREE.Mesh>(null)
  const mouth = useRef<THREE.Mesh>(null)
  const smile = useRef(0)
  const { target, blinkAt, smileUntil } = useLookTarget(reduced)

  const headGeometry = useRoundedBox(1.6, 1.25, 1.25, 0.5)
  const visorGeometry = useRoundedBox(1.26, 0.84, 0.2, 0.09)
  const heartGeometry = useHeart()

  // Greeting: Mira raises her left hand and waves a few times when she first appears.
  useEffect(() => {
    if (reduced) return
    const wave = pose.current
    const timeline = gsap.timeline({ delay: 0.7, onUpdate: invalidate, onComplete: invalidate })
    timeline
      .to(wave, {
        lift: 1,
        duration: 0.6,
        ease: 'power3.out',
        onStart: () => {
          smileUntil.current = performance.now() + 2300
        },
      })
      .fromTo(wave, { wave: -0.2 }, { wave: 0.2, duration: 0.24, ease: 'sine.inOut', yoyo: true, repeat: 5 })
      .to(wave, { wave: 0, lift: 0, duration: 0.6, ease: 'power2.inOut' })
    return () => {
      timeline.kill()
    }
  }, [invalidate, reduced, smileUntil])

  const shyTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(shyTimer.current), [])
  const petting = usePetting(() => {
    shyUntil.current = performance.now() + SHY_MS
    window.clearTimeout(shyTimer.current)
    shyTimer.current = window.setTimeout(invalidate, SHY_MS + 30)
    invalidate()
    onPet()
  })

  useFrame((state, delta) => {
    if (
      !head.current || !eyes.current || !mouth.current ||
      !leftRound.current || !rightRound.current || !leftSmile.current || !rightSmile.current
    ) return
    const dt = Math.min(delta, 0.1)
    const now = performance.now()
    const shy = now < shyUntil.current
    // Shy: she looks down and away with a little tilt, whatever the pointer is doing.
    const yaw = shy ? -0.45 : target.current.yaw
    const pitch = shy ? 0.26 : target.current.pitch
    const roll = shy ? 0.2 : -yaw * 0.18
    const happy = target.current.happy || shy

    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, yaw, HEAD_LAMBDA, dt)
    head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, pitch, HEAD_LAMBDA, dt)
    head.current.rotation.z = THREE.MathUtils.damp(head.current.rotation.z, roll, HEAD_LAMBDA, dt)

    if (leftArm.current) {
      leftArm.current.rotation.z = -2.35 * pose.current.lift + pose.current.wave
      leftArm.current.rotation.x = -0.35 * pose.current.lift
    }

    for (const blush of blushes.current) {
      if (!blush) continue
      const material = blush.material as THREE.MeshBasicMaterial
      material.opacity = THREE.MathUtils.damp(material.opacity, shy ? 0.95 : 0.55, 8, dt)
      blush.scale.setScalar(THREE.MathUtils.damp(blush.scale.x, shy ? 1.4 : 1, 8, dt))
    }
    eyes.current.position.x = THREE.MathUtils.damp(eyes.current.position.x, (yaw / MAX_YAW) * 0.06, EYE_LAMBDA, dt)
    eyes.current.position.y = THREE.MathUtils.damp(eyes.current.position.y, EYES_Y - (pitch / MAX_PITCH) * 0.04, EYE_LAMBDA, dt)

    const smiling = happy || now < smileUntil.current
    const smileTarget = smiling ? 1 : 0
    smile.current = THREE.MathUtils.damp(smile.current, smileTarget, 12, dt)
    const sinceBlink = now - blinkAt.current
    const blink = sinceBlink < BLINK_MS ? 1 - Math.sin((sinceBlink / BLINK_MS) * Math.PI) * 0.92 : 1
    const open = 1 - smile.current
    const roundY = Math.max(0.001, open * blink)
    const roundX = Math.max(0.001, 1 - smile.current * smile.current)
    const showRound = open > 0.08
    const arc = Math.max(0.001, smile.current)
    for (const round of [leftRound.current, rightRound.current]) {
      round.visible = showRound
      round.scale.set(roundX, roundY, 1)
    }
    leftSmile.current.scale.setScalar(arc)
    rightSmile.current.scale.setScalar(arc)
    mouth.current.scale.set(1 + smile.current * 0.45, 1 + smile.current * 0.3, 1)

    const settling =
      Math.abs(head.current.rotation.y - yaw) > 0.0005 ||
      Math.abs(head.current.rotation.x - pitch) > 0.0005 ||
      Math.abs(smile.current - smileTarget) > 0.002 ||
      Math.abs((blushes.current[0]?.scale.x ?? 1) - (shy ? 1.4 : 1)) > 0.002 ||
      sinceBlink < BLINK_MS
    if (settling) state.invalidate()
  })

  return (
    <group position={[0, 0, -0.55]}>
      {/* body: a little flared dress shape */}
      <mesh position={[0, 1.25, 0]}>
        <cylinderGeometry args={[0.6, 0.88, 1.2, 48]} />
        <meshStandardMaterial color={palette.white} roughness={0.45} />
      </mesh>
      <mesh position={[0, 1.86, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.46, 0.07, 16, 48]} />
        <meshStandardMaterial color={palette.slate300} roughness={0.5} />
      </mesh>
      <mesh geometry={heartGeometry} position={[0, 1.5, 0.66]} rotation={[-0.19, 0, 0]} scale={0.24}>
        <meshStandardMaterial color={palette.indigo400} emissive={palette.indigo500} emissiveIntensity={0.35} roughness={0.35} />
      </mesh>

      {/* shoulders and arms; the right hand holds a small book */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[0.66 * side, 1.7, 0]}>
          <sphereGeometry args={[0.16, 24, 16]} />
          <meshStandardMaterial color={palette.slate300} roughness={0.5} />
        </mesh>
      ))}
      {/* left arm pivots at the shoulder: it rests on the counter and lifts to wave */}
      <group ref={leftArm} position={[-0.68, 1.68, 0.05]}>
        <Limb from={[0, 0, 0]} to={[-0.28, -0.48, 0.45]} radius={0.12} />
        <mesh position={[-0.3, -0.51, 0.5]}>
          <sphereGeometry args={[0.12, 20, 16]} />
          <meshStandardMaterial color={palette.white} roughness={0.45} />
        </mesh>
      </group>

      {/* right hand holds a small book out in front, clear of the body */}
      <Limb from={[0.68, 1.68, 0.05]} to={[0.9, 1.42, 0.42]} radius={0.12} />
      <group position={[1.0, 1.36, 0.6]} rotation={[0.12, -0.55, 0.06]}>
        <mesh>
          <boxGeometry args={[0.42, 0.56, 0.12]} />
          <meshStandardMaterial color={palette.indigo500} roughness={0.6} />
        </mesh>
        <mesh position={[0.02, 0, 0.005]}>
          <boxGeometry args={[0.39, 0.52, 0.125]} />
          <meshStandardMaterial color={palette.white} roughness={0.8} />
        </mesh>
      </group>
      <mesh position={[0.9, 1.4, 0.47]}>
        <sphereGeometry args={[0.11, 20, 16]} />
        <meshStandardMaterial color={palette.white} roughness={0.45} />
      </mesh>

      {/* head pivots at the neck */}
      <group
        ref={head}
        position={[0, 1.95, 0]}
        onPointerMove={petting.onMove}
        onPointerOver={(event) => setCursor(event, 'grab')}
        onPointerOut={(event) => {
          setCursor(event, '')
          petting.onLeave()
        }}
      >
        <mesh position={[0, 0.05, 0]}>
          <cylinderGeometry args={[0.18, 0.2, 0.2, 24]} />
          <meshStandardMaterial color={palette.slate300} roughness={0.5} />
        </mesh>
        <mesh geometry={headGeometry} position={[0, 0.72, 0]}>
          <meshStandardMaterial color={palette.white} roughness={0.4} />
        </mesh>
        <mesh geometry={visorGeometry} position={[0, 0.68, 0.55]}>
          <meshStandardMaterial color={palette.slate800} roughness={0.25} />
        </mesh>

        <group ref={eyes} position={[0, EYES_Y, 0.66]}>
          <Eye side={-1} roundRef={leftRound} smileRef={leftSmile} />
          <Eye side={1} roundRef={rightRound} smileRef={rightSmile} />
        </group>

        {[-1, 1].map((side) => (
          <mesh
            key={side}
            ref={(node) => {
              blushes.current[side === -1 ? 0 : 1] = node
            }}
            position={[0.44 * side, 0.5, 0.661]}
          >
            <circleGeometry args={[0.085, 24]} />
            <meshBasicMaterial color={palette.indigo300} transparent opacity={0.55} />
          </mesh>
        ))}
        <mesh ref={mouth} position={[0, 0.47, 0.662]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[0.07, 0.016, 8, 24, Math.PI]} />
          <meshBasicMaterial color={palette.white} />
        </mesh>

        {/* ear pods */}
        {[-1, 1].map((side) => (
          <group key={side} position={[0.82 * side, 0.72, 0]}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.22, 0.22, 0.14, 32]} />
              <meshStandardMaterial color={palette.slate300} roughness={0.5} />
            </mesh>
            <mesh position={[0.075 * side, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.11, 0.025, 12, 32]} />
              <meshStandardMaterial color={palette.indigo400} emissive={palette.indigo500} emissiveIntensity={0.4} />
            </mesh>
          </group>
        ))}

        {/* bow */}
        <group position={[-0.5, 1.32, 0.12]} rotation={[0.1, 0, 0.35]}>
          <mesh position={[-0.19, 0, 0]} rotation={[0, 0, -Math.PI / 2]} scale={[1, 1, 0.7]}>
            <coneGeometry args={[0.2, 0.34, 24]} />
            <meshStandardMaterial color={palette.indigo500} roughness={0.5} />
          </mesh>
          <mesh position={[0.19, 0, 0]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, 0.7]}>
            <coneGeometry args={[0.2, 0.34, 24]} />
            <meshStandardMaterial color={palette.indigo500} roughness={0.5} />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.09, 20, 16]} />
            <meshStandardMaterial color={palette.indigo600} roughness={0.5} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

/** The counter's name plate, lettered on a 2D canvas; redrawn once the portal font has loaded. */
function useNameplate(name: string) {
  const [fontReady, setFontReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    document.fonts?.load('700 76px "Plus Jakarta Sans"').then(
      () => !cancelled && setFontReady(true),
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [])

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const context = canvas.getContext('2d')
    if (context) {
      context.fillStyle = palette.indigo600
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = palette.white
      context.font = `700 76px ${fontReady ? '"Plus Jakarta Sans", ' : ''}system-ui, sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.letterSpacing = '14px'
      context.fillText(name, canvas.width / 2 + 7, canvas.height / 2 + 4)
    }
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    return map
  }, [fontReady, name])

  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

function Counter() {
  const top = useRoundedBox(4.3, 0.16, 1.4, 0.07)
  const nameplate = useNameplate('MIRA')
  return (
    <group>
      <mesh geometry={top} position={[0, 1.0, 0.55]}>
        <meshStandardMaterial color={palette.white} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.3, 1.2]}>
        <boxGeometry args={[4.1, 1.3, 0.1]} />
        <meshStandardMaterial color={palette.slate100} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.55, 1.27]}>
        <boxGeometry args={[1.2, 0.3, 0.04]} />
        <meshBasicMaterial map={nameplate} toneMapped={false} />
      </mesh>
      {/* books waiting on the counter */}
      {[
        { y: 1.16, color: palette.slate300, turn: 0.08 },
        { y: 1.32, color: palette.indigo200, turn: -0.06 },
        { y: 1.48, color: palette.slate200, turn: 0.14 },
      ].map((book) => (
        <group key={book.y} position={[1.4, book.y, 0.75]} rotation={[0, book.turn, 0]}>
          <mesh>
            <boxGeometry args={[0.95, 0.15, 0.62]} />
            <meshStandardMaterial color={book.color} roughness={0.8} />
          </mesh>
          <mesh position={[0.03, 0, 0.005]}>
            <boxGeometry args={[0.9, 0.11, 0.62]} />
            <meshStandardMaterial color={palette.white} roughness={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export default function RobotScene({
  active,
  onReady,
  onPet,
}: {
  active: boolean
  onReady: () => void
  onPet: () => void
}) {
  const reduced = useReducedMotion()

  return (
    <Canvas
      aria-hidden="true"
      frameloop={active ? 'demand' : 'never'}
      dpr={[1, 2]}
      flat
      gl={{ antialias: true, alpha: true }}
      camera={{ position: [0, 2.1, 7.4], fov: 36 }}
      onCreated={({ camera }) => {
        camera.lookAt(0, 1.85, 0)
        requestAnimationFrame(onReady)
      }}
    >
      <ambientLight intensity={1.15} />
      <directionalLight position={[3, 5, 4]} intensity={1.5} />
      <directionalLight position={[-4, 2, 3]} intensity={0.55} />
      <Robot reduced={reduced} onPet={onPet} />
      <Counter />
    </Canvas>
  )
}
