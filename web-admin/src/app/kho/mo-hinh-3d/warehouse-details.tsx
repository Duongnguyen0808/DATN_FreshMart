'use client';

import { Text } from '@react-three/drei';
import { memo, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getConcreteYardTexture, getWoodPalletTexture } from './procedural-textures';

function makeGeo(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) {
  if (rx !== 0) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

function mergeStatic(parts: THREE.BufferGeometry[]) {
  const m = mergeGeometries(parts, false);
  parts.forEach(p => p.dispose());
  return m;
}

const MERGED_JOINTS_GEO = mergeStatic([
  ...[-5, 0, 5].map(z => makeGeo(new THREE.PlaneGeometry(16, 0.024), 0, -0.042, z, -Math.PI / 2)),
  ...[-4, 0, 4].map(x => makeGeo(new THREE.PlaneGeometry(0.024, 13.4), x, -0.042, 0, -Math.PI / 2)),
]);

const MERGED_WHITE_MARKINGS_GEO = mergeStatic([
  ...[-17.05, -14.95].map(x => makeGeo(new THREE.PlaneGeometry(0.07, 14.2), x, -0.01, 0, -Math.PI / 2)),
  ...[-14.2, -13.4, -12.6, -11.8, -11.0, -10.2].map(cx => makeGeo(new THREE.PlaneGeometry(0.42, 1.35), cx, -0.02, 2.5, -Math.PI / 2)),
]);

const MERGED_YELLOW_MARKINGS_GEO = mergeStatic([
  ...[-6.2, -3.3].map(x => makeGeo(new THREE.PlaneGeometry(0.08, 10), x, -0.032, -0.8, -Math.PI / 2)),
  ...[-2.5, 2.5].map(x => makeGeo(new THREE.PlaneGeometry(0.08, 7), -12 + x, 0.005, 2, -Math.PI / 2)),
]);

const MERGED_STEEL_STRUCTURE_GEO = mergeStatic([
  // Canopy legs
  ...[-1.7, 1.7].map(x => makeGeo(new THREE.BoxGeometry(0.09, 3.3, 0.09), -12 + x, 1.65, -3.1)),
  // H-columns + beams
  ...[-8, 8].flatMap(x => [-6, -1, 5.8].map(z => makeGeo(new THREE.BoxGeometry(0.22, 4.8, 0.22), x, 2.4, z))),
  ...[-6, 5.8].map(z => makeGeo(new THREE.BoxGeometry(16.2, 0.22, 0.22), 0, 4.65, z)),
  // Desk legs
  ...[-1.1, 1.1].map(x => makeGeo(new THREE.BoxGeometry(0.12, 1.1, 0.8), -12 + x, 0.55, 0)),
]);

const MERGED_GUARDRAILS_GEO = mergeStatic(
  [-8, 8].map(x => makeGeo(new THREE.BoxGeometry(0.12, 0.26, 13), x, 0.35, 0)),
);

const MERGED_PALLET_TOP_GEO = mergeStatic(
  [0, 1, 2, 3].flatMap(level =>
    [-0.62, -0.2, 0.2, 0.62].map(z =>
      makeGeo(new THREE.BoxGeometry(2, 0.05, 0.24), -12, 0.12 + level * 0.2, 3.5 + z),
    ),
  ),
);

const MERGED_PALLET_RUNNER_GEO = mergeStatic(
  [0, 1, 2, 3].flatMap(level =>
    [-0.8, 0, 0.8].map(x =>
      makeGeo(new THREE.BoxGeometry(0.16, 0.09, 1.52), -12 + x, 0.05 + level * 0.2, 3.5),
    ),
  ),
);

const MERGED_SIGN_PLATES_GEO = mergeStatic(
  [-5.8, -1.8, 2.2, 6.2].map(x => makeGeo(new THREE.BoxGeometry(1.05, 0.42, 0.06), x, 3.7, -6.58)),
);

const STEEL_DARK_MAT = new THREE.MeshStandardMaterial({ color: '#3b4c5a', metalness: 0.55, roughness: 0.42 });
const YELLOW_GUARD_MAT = new THREE.MeshStandardMaterial({ color: '#d99b1e', roughness: 0.48, metalness: 0.2 });
const JOINT_MAT = new THREE.MeshStandardMaterial({ color: '#87939e', roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
const WHITE_STRIPE_MAT = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.62 });
const YELLOW_STRIPE_MAT = new THREE.MeshStandardMaterial({ color: '#d99b1e', roughness: 0.52, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const SIGN_PLATE_MAT = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.3 });

function YardWorker({ paused }: { paused: boolean }) {
  const person = useRef<THREE.Group>(null);
  const legs = useRef<THREE.Group>(null);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    if (paused) return;
    elapsed.current += Math.min(delta, 0.05);
    if (person.current) {
      person.current.position.z = 1 + Math.sin(elapsed.current * 0.16) * 3;
      const heading = Math.cos(elapsed.current * 0.16) >= 0 ? 0 : Math.PI;
      person.current.rotation.y = THREE.MathUtils.damp(person.current.rotation.y, heading, 4, Math.min(delta, 0.05));
    }
    const stride = Math.abs(Math.cos(elapsed.current * 0.16));
    if (legs.current) legs.current.children.forEach((leg, i) => { leg.rotation.x = Math.sin(elapsed.current * 5 + i * Math.PI) * 0.25 * stride; });
  });
  return <group ref={person} position={[-16, 0, 1]}>
    <group ref={legs} position={[0, 0.52, 0]}>{[-0.14, 0.14].map(x => <group key={x} position={[x, 0, 0]}>
      <mesh position={[0, -0.23, 0]} castShadow><boxGeometry args={[0.17, 0.46, 0.2]} /><meshStandardMaterial color="#334155" roughness={0.82} /></mesh>
      <mesh position={[0, -0.46, 0.06]} castShadow><boxGeometry args={[0.2, 0.12, 0.34]} /><meshStandardMaterial color="#1e293b" roughness={0.65} /></mesh>
    </group>)}</group>
    <mesh position={[0, 0.84, 0]} castShadow><boxGeometry args={[0.46, 0.62, 0.28]} /><meshStandardMaterial color="#d97706" roughness={0.76} /></mesh>
    <mesh position={[0, 0.76, 0.15]}><boxGeometry args={[0.47, 0.07, 0.015]} /><meshStandardMaterial color="#e2e8f0" roughness={0.4} /></mesh>
    <mesh position={[0, 1.28, 0]} castShadow><sphereGeometry args={[0.18, 10, 8]} /><meshStandardMaterial color="#c99573" roughness={0.6} /></mesh>
    <mesh position={[0, 1.43, 0]} castShadow><sphereGeometry args={[0.21, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#eab308" roughness={0.35} /></mesh>
    {[-0.3, 0.3].map(x => <mesh key={x} position={[x, 0.84, 0]} castShadow><boxGeometry args={[0.13, 0.47, 0.15]} /><meshStandardMaterial color="#334155" roughness={0.8} /></mesh>)}
  </group>;
}

/** Fixed equipment stays outside the forklift aisle and the loading apron. */
export const WarehouseDetails = memo(function WarehouseDetails({
  paused = false,
  accentColor = '#0D9488',
}: {
  paused?: boolean;
  accentColor?: string;
}) {
  const woodTex = useMemo(() => getWoodPalletTexture(), []);
  const padConcreteTex = useMemo(() => getConcreteYardTexture(2, 3), []);

  return <group>
    <YardWorker paused={paused} />
    <mesh geometry={MERGED_JOINTS_GEO} material={JOINT_MAT} />
    <mesh geometry={MERGED_WHITE_MARKINGS_GEO} material={WHITE_STRIPE_MAT} />
    <mesh geometry={MERGED_YELLOW_MARKINGS_GEO} material={YELLOW_STRIPE_MAT} />
    <mesh geometry={MERGED_STEEL_STRUCTURE_GEO} material={STEEL_DARK_MAT} castShadow receiveShadow />
    <mesh geometry={MERGED_GUARDRAILS_GEO} material={YELLOW_GUARD_MAT} castShadow />
    <mesh geometry={MERGED_PALLET_TOP_GEO} castShadow receiveShadow>
      <meshStandardMaterial color="#c49a6c" map={woodTex ?? undefined} roughness={0.86} />
    </mesh>
    <mesh geometry={MERGED_PALLET_RUNNER_GEO} castShadow receiveShadow>
      <meshStandardMaterial color="#9e7448" map={woodTex ?? undefined} roughness={0.88} />
    </mesh>
    <mesh geometry={MERGED_SIGN_PLATES_GEO} material={SIGN_PLATE_MAT} />
    {/* Service walkway */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-16, -0.025, 0]} receiveShadow><planeGeometry args={[2.1, 14.2]} /><meshStandardMaterial color="#aeb9c2" roughness={0.86} /></mesh>
    <Text font="/fonts/ibm-plex-sans.ttf" position={[-16, 0.01, 5.4]} rotation={[-Math.PI / 2, 0, Math.PI / 2]} fontSize={0.22} color="#1e293b">LỐI ĐI BỘ</Text>
    {/* Weather canopy roof & branch-tinted fascia */}
    <mesh position={[-12, 3.3, -1.7]} rotation={[-0.08, 0, 0]} castShadow receiveShadow><boxGeometry args={[4.1, 0.12, 3.8]} /><meshStandardMaterial color="#475569" roughness={0.45} metalness={0.45} /></mesh>
    <mesh position={[-12, 3.15, 0.2]}><boxGeometry args={[4.1, 0.22, 0.08]} /><meshStandardMaterial color={accentColor} roughness={0.42} metalness={0.28} /></mesh>
    {/* Interior aisle wayfinding plates */}
    {[-5.8, -1.8, 2.2, 6.2].map((x, i) => (
      <Text key={x} font="/fonts/ibm-plex-sans.ttf" position={[x, 3.7, -6.54]} fontSize={0.22} color="#f8fafc">{i === 0 ? 'LỐI KHO' : `A-${String(i).padStart(2, '0')}`}</Text>
    ))}
    {/* Inspection desk beside building */}
    <group position={[-12, 0, 2]}>
      <mesh position={[0, -0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[5.2, 7]} /><meshStandardMaterial color="#b9c3c9" map={padConcreteTex ?? undefined} roughness={0.86} /></mesh>
      <mesh position={[0, 1.15, -2]} castShadow receiveShadow><boxGeometry args={[2.6, 0.13, 1.1]} /><meshStandardMaterial color="#cbd5e1" roughness={0.55} metalness={0.18} /></mesh>
      <mesh position={[0.5, 1.53, -2.3]} castShadow><boxGeometry args={[0.75, 0.55, 0.08]} /><meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.35} /></mesh>
      <mesh position={[0.5, 1.53, -2.25]}><planeGeometry args={[0.64, 0.43]} /><meshStandardMaterial color="#0f172a" emissive={accentColor} emissiveIntensity={0.22} roughness={0.25} /></mesh>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0, 2.35, -2.5]} fontSize={0.24} color="#0f172a" outlineWidth={0.026} outlineColor="#ffffff">KIỂM HÀNG · ĐÓNG GÓI</Text>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0, 0.025, 2.8]} rotation={[-Math.PI / 2, 0, 0]} fontSize={0.26} color="#0f172a" outlineWidth={0.026} outlineColor="#ffffff">PALLET RỖNG</Text>
    </group>
    {/* Fire extinguisher */}
    <group position={[7.8, 0.65, 5.3]}>
      <mesh castShadow><cylinderGeometry args={[0.15, 0.15, 0.75, 10]} /><meshStandardMaterial color="#b91c1c" roughness={0.35} metalness={0.35} /></mesh>
      <mesh position={[0, 0.43, 0]} castShadow><boxGeometry args={[0.19, 0.12, 0.12]} /><meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.4} /></mesh>
    </group>
  </group>;
});
