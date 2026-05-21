import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Stars, Grid } from "@react-three/drei";
import { useRef, useState, useEffect, useCallback } from "react";
import * as THREE from "three";

// ─────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────
const GRAVITY = 9.81; // m/s²
const TIME_SCALE = 0.6; // slow-motion factor for drama
const MAX_TRAIL = 200; // max trail points stored
const GROUND_Y = 0;

// ─────────────────────────────────────────────
// PHYSICS HELPERS
// ─────────────────────────────────────────────

/** Convert degrees to radians */
const toRad = (deg) => (deg * Math.PI) / 180;

/** Full physics at time t */
const calcPosition = (v0, angleDeg, t) => {
  const rad = toRad(angleDeg);
  const vx = v0 * Math.cos(rad);
  const vy = v0 * Math.sin(rad);
  return {
    x: vx * t,
    y: vy * t - 0.5 * GRAVITY * t * t,
  };
};

/** Time of flight (when y returns to 0) */
const calcFlightTime = (v0, angleDeg) => {
  const vy = v0 * Math.sin(toRad(angleDeg));
  return (2 * vy) / GRAVITY;
};

/** Horizontal range */
const calcRange = (v0, angleDeg) => {
  const rad = toRad(angleDeg);
  return (v0 * v0 * Math.sin(2 * rad)) / GRAVITY;
};

/** Maximum height */
const calcMaxHeight = (v0, angleDeg) => {
  const vy = v0 * Math.sin(toRad(angleDeg));
  return (vy * vy) / (2 * GRAVITY);
};

/** Current speed at time t */
const calcSpeed = (v0, angleDeg, t) => {
  const rad = toRad(angleDeg);
  const vx = v0 * Math.cos(rad);
  const vy = v0 * Math.sin(rad) - GRAVITY * t;
  return Math.sqrt(vx * vx + vy * vy);
};

// ─────────────────────────────────────────────
// CANNON COMPONENT  (cylinder barrel + box base)
// ─────────────────────────────────────────────
function Cannon({ angle }) {
  const rad = toRad(angle);

  return (
    <group position={[-14, 0.5, 0]}>
      {/* Wheeled base */}
      <mesh castShadow position={[0, -0.3, 0]}>
        <boxGeometry args={[2.4, 0.8, 1.4]} />
        <meshStandardMaterial color="#27425c" metalness={0.8} roughness={0.3} />
      </mesh>

      {/* Left wheel */}
      <mesh
        castShadow
        position={[-0.9, -0.55, 0.75]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <cylinderGeometry args={[0.45, 0.45, 0.18, 24]} />
        <meshStandardMaterial color="#2e3e4d" metalness={0.9} roughness={0.2} />
      </mesh>

      {/* Right wheel */}
      <mesh
        castShadow
        position={[-0.9, -0.55, -0.75]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <cylinderGeometry args={[0.45, 0.45, 0.18, 24]} />
        <meshStandardMaterial color="#4a5660" metalness={0.9} roughness={0.2} />
      </mesh>

      {/* Barrel pivot point, rotated by angle */}
      <group rotation={[0, 0, rad]}>
        {/* Barrel (cylinder) */}
        <mesh castShadow position={[1.1, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.22, 0.28, 2.2, 20]} />
          <meshStandardMaterial
            color="#2a4a6a"
            metalness={0.9}
            roughness={0.15}
          />
        </mesh>

        {/* Barrel mouth ring */}
        <mesh position={[2.2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.26, 0.05, 12, 24]} />
          <meshStandardMaterial
            color="#3a7aaa"
            metalness={1}
            roughness={0.1}
            emissive="#727c86"
            emissiveIntensity={0.4}
          />
        </mesh>

        {/* Glowing core at the muzzle */}
        <mesh position={[2.2, 0, 0]}>
          <sphereGeometry args={[0.12, 12, 12]} />
          <meshStandardMaterial
            color="#00aaff"
            emissive="#00aaff"
            emissiveIntensity={2}
          />
        </mesh>
      </group>

      {/* Angle indicator arc (decorative) */}
      <mesh rotation={[0, 0, 0]}>
        <torusGeometry args={[0.9, 0.02, 8, 32, rad]} />
        <meshStandardMaterial
          color="#00aaff"
          emissive="#00aaff"
          emissiveIntensity={1}
          transparent
          opacity={0.6}
        />
      </mesh>
    </group>
  );
}

// ─────────────────────────────────────────────
// TRAIL COMPONENT
// ─────────────────────────────────────────────
function TrajectoryTrail({ points }) {
  const lineRef = useRef();
  const geometry = useRef(new THREE.BufferGeometry());

  useEffect(() => {
    if (points.length < 2) return;
    const positions = new Float32Array(points.length * 3);
    points.forEach((p, i) => {
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = 0;
    });
    geometry.current.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    geometry.current.setDrawRange(0, points.length);
    geometry.current.computeBoundingSphere();
  }, [points]);

  if (points.length < 2) return null;

  return (
    <line ref={lineRef} geometry={geometry.current}>
      <lineBasicMaterial
        color="#00ccff"
        transparent
        opacity={0.7}
        linewidth={2}
      />
    </line>
  );
}

// ─────────────────────────────────────────────
// GHOST PATH  (pre-computed ideal arc shown on launch)
// ─────────────────────────────────────────────
function GhostPath({ v0, angle, visible }) {
  const geometry = useRef(new THREE.BufferGeometry());

  useEffect(() => {
    if (!visible) return;
    const T = calcFlightTime(v0, angle);
    const steps = 120;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * T;
      const pos = calcPosition(v0, angle, t);
      pts.push(new THREE.Vector3(-14 + pos.x, GROUND_Y + pos.y, 0));
    }
    geometry.current.setFromPoints(pts);
  }, [v0, angle, visible]);

  if (!visible) return null;

  return (
    <line geometry={geometry.current}>
      <lineBasicMaterial
        color="#004466"
        transparent
        opacity={0.35}
        linewidth={1}
      />
    </line>
  );
}

// ─────────────────────────────────────────────
// BALL COMPONENT
// ─────────────────────────────────────────────
function Ball({ position, glowing }) {
  const meshRef = useRef();
  const lightRef = useRef();

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    // Subtle pulse
    const pulse = 1 + 0.08 * Math.sin(clock.getElapsedTime() * 8);
    if (lightRef.current)
      lightRef.current.intensity = glowing ? pulse * 1.5 : 0;
  });

  return (
    <group position={[position.x, position.y, 0]}>
      <pointLight ref={lightRef} color="#00aaff" intensity={1.5} distance={6} />
      <mesh ref={meshRef} castShadow>
        <sphereGeometry args={[0.35, 24, 24]} />
        <meshStandardMaterial
          color="#00aaff"
          emissive="#0044aa"
          emissiveIntensity={glowing ? 1.2 : 0.3}
          metalness={0.7}
          roughness={0.2}
        />
      </mesh>
      {/* Outer glow ring */}
      <mesh>
        <sphereGeometry args={[0.45, 24, 24]} />
        <meshStandardMaterial
          color="#00aaff"
          transparent
          opacity={glowing ? 0.15 : 0.05}
          emissive="#00aaff"
          emissiveIntensity={0.5}
        />
      </mesh>
    </group>
  );
}

// ─────────────────────────────────────────────
// LANDING MARKER
// ─────────────────────────────────────────────
function LandingMarker({ x }) {
  const meshRef = useRef();
  useFrame(({ clock }) => {
    if (meshRef.current) {
      meshRef.current.material.opacity =
        0.5 + 0.5 * Math.sin(clock.getElapsedTime() * 3);
    }
  });

  return (
    <group position={[x, 0.01, 0]}>
      <mesh ref={meshRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.5, 0.65, 32]} />
        <meshBasicMaterial
          color="#00ff88"
          transparent
          opacity={0.7}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.2, 0.3, 32]} />
        <meshBasicMaterial
          color="#00ff88"
          transparent
          opacity={0.5}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

// ─────────────────────────────────────────────
// SCENE — all 3D content
// ─────────────────────────────────────────────
function Scene({ angle, velocity, simState, onSimUpdate }) {
  const elapsedRef = useRef(0);
  const trailRef = useRef([]);
  const [trail, setTrail] = useState([]);
  const [ballPos, setBallPos] = useState({ x: -14, y: 0.5 });
  const [landed, setLanded] = useState(false);
  const [landingX, setLandingX] = useState(null);

  const flightTime = calcFlightTime(velocity, angle);

  // Reset when simState returns to 'idle'
  useEffect(() => {
    if (simState === "idle") {
      elapsedRef.current = 0;
      trailRef.current = [];
      setTrail([]);
      setBallPos({ x: -14, y: 0.5 });
      setLanded(false);
      setLandingX(null);
    }
  }, [simState]);

  useFrame((_, delta) => {
    if (simState !== "flying") return;

    elapsedRef.current += delta * TIME_SCALE;
    const t = elapsedRef.current;

    if (t >= flightTime) {
      // Landed
      const range = calcRange(velocity, angle);
      const finalX = -14 + range;
      setBallPos({ x: finalX, y: GROUND_Y });
      setLanded(true);
      setLandingX(finalX);
      onSimUpdate({
        phase: "landed",
        t: flightTime,
        speed: calcSpeed(velocity, angle, flightTime),
      });
      return;
    }

    const pos = calcPosition(velocity, angle, t);
    const worldX = -14 + pos.x;
    const worldY = GROUND_Y + pos.y;

    setBallPos({ x: worldX, y: worldY });

    // Accumulate trail (throttled)
    trailRef.current.push({ x: worldX, y: worldY });
    if (trailRef.current.length > MAX_TRAIL) trailRef.current.shift();
    setTrail([...trailRef.current]);

    onSimUpdate({
      phase: "flying",
      t,
      speed: calcSpeed(velocity, angle, t),
      height: pos.y,
    });
  });

  return (
    <>
      {/* ── Lighting ── */}
      <ambientLight intensity={0.15} color="#1a3a5c" />
      <directionalLight
        position={[20, 30, 10]}
        intensity={1.2}
        color="#c8e0ff"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={0.5}
        shadow-camera-far={200}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={40}
        shadow-camera-bottom={-10}
      />
      {/* Accent light from below for sci-fi glow */}
      <pointLight position={[0, -1, 0]} intensity={0.4} color="#2b4967" />

      {/* ── Stars background ── */}
      <Stars
        radius={120}
        depth={60}
        count={4000}
        factor={4}
        saturation={0.5}
        fade
        speed={0.5}
      />

      {/* ── Ground grid ── */}
      <Grid
        args={[120, 120]}
        cellSize={2}
        cellThickness={0.4}
        cellColor="#124160"
        sectionSize={10}
        sectionThickness={0.8}
        sectionColor="#005588"
        fadeDistance={80}
        fadeStrength={1.5}
        receiveShadow
        position={[0, 0, 0]}
      />

      {/* Ground plane (receives shadows) */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.01, 0]}
        receiveShadow
      >
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#020d18" metalness={0.1} roughness={0.9} />
      </mesh>

      {/* ── Ghost arc ── */}
      <GhostPath v0={velocity} angle={angle} visible={simState !== "idle"} />

      {/* ── Trail ── */}
      <TrajectoryTrail points={trail} />

      {/* ── Cannon ── */}
      <Cannon angle={angle} />

      {/* ── Ball ── */}
      <Ball position={ballPos} glowing={simState === "flying"} />

      {/* ── Landing ring ── */}
      {landed && landingX !== null && <LandingMarker x={landingX} />}

      {/* ── Horizon accent line ── */}
      <mesh position={[0, 0, -30]}>
        <boxGeometry args={[200, 0.04, 0.04]} />
        <meshBasicMaterial color="#003366" />
      </mesh>
    </>
  );
}

// ─────────────────────────────────────────────
// FORMULA PANEL
// ─────────────────────────────────────────────
function FormulaPanel() {
  const formulas = [
    { label: "Horizontal position", eq: "x(t) = v₀ · cos(θ) · t" },
    { label: "Vertical position", eq: "y(t) = v₀ · sin(θ) · t − ½gt²" },
    { label: "Time of flight", eq: "T = 2v₀ · sin(θ) / g" },
    { label: "Maximum range", eq: "R = v₀² · sin(2θ) / g" },
    { label: "Maximum height", eq: "H = (v₀ · sin θ)² / 2g" },
  ];

  return (
    <div
      style={{
        background: "rgba(16, 36, 66, 0.92)",
        border: "1px solid #003366",
        borderRadius: 10,
        padding: "14px 16px",
        marginTop: 12,
      }}
    >
      <p
        style={{
          color: "#3399cc",
          fontSize: 11,
          fontFamily: "monospace",
          letterSpacing: 2,
          marginBottom: 10,
          margin: "0 0 10px",
        }}
      >
        PHYSICS EQUATIONS
      </p>
      {formulas.map(({ label, eq }) => (
        <div key={label} style={{ marginBottom: 10 }}>
          <p
            style={{
              color: "#4488aa",
              fontSize: 10,
              margin: "0 0 2px",
              letterSpacing: 1,
            }}
          >
            {label.toUpperCase()}
          </p>
          <p
            style={{
              color: "#00ddff",
              fontSize: 13,
              fontFamily: "monospace",
              margin: 0,
            }}
          >
            {eq}
          </p>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────
// HUD STAT ROW
// ─────────────────────────────────────────────
function StatRow({ label, value, unit, highlight }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "6px 0",
        borderBottom: "1px solid #001a33",
      }}
    >
      <span style={{ color: "#4488aa", fontSize: 11, letterSpacing: 1 }}>
        {label.toUpperCase()}
      </span>
      <span
        style={{
          color: highlight ? "#00ff88" : "#00ccff",
          fontSize: 14,
          fontFamily: "monospace",
          fontWeight: 600,
        }}
      >
        {value} <span style={{ color: "#336688", fontSize: 11 }}>{unit}</span>
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────
// SLIDER CONTROL
// ─────────────────────────────────────────────
function SliderControl({ label, value, min, max, unit, onChange, disabled }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginBottom: 6,
        }}
      >
        <label style={{ color: "#4488aa", fontSize: 11, letterSpacing: 1 }}>
          {label.toUpperCase()}
        </label>
        <span
          style={{ color: "#00ccff", fontSize: 14, fontFamily: "monospace" }}
        >
          {value}
          <span style={{ color: "#336688", fontSize: 11 }}> {unit}</span>
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          width: "100%",
          accentColor: disabled ? "#224466" : "#0099cc",
          opacity: disabled ? 0.4 : 1,
          cursor: disabled ? "not-allowed" : "pointer",
        }}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: 2,
        }}
      >
        <span style={{ color: "#224466", fontSize: 10 }}>{min}</span>
        <span style={{ color: "#224466", fontSize: 10 }}>{max}</span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// EDUCATIONAL INSIGHT
// ─────────────────────────────────────────────
function Insight({ angle, velocity, phase }) {
  const range = calcRange(velocity, angle).toFixed(1);
  const maxH = calcMaxHeight(velocity, angle).toFixed(1);
  let text = "";

  if (phase === "idle") {
    if (angle === 45) {
      text = `At 45°, range is maximised. Any deviation reduces how far the ball travels.`;
    } else if (angle < 45) {
      text = `At ${angle}°, the ball flies flat and fast. Increasing to 45° would extend the range.`;
    } else {
      text = `At ${angle}°, the ball climbs high but sacrifices range. Lower angles trade height for distance.`;
    }
  } else if (phase === "flying") {
    text = `In flight — horizontal velocity stays constant while gravity pulls the ball down at 9.81 m/s² each second.`;
  } else {
    text = `Landed! Range: ${range} m, Max height: ${maxH} m. Try changing the angle and see how the parabola shifts.`;
  }

  return (
    <div
      style={{
        background: "rgba(97, 124, 152, 0.6)",
        border: "1px solid #003a66",
        borderRadius: 8,
        padding: "10px 12px",
        marginTop: 12,
      }}
    >
      <p
        style={{
          color: "#3399cc",
          fontSize: 10,
          letterSpacing: 1.5,
          margin: "0 0 5px",
        }}
      >
        INSIGHT
      </p>
      <p style={{ color: "#7ab8d4", fontSize: 12, lineHeight: 1.6, margin: 0 }}>
        {text}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────
// MAIN APP
// ─────────────────────────────────────────────
export default function App() {
  const [angle, setAngle] = useState(45);
  const [velocity, setVelocity] = useState(24);
  const [simState, setSimState] = useState("idle"); // 'idle' | 'flying' | 'landed'
  const [showFormulas, setShowFormulas] = useState(false);
  const [liveStats, setLiveStats] = useState({
    t: 0,
    speed: 0,
    height: 0,
    phase: "idle",
  });

  const flightTime = calcFlightTime(velocity, angle);
  const range = calcRange(velocity, angle);
  const maxHeight = calcMaxHeight(velocity, angle);

  const handleLaunch = useCallback(() => {
    if (simState === "idle") {
      setSimState("flying");
      setLiveStats({ t: 0, speed: velocity, height: 0, phase: "flying" });
    }
  }, [simState, velocity]);

  const handleReset = useCallback(() => {
    setSimState("idle");
    setLiveStats({ t: 0, speed: 0, height: 0, phase: "idle" });
  }, []);

  const handleSimUpdate = useCallback(({ phase, t, speed, height }) => {
    setLiveStats({ phase, t, speed, height: height ?? 0 });
    if (phase === "landed") setSimState("landed");
  }, []);

  const isFlying = simState === "flying";
  const isIdle = simState === "idle";

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        background: "#17284f",
        display: "flex",
        overflow: "hidden",
        fontFamily: "'Courier New', monospace",
      }}
    >
      {/* ─── 3D Canvas ─── */}
      <div style={{ flex: 1, position: "relative" }}>
        <Canvas
          shadows
          camera={{ position: [0, 12, 28], fov: 55, near: 0.1, far: 500 }}
          style={{ background: "#243354" }}
          gl={{
            antialias: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.2,
          }}
        >
          <Scene
            angle={angle}
            velocity={velocity}
            simState={simState}
            onSimUpdate={handleSimUpdate}
          />
          <OrbitControls
            enablePan={false}
            minDistance={10}
            maxDistance={70}
            maxPolarAngle={Math.PI / 2.1}
            dampingFactor={0.08}
            enableDamping
          />
        </Canvas>

        {/* Title overlay */}
        <div
          style={{
            position: "absolute",
            top: 20,
            left: 24,
            pointerEvents: "none",
          }}
        >
          <p
            style={{
              color: "#003a5c",
              fontSize: 11,
              letterSpacing: 3,
              margin: 0,
            }}
          >
            SIMULATION
          </p>
          <h1
            style={{
              color: "#00aadd",
              fontSize: 22,
              fontWeight: 700,
              margin: "2px 0 0",
              letterSpacing: 1,
              textShadow: "0 0 20px rgba(0,170,220,0.4)",
            }}
          >
            Projectile Motion
          </h1>
        </div>

        {/* Status badge */}
        <div
          style={{
            position: "absolute",
            top: 20,
            right: 20,
            background: isFlying
              ? "rgba(0,255,136,0.12)"
              : simState === "landed"
                ? "rgba(0,170,255,0.12)"
                : "rgba(0,40,80,0.5)",
            border: `1px solid ${isFlying ? "#00ff88" : simState === "landed" ? "#00aaff" : "#003366"}`,
            borderRadius: 6,
            padding: "5px 12px",
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              color: isFlying
                ? "#00ff88"
                : simState === "landed"
                  ? "#00ccff"
                  : "#336688",
              fontSize: 11,
              letterSpacing: 2,
            }}
          >
            {isFlying
              ? "● IN FLIGHT"
              : simState === "landed"
                ? "■ LANDED"
                : "○ STANDBY"}
          </span>
        </div>

        {/* Footer */}
        <div
          style={{
            position: "absolute",
            bottom: 14,
            left: 0,
            right: 0,
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          <p
            style={{
              color: "#002244",
              fontSize: 11,
              letterSpacing: 1,
              margin: 0,
            }}
          >
            Built by Watykele Awali — <em>The Why Of Things</em>
          </p>
        </div>
      </div>

      {/* ─── HUD Panel ─── */}
      <div
        style={{
          width: 280,
          height: "100vh",
          background: "rgba(22, 36, 63, 0.96)",
          borderLeft: "1px solid #001a33",
          display: "flex",
          flexDirection: "column",
          overflowY: "auto",
          padding: "20px 18px",
          boxSizing: "border-box",
          gap: 0,
        }}
      >
        {/* Panel header */}
        <p
          style={{
            color: "#457590",
            fontSize: 10,
            letterSpacing: 3,
            margin: "0 0 16px",
          }}
        >
          CONTROL INTERFACE
        </p>

        {/* ── Controls ── */}
        <div
          style={{
            background: "rgba(0,12,28,0.8)",
            border: "1px solid #002244",
            borderRadius: 10,
            padding: "14px 14px 8px",
            marginBottom: 14,
          }}
        >
          <SliderControl
            label="Launch Angle"
            value={angle}
            min={5}
            max={85}
            unit="°"
            onChange={setAngle}
            disabled={isFlying}
          />
          <SliderControl
            label="Initial Velocity"
            value={velocity}
            min={5}
            max={50}
            unit="m/s"
            onChange={setVelocity}
            disabled={isFlying}
          />
        </div>

        {/* ── Action Buttons ── */}
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          <button
            onClick={handleLaunch}
            disabled={isFlying}
            style={{
              flex: 2,
              padding: "11px 0",
              background: isFlying
                ? "rgba(0,60,100,0.3)"
                : "rgba(0,100,180,0.8)",
              border: `1px solid ${isFlying ? "#002244" : "#0066aa"}`,
              borderRadius: 8,
              color: isFlying ? "#224466" : "#ffffff",
              fontSize: 12,
              fontFamily: "monospace",
              letterSpacing: 2,
              cursor: isFlying ? "not-allowed" : "pointer",
              transition: "all 0.2s",
            }}
          >
            ▶ LAUNCH
          </button>
          <button
            onClick={handleReset}
            style={{
              flex: 1,
              padding: "11px 0",
              background: "rgba(0,20,40,0.8)",
              border: "1px solid #003355",
              borderRadius: 8,
              color: "#336688",
              fontSize: 12,
              fontFamily: "monospace",
              letterSpacing: 1,
              cursor: "pointer",
              transition: "all 0.2s",
            }}
          >
            ↺ RESET
          </button>
        </div>

        {/* ── Live Stats ── */}
        <div
          style={{
            background: "rgba(0,12,28,0.8)",
            border: "1px solid #002244",
            borderRadius: 10,
            padding: "12px 14px",
            marginBottom: 14,
          }}
        >
          <p
            style={{
              color: "#246184",
              fontSize: 10,
              letterSpacing: 3,
              margin: "0 0 8px",
            }}
          >
            TELEMETRY
          </p>
          <StatRow
            label="Time"
            value={isIdle ? "0.00" : liveStats.t.toFixed(2)}
            unit="s"
          />
          <StatRow
            label="Altitude"
            value={isIdle ? "0.0" : Math.max(0, liveStats.height).toFixed(1)}
            unit="m"
          />
          <StatRow
            label="Speed"
            value={isIdle ? velocity.toFixed(1) : liveStats.speed.toFixed(1)}
            unit="m/s"
          />
          <StatRow
            label="Range"
            value={simState === "landed" ? range.toFixed(1) : "—"}
            unit="m"
            highlight={simState === "landed"}
          />
          <StatRow label="Max Height" value={maxHeight.toFixed(1)} unit="m" />
          <StatRow label="Flight Time" value={flightTime.toFixed(2)} unit="s" />
        </div>

        {/* ── Insight ── */}
        <Insight angle={angle} velocity={velocity} phase={liveStats.phase} />

        {/* ── Formula Toggle ── */}
        <button
          onClick={() => setShowFormulas((v) => !v)}
          style={{
            marginTop: 12,
            padding: "9px 0",
            background: showFormulas
              ? "rgba(0,40,80,0.7)"
              : "rgba(0,15,35,0.7)",
            border: `1px solid ${showFormulas ? "#004488" : "#002244"}`,
            borderRadius: 8,
            color: showFormulas ? "#00aadd" : "#336688",
            fontSize: 11,
            fontFamily: "monospace",
            letterSpacing: 2,
            cursor: "pointer",
            transition: "all 0.2s",
          }}
        >
          {showFormulas ? "▲ HIDE FORMULAS" : "▼ SHOW FORMULAS"}
        </button>

        {showFormulas && <FormulaPanel />}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Panel footer */}
        <p
          style={{
            color: "#001a2e",
            fontSize: 10,
            letterSpacing: 1,
            textAlign: "center",
            marginTop: 16,
            paddingTop: 12,
            borderTop: "1px solid #001a2e",
          }}
        >
          g = 9.81 m/s² · Earth gravity
        </p>
      </div>
    </div>
  );
}
