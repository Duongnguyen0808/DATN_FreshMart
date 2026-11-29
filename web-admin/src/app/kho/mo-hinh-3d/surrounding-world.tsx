'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_CENTER_X, ROAD_WIDTH } from './logistics-yard';
import {
  getAsphaltTexture,
  getConcreteYardTexture,
  getCorrugatedMetalTexture,
  getFacadeWindowTexture,
  getGrassTexture,
} from './procedural-textures';

const BOULEVARD_Z = 39;
const BOULEVARD_WIDTH = 9.2;

const PARK_TREE_COORDS: [number, number][] = [
  [-27, -58], [-27, -34], [-27, -14], [-27, 14], [-27, 29],
  [27.5, -56], [27.5, -36], [27.5, -15], [27.5, 11], [27.5, 29],
  [-36, 33], [-22, 33], [34, 33], [52, 33],
  [-45, 48], [-18, 48], [6, 48], [34, 48], [58, 48],
  [-18, -69], [-2, -69], [10, -69],
];
const PARK_LEAF_PALETTE = ['#2c663c', '#387648', '#438452', '#265633'];

function InstancedParkTrees() {
  const soilRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);

  const geos = useMemo(() => {
    const soil = new THREE.CircleGeometry(0.68, 8);
    soil.rotateX(-Math.PI / 2);
    soil.translate(0, 0.015, 0);

    const trunk = new THREE.CylinderGeometry(0.13, 0.23, 2.2, 6);
    trunk.translate(0, 1.1, 0);

    const lobes: THREE.BufferGeometry[] = [
      new THREE.DodecahedronGeometry(1.08, 0).translate(0, 2.6, 0),
      new THREE.DodecahedronGeometry(0.7, 0).translate(0.58, 2.28, 0.36),
      new THREE.DodecahedronGeometry(0.74, 0).translate(-0.52, 2.38, -0.32),
      new THREE.DodecahedronGeometry(0.64, 0).translate(0.12, 3.28, -0.15),
    ];
    const canopy = mergeGeometries(lobes, false);
    lobes.forEach(g => g.dispose());
    return { soil, trunk, canopy };
  }, []);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    PARK_TREE_COORDS.forEach(([tx, tz], idx) => {
      const s = 0.95 + (idx % 3) * 0.16;
      dummy.position.set(tx, -0.06, tz);
      dummy.rotation.set(0, (idx * 1.1) % (Math.PI * 2), 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      soilRef.current?.setMatrixAt(idx, dummy.matrix);
      trunkRef.current?.setMatrixAt(idx, dummy.matrix);
      canopyRef.current?.setMatrixAt(idx, dummy.matrix);
      color.set(PARK_LEAF_PALETTE[idx % PARK_LEAF_PALETTE.length]!);
      canopyRef.current?.setColorAt(idx, color);
    });
    if (soilRef.current) soilRef.current.instanceMatrix.needsUpdate = true;
    if (trunkRef.current) trunkRef.current.instanceMatrix.needsUpdate = true;
    if (canopyRef.current) {
      canopyRef.current.instanceMatrix.needsUpdate = true;
      if (canopyRef.current.instanceColor) canopyRef.current.instanceColor.needsUpdate = true;
    }
  }, []);

  useEffect(() => () => {
    geos.soil.dispose();
    geos.trunk.dispose();
    geos.canopy.dispose();
  }, [geos]);

  return (
    <group>
      <instancedMesh ref={soilRef} args={[geos.soil, undefined, PARK_TREE_COORDS.length]}>
        <meshStandardMaterial color="#5b4636" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={trunkRef} args={[geos.trunk, undefined, PARK_TREE_COORDS.length]}>
        <meshStandardMaterial color="#684e39" roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={canopyRef} args={[geos.canopy, undefined, PARK_TREE_COORDS.length]} receiveShadow>
        <meshStandardMaterial color="#ffffff" roughness={0.87} />
      </instancedMesh>
    </group>
  );
}

function ParkedCar({
  position,
  rotationY = 0,
  color = '#3b82f6',
}: {
  position: [number, number, number];
  rotationY?: number;
  color?: string;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.38, 0]}>
        <boxGeometry args={[1.78, 0.44, 3.95]} />
        <meshStandardMaterial color={color} roughness={0.26} metalness={0.48} />
      </mesh>
      <mesh position={[0, 0.56, 1.35]} rotation={[0.08, 0, 0]}>
        <boxGeometry args={[1.7, 0.16, 1.1]} />
        <meshStandardMaterial color={color} roughness={0.24} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.84, -0.15]}>
        <boxGeometry args={[1.46, 0.44, 2.02]} />
        <meshStandardMaterial color="#0f172a" roughness={0.08} metalness={0.85} />
      </mesh>
      <mesh position={[0, 1.08, -0.18]}>
        <boxGeometry args={[1.4, 0.05, 1.75]} />
        <meshStandardMaterial color={color} roughness={0.24} metalness={0.5} />
      </mesh>
      {[
        [-0.86, 0.25, 1.18],
        [0.86, 0.25, 1.18],
        [-0.86, 0.25, -1.18],
        [0.86, 0.25, -1.18],
      ].map(([wx, wy, wz], idx) => (
        <mesh key={idx} position={[wx, wy, wz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.26, 0.26, 0.18, 10]} />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
      ))}
      {[-0.6, 0.6].map((lx, idx) => (
        <mesh key={`hl-${idx}`} position={[lx, 0.42, 1.98]}>
          <boxGeometry args={[0.32, 0.13, 0.03]} />
          <meshBasicMaterial color="#fef9c3" />
        </mesh>
      ))}
      {[-0.6, 0.6].map((lx, idx) => (
        <mesh key={`tl-${idx}`} position={[lx, 0.44, -1.98]}>
          <boxGeometry args={[0.34, 0.12, 0.03]} />
          <meshBasicMaterial color="#ef4444" />
        </mesh>
      ))}
    </group>
  );
}

function DeliveryVan({ color = '#f8fafc', stripe = '#0d9488' }: { color?: string; stripe?: string }) {
  return (
    <group>
      <mesh position={[0, 0.96, -0.35]}>
        <boxGeometry args={[2.06, 1.62, 3.65]} />
        <meshStandardMaterial color={color} roughness={0.42} metalness={0.18} />
      </mesh>
      <mesh position={[0, 0.92, -0.35]}>
        <boxGeometry args={[2.09, 0.24, 3.55]} />
        <meshStandardMaterial color={stripe} roughness={0.35} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.74, 1.88]}>
        <boxGeometry args={[1.92, 1.15, 1.08]} />
        <meshStandardMaterial color={color} roughness={0.32} metalness={0.25} />
      </mesh>
      <mesh position={[0, 0.98, 2.42]} rotation={[-0.14, 0, 0]}>
        <boxGeometry args={[1.74, 0.48, 0.05]} />
        <meshStandardMaterial color="#0f172a" roughness={0.08} metalness={0.85} />
      </mesh>
      {[
        [-0.95, 0.29, 1.65],
        [0.95, 0.29, 1.65],
        [-0.95, 0.29, -1.35],
        [0.95, 0.29, -1.35],
      ].map(([wx, wy, wz], idx) => (
        <mesh key={idx} position={[wx, wy, wz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.3, 0.3, 0.2, 10]} />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

/** Tòa nhà kho phụ trợ / Cross-Dock công nghiệp với mái tôn, cửa cuốn bốc dỡ & pin mặt trời */
function IndustrialWarehouseBlock({
  position,
  size,
  wallColor = '#e2e8f0',
  accentColor = '#64748b',
  corrugatedTex,
  dockFace = 'west',
  dockCount = 3,
}: {
  position: [number, number, number];
  size: [number, number, number];
  wallColor?: string;
  accentColor?: string;
  corrugatedTex: THREE.CanvasTexture | null;
  dockFace?: 'west' | 'east' | 'south';
  dockCount?: number;
  solar?: boolean;
}) {
  const [w, h, d] = size;
  const geos = useMemo(() => {
    const isSideDock = dockFace === 'west' || dockFace === 'east';
    const span = isSideDock ? d : w;
    const step = span / (dockCount + 1);
    const darkParts: THREE.BufferGeometry[] = [
      new THREE.BoxGeometry(w + 0.16, 0.9, d + 0.16).translate(0, -h / 2 + 0.45, 0),
    ];
    const accentParts: THREE.BufferGeometry[] = [
      new THREE.BoxGeometry(w + 0.34, 0.32, d + 0.34).translate(0, h / 2 + 0.16, 0),
    ];
    for (let i = 0; i < dockCount; i++) {
      const offset = -span / 2 + step * (i + 1);
      const dx = dockFace === 'west' ? -w / 2 - 0.04 : dockFace === 'east' ? w / 2 + 0.04 : offset;
      const dz = isSideDock ? offset : d / 2 + 0.04;
      const [dw, dh, dd] = isSideDock ? [0.1, 2.9, 2.6] : [2.6, 2.9, 0.1];
      darkParts.push(new THREE.BoxGeometry(dw, dh, dd).translate(dx, -h / 2 + 1.65, dz));
    }
    const darkGeo = mergeGeometries(darkParts, false);
    const accentGeo = mergeGeometries(accentParts, false);
    darkParts.forEach(p => p.dispose());
    accentParts.forEach(p => p.dispose());
    return { darkGeo, accentGeo };
  }, [w, h, d, dockFace, dockCount]);

  useEffect(() => () => {
    geos.darkGeo.dispose();
    geos.accentGeo.dispose();
  }, [geos]);

  return (
    <group position={[position[0], h / 2 - 0.06, position[2]]}>
      <mesh receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={wallColor} map={corrugatedTex ?? undefined} roughness={0.68} metalness={0.14} />
      </mesh>
      <mesh geometry={geos.darkGeo}>
        <meshStandardMaterial color="#475569" roughness={0.76} metalness={0.2} />
      </mesh>
      <mesh geometry={geos.accentGeo}>
        <meshStandardMaterial color={accentColor} roughness={0.58} metalness={0.18} />
      </mesh>
    </group>
  );
}

/** Tòa nhà điều hành trung tâm khu kho (màu trung tính để tôn 3 kho chính) */
function LogisticsControlOffice({
  position,
  facadeTex,
}: {
  position: [number, number, number];
  facadeTex: THREE.CanvasTexture | null;
}) {
  return (
    <group position={[position[0], 0, position[2]]}>
      <mesh position={[0, 4.8, 0]} receiveShadow>
        <boxGeometry args={[15, 9.6, 13]} />
        <meshStandardMaterial color="#cbd5e1" map={facadeTex ?? undefined} roughness={0.44} metalness={0.22} />
      </mesh>
      <mesh position={[0, 9.75, 0]}>
        <boxGeometry args={[15.4, 0.35, 13.4]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.22} />
      </mesh>
      <mesh position={[0, 0.7, 0]}>
        <boxGeometry args={[15.3, 1.4, 13.3]} />
        <meshStandardMaterial color="#334155" roughness={0.65} />
      </mesh>
      <mesh position={[-8.1, 1.8, 0]}>
        <boxGeometry args={[1.6, 0.16, 6.2]} />
        <meshStandardMaterial color="#64748b" roughness={0.48} metalness={0.25} />
      </mesh>
      <Text
        font="/fonts/ibm-plex-sans.ttf"
        position={[-7.55, 8.6, 0]}
        rotation={[0, -Math.PI / 2, 0]}
        fontSize={0.56}
        color="#334155"
        outlineWidth={0.035}
        outlineColor="#f8fafc"
        anchorX="center"
        anchorY="middle"
      >
        TRUNG TÂM ĐIỀU HÀNH
      </Text>
    </group>
  );
}

/** Cụm Bồn chứa nước PCCC & Trạm làm lạnh công nghiệp (màu trung tính) */
function IndustrialUtilityZone({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[13, 12]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.9} />
      </mesh>
      {[-3.2, 0.8].map((x, idx) => (
        <group key={`tank-${idx}`} position={[x, 0, -2.5]}>
          <mesh position={[0, 2.8, 0]}>
            <cylinderGeometry args={[1.65, 1.65, 5.6, 12]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.34} metalness={0.65} />
          </mesh>
          <mesh position={[0, 4.6, 0]}>
            <cylinderGeometry args={[1.68, 1.68, 0.36, 12]} />
            <meshStandardMaterial color={idx === 0 ? '#64748b' : '#94a3b8'} roughness={0.52} />
          </mesh>
        </group>
      ))}
      <mesh position={[2.2, 1.3, 2.8]}>
        <boxGeometry args={[4.8, 2.6, 2.6]} />
        <meshStandardMaterial color="#64748b" roughness={0.62} metalness={0.28} />
      </mesh>
      <group position={[-3.5, 0, 3.2]}>
        {[[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].map(([lx, lz], i) => (
          <mesh key={`leg-${i}`} position={[lx, 4.2, lz]}>
            <cylinderGeometry args={[0.1, 0.14, 8.4, 6]} />
            <meshStandardMaterial color="#64748b" metalness={0.5} />
          </mesh>
        ))}
        <mesh position={[0, 9.5, 0]}>
          <cylinderGeometry args={[1.7, 1.5, 2.6, 10]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
        </mesh>
      </group>
    </group>
  );
}

/** Bãi xếp Container 20ft/40ft (InstancedMesh màu trung tính) */
function ContainerYardStack({
  position,
  corrugatedTex,
}: {
  position: [number, number, number];
  corrugatedTex: THREE.CanvasTexture | null;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const containers = useMemo(
    () => [
      { pos: [0, 1.3, 0] as [number, number, number], color: '#475569' },
      { pos: [2.8, 1.3, 0] as [number, number, number], color: '#3b4a58' },
      { pos: [5.6, 1.3, 0] as [number, number, number], color: '#64748b' },
      { pos: [0, 3.9, 0] as [number, number, number], color: '#52606e' },
      { pos: [2.8, 3.9, 0] as [number, number, number], color: '#475569' },
      { pos: [0, 1.3, 7.2] as [number, number, number], color: '#64748b' },
      { pos: [2.8, 1.3, 7.2] as [number, number, number], color: '#3b4a58' },
    ],
    [],
  );
  useEffect(() => {
    if (!ref.current) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    containers.forEach((c, idx) => {
      dummy.position.set(c.pos[0], c.pos[1], c.pos[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ref.current!.setMatrixAt(idx, dummy.matrix);
      color.set(c.color);
      ref.current!.setColorAt(idx, color);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [containers]);
  return (
    <instancedMesh ref={ref} position={position} args={[undefined, undefined, containers.length]} receiveShadow>
      <boxGeometry args={[2.45, 2.55, 6.1]} />
      <meshStandardMaterial color="#ffffff" map={corrugatedTex ?? undefined} roughness={0.58} metalness={0.28} />
    </instancedMesh>
  );
}

/** Cổng chào Khu Kho FreshMart bắc ngang đường chính (cao 5.6m, xe tải đi lọt hoàn toàn bên dưới) */
function LogisticsParkGateArch() {
  return (
    <group position={[ROAD_CENTER_X, -0.05, 31.8]}>
      {/* Hai trụ cổng hai bên mép đường (x = 18 ± 4.8) */}
      {[-4.85, 4.85].map((px, i) => (
        <group key={`arch-col-${i}`} position={[px, 0, 0]}>
          <mesh position={[0, 3.0, 0]}>
            <boxGeometry args={[0.75, 6.0, 0.85]} />
            <meshStandardMaterial color="#1e293b" roughness={0.45} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.55, 0]}>
            <boxGeometry args={[0.92, 1.1, 1.02]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.5} />
          </mesh>
        </group>
      ))}
      {/* Dầm cổng bắc ngang ở độ cao 5.65m */}
      <mesh position={[0, 5.65, 0]}>
        <boxGeometry args={[10.8, 1.15, 0.95]} />
        <meshStandardMaterial color="#0f766e" roughness={0.38} metalness={0.28} />
      </mesh>
      <mesh position={[0, 5.65, 0.49]}>
        <boxGeometry args={[9.2, 0.82, 0.04]} />
        <meshStandardMaterial color="#ffffff" roughness={0.35} />
      </mesh>
      <Text
        font="/fonts/ibm-plex-sans.ttf"
        position={[0, 5.76, 0.53]}
        fontSize={0.38}
        color="#0f766e"
        anchorX="center"
        anchorY="middle"
      >
        FRESHMART LOGISTICS PARK
      </Text>
      <Text
        font="/fonts/ibm-plex-sans.ttf"
        position={[0, 5.42, 0.53]}
        fontSize={0.17}
        color="#334155"
        anchorX="center"
        anchorY="middle"
      >
        KHU KHO PHÂN PHỐI THÔNG MINH · KHO 1 – 3
      </Text>
      {/* Đèn báo làn xe trên cổng */}
      <mesh position={[-2.0, 5.02, 0.4]}>
        <boxGeometry args={[0.9, 0.12, 0.12]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
      <mesh position={[2.0, 5.02, 0.4]}>
        <boxGeometry args={[0.9, 0.12, 0.12]} />
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
    </group>
  );
}

/** Trạm cân xe tải điện tử gắn chìm trên làn xe nhập kho (phẳng mặt đường, xe chạy qua bình thường) */
function TruckWeighbridge() {
  return (
    <group position={[ROAD_CENTER_X - 2, -0.04, 24.5]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[3.2, 7.6]} />
        <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.55} />
      </mesh>
      {[-1.55, 1.55].map((wx, i) => (
        <mesh key={`wb-${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[wx, 0.008, 0]}>
          <planeGeometry args={[0.14, 7.6]} />
          <meshBasicMaterial color="#f59e0b" />
        </mesh>
      ))}
      {/* Bảng LED hiển thị trọng lượng xe bên mép đường */}
      <group position={[-2.4, 0, 0]}>
        <mesh position={[0, 1.1, 0]}>
          <cylinderGeometry args={[0.07, 0.09, 2.2, 6]} />
          <meshStandardMaterial color="#334155" metalness={0.5} />
        </mesh>
        <mesh position={[0, 2.2, 0]}>
          <boxGeometry args={[1.4, 0.65, 0.16]} />
          <meshStandardMaterial color="#0f172a" roughness={0.4} />
        </mesh>
        <Text
          font="/fonts/ibm-plex-sans.ttf"
          position={[0, 2.32, 0.1]}
          fontSize={0.13}
          color="#94a3b8"
          anchorX="center"
          anchorY="middle"
        >
          TRẠM CÂN 60T
        </Text>
        <Text
          font="/fonts/ibm-plex-sans.ttf"
          position={[0, 2.08, 0.1]}
          fontSize={0.19}
          color="#22c55e"
          anchorX="center"
          anchorY="middle"
        >
          READY · 00.0T
        </Text>
      </group>
    </group>
  );
}

/** Cột cờ khu kho với lá cờ bay nhẹ */
function EntranceFlagpoles({ paused }: { paused: boolean }) {
  const flagRefs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    if (paused) return;
    const t = clock.elapsedTime;
    flagRefs.current.forEach((f, idx) => {
      if (f) f.rotation.y = Math.sin(t * 2.4 + idx * 0.9) * 0.14;
    });
  });

  const colors = ['#0d9488', '#e11d48', '#2563eb'];
  return (
    <group position={[-7.5, -0.05, 31.2]}>
      {[-1.6, 0, 1.6].map((fx, idx) => (
        <group key={`flag-${idx}`} position={[fx, 0, 0]}>
          <mesh position={[0, 3.0, 0]}>
            <cylinderGeometry args={[0.04, 0.06, 6.0, 6]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.75} roughness={0.25} />
          </mesh>
          <mesh
            ref={el => {
              flagRefs.current[idx] = el;
            }}
            position={[0.55, 5.45, 0]}
          >
            <boxGeometry args={[1.1, 0.68, 0.03]} />
            <meshStandardMaterial color={colors[idx]!} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const BLVD_LAMP_X = [-54, -30, -6, 30, 54, 78];

function InstancedBoulevardLamps() {
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const bulbRef = useRef<THREE.InstancedMesh>(null);
  const poleGeo = useMemo(() => {
    const p = new THREE.CylinderGeometry(0.07, 0.11, 5.8, 6).translate(0, 2.9, 0);
    const arm = new THREE.BoxGeometry(1.4, 0.08, 0.09).translate(0.65, 5.75, 0);
    const merged = mergeGeometries([p, arm], false);
    p.dispose();
    arm.dispose();
    return merged;
  }, []);
  useEffect(() => {
    const dummy = new THREE.Object3D();
    BLVD_LAMP_X.forEach((lx, i) => {
      dummy.position.set(lx, -0.04, BOULEVARD_Z - BOULEVARD_WIDTH / 2 - 1.5);
      dummy.rotation.set(0, -Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleRef.current?.setMatrixAt(i, dummy.matrix);
      dummy.position.set(lx, -0.04 + 5.68, BOULEVARD_Z - BOULEVARD_WIDTH / 2 - 1.5 - 1.22);
      dummy.updateMatrix();
      bulbRef.current?.setMatrixAt(i, dummy.matrix);
    });
    if (poleRef.current) poleRef.current.instanceMatrix.needsUpdate = true;
    if (bulbRef.current) bulbRef.current.instanceMatrix.needsUpdate = true;
  }, []);
  useEffect(() => () => { poleGeo.dispose(); }, [poleGeo]);
  return (
    <group>
      <instancedMesh ref={poleRef} args={[poleGeo, undefined, BLVD_LAMP_X.length]}>
        <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={bulbRef} args={[undefined, undefined, BLVD_LAMP_X.length]}>
        <boxGeometry args={[0.65, 0.1, 0.28]} />
        <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={0.45} />
      </instancedMesh>
    </group>
  );
}

function TrafficSignal({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 2.4, 0]}>
        <cylinderGeometry args={[0.08, 0.11, 4.8, 6]} />
        <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[1.1, 4.6, 0]}>
        <boxGeometry args={[2.3, 0.1, 0.1]} />
        <meshStandardMaterial color="#1e293b" metalness={0.6} />
      </mesh>
      <mesh position={[1.8, 4.35, 0]}>
        <boxGeometry args={[0.32, 0.86, 0.26]} />
        <meshStandardMaterial color="#0f172a" roughness={0.5} />
      </mesh>
      <mesh position={[1.8, 4.62, 0.14]}>
        <circleGeometry args={[0.09, 8]} />
        <meshBasicMaterial color="#ef4444" />
      </mesh>
      <mesh position={[1.8, 4.35, 0.14]}>
        <circleGeometry args={[0.09, 8]} />
        <meshBasicMaterial color="#f59e0b" />
      </mesh>
      <mesh position={[1.8, 4.08, 0.14]}>
        <circleGeometry args={[0.09, 8]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
    </group>
  );
}

function BoulevardTraffic({ paused }: { paused: boolean }) {
  const car1 = useRef<THREE.Group>(null);
  const van1 = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (paused) return;
    const t = clock.elapsedTime;
    if (van1.current) {
      van1.current.position.set(((t * 6.0 + 140) % 200) - 100, -0.04, BOULEVARD_Z + 2.1);
    }
    if (car1.current) {
      car1.current.position.set(100 - ((t * 7.2 + 20) % 200), -0.04, BOULEVARD_Z - 2.1);
    }
  });

  return (
    <group>
      <group ref={van1} position={[20, -0.04, BOULEVARD_Z + 2.1]} rotation={[0, Math.PI / 2, 0]}>
        <DeliveryVan color="#f8fafc" stripe="#475569" />
      </group>
      <group ref={car1} position={[35, -0.04, BOULEVARD_Z - 2.1]} rotation={[0, -Math.PI / 2, 0]}>
        <ParkedCar position={[0, 0, 0]} color="#475569" />
      </group>
    </group>
  );
}

function InstancedZebraCrossings() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const offsets = useMemo(() => [-3.2, -2.1, -1, 0.1, 1.2, 2.3, 3.4], []);
  useEffect(() => {
    if (!ref.current) return;
    const dummy = new THREE.Object3D();
    offsets.forEach((offset, idx) => {
      dummy.position.set(ROAD_CENTER_X + offset, -0.024, BOULEVARD_Z - BOULEVARD_WIDTH / 2 - 0.2);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      ref.current!.setMatrixAt(idx, dummy.matrix);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [offsets]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, offsets.length]}>
      <planeGeometry args={[0.55, 2.4]} />
      <meshBasicMaterial color="#f8fafc" transparent opacity={0.85} />
    </instancedMesh>
  );
}

function InstancedBoulevardDashes() {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    if (!ref.current) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 34; i++) {
      dummy.position.set(-100 + i * 6, -0.025, BOULEVARD_Z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      ref.current.setMatrixAt(i, dummy.matrix);
    }
    ref.current.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, 34]}>
      <planeGeometry args={[2.6, 0.16]} />
      <meshBasicMaterial color="#fbbf24" />
    </instancedMesh>
  );
}

export function SurroundingWorld({ paused }: { paused: boolean }) {
  const grassTex = useMemo(() => getGrassTexture(42, 42), []);
  const asphaltTex = useMemo(() => getAsphaltTexture(3, 28), []);
  const boulevardTex = useMemo(() => getAsphaltTexture(40, 3), []);
  const concreteTex = useMemo(() => getConcreteYardTexture(14, 26), []);
  const facadeTex = useMemo(() => getFacadeWindowTexture(3, 3), []);
  const corrugatedTex = useMemo(() => getCorrugatedMetalTexture(10, 2), []);

  return (
    <group>
      {/* Nền cỏ xanh tự nhiên bao quanh toàn khu công nghiệp logistics */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.078, -15]} receiveShadow>
        <planeGeometry args={[460, 460]} />
        <meshStandardMaterial color="#8fa588" map={grassTex ?? undefined} roughness={0.96} />
      </mesh>

      {/* Sân bê tông mở rộng cho khu kho phụ trợ Đông & Tây */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[50, -0.064, -14]} receiveShadow>
        <planeGeometry args={[52, 136]} />
        <meshStandardMaterial color="#c3ccd3" map={concreteTex ?? undefined} roughness={0.88} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-48, -0.064, -14]} receiveShadow>
        <planeGeometry args={[48, 136]} />
        <meshStandardMaterial color="#c3ccd3" map={concreteTex ?? undefined} roughness={0.88} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.064, -84]} receiveShadow>
        <planeGeometry args={[146, 36]} />
        <meshStandardMaterial color="#c3ccd3" map={concreteTex ?? undefined} roughness={0.88} />
      </mesh>

      {/* Đường trục chính kéo dài & đại lộ phía Nam (màu asphalt đậm) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[ROAD_CENTER_X, -0.048, -110]}>
        <planeGeometry args={[ROAD_WIDTH, 92]} />
        <meshStandardMaterial color="#303842" map={asphaltTex ?? undefined} roughness={0.9} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[ROAD_CENTER_X, -0.048, 65]}>
        <planeGeometry args={[ROAD_WIDTH, 62]} />
        <meshStandardMaterial color="#303842" map={asphaltTex ?? undefined} roughness={0.9} />
      </mesh>

      {/* Vỉa hè dọc đường trục */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[ROAD_CENTER_X + ROAD_WIDTH / 2 + 1.1, -0.04, -15]}>
        <planeGeometry args={[2.2, 190]} />
        <meshStandardMaterial color="#dde3e9" roughness={0.86} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[ROAD_CENTER_X - ROAD_WIDTH / 2 - 0.6, -0.04, 29]}>
        <planeGeometry args={[1.2, 10]} />
        <meshStandardMaterial color="#dde3e9" roughness={0.86} />
      </mesh>

      {/* Đại lộ ngoài cổng khu kho */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.042, BOULEVARD_Z]}>
        <planeGeometry args={[320, BOULEVARD_WIDTH]} />
        <meshStandardMaterial color="#2b333c" map={boulevardTex ?? undefined} roughness={0.9} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.036, BOULEVARD_Z - BOULEVARD_WIDTH / 2 - 1.1]}>
        <planeGeometry args={[320, 2.2]} />
        <meshStandardMaterial color="#dde3e9" roughness={0.86} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.036, BOULEVARD_Z + BOULEVARD_WIDTH / 2 + 1.1]}>
        <planeGeometry args={[320, 2.2]} />
        <meshStandardMaterial color="#dde3e9" roughness={0.86} />
      </mesh>
      <InstancedBoulevardDashes />
      <InstancedZebraCrossings />

      <TrafficSignal position={[13.2, -0.04, 33.4]} />
      <InstancedBoulevardLamps />
      <BoulevardTraffic paused={paused} />

      {/* Cổng chào Khu Kho FreshMart & Trạm cân xe tải điện tử */}
      <LogisticsParkGateArch />
      <TruckWeighbridge />
      <EntranceFlagpoles paused={paused} />

      {/* Bãi đỗ xe nhân viên có mái che pin mặt trời */}
      <group position={[-15.2, 0, 26.5]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.042, 0]} receiveShadow>
          <planeGeometry args={[12.5, 11.5]} />
          <meshStandardMaterial color="#303842" map={asphaltTex ?? undefined} roughness={0.9} />
        </mesh>
        {[-4.4, -1.6, 1.2, 4.0].map((px, i) => (
          <mesh key={`stall-${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[px, -0.032, -2.5]}>
            <planeGeometry args={[0.1, 4.8]} />
            <meshBasicMaterial color="#f8fafc" transparent opacity={0.85} />
          </mesh>
        ))}
        {[-4.2, 0, 4.2].map((cx, i) => (
          <mesh key={`carport-col-${i}`} position={[cx, 1.35, -3.9]}>
            <cylinderGeometry args={[0.09, 0.11, 2.7, 6]} />
            <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.35} />
          </mesh>
        ))}
        <mesh position={[0, 2.72, -2.8]} rotation={[0.14, 0, 0]}>
          <boxGeometry args={[10.4, 0.08, 4.4]} />
          <meshStandardMaterial color="#1e293b" roughness={0.28} metalness={0.65} />
        </mesh>
        <ParkedCar position={[-3.0, -0.04, -2.6]} color="#f8fafc" />
        <ParkedCar position={[-0.2, -0.04, -2.6]} color="#475569" />
        <ParkedCar position={[2.6, -0.04, -2.6]} color="#64748b" />
        <ParkedCar position={[-3.0, -0.04, 3.0]} rotationY={Math.PI} color="#3b82f6" />
      </group>

      {/* Hàng rào / tường bao khuôn viên 3 kho trung tâm */}
      <mesh position={[0, 0.25, -62.5]}>
        <boxGeometry args={[48, 0.5, 0.35]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.82} />
      </mesh>
      <mesh position={[-12, 0.2, 33.2]}>
        <boxGeometry args={[22, 0.4, 0.35]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.82} />
      </mesh>

      {/* === PHÍA ĐÔNG ĐƯỜNG CHÍNH: TÒA NHÀ ĐIỀU HÀNH + KHO LẠNH & CROSS-DOCK (MÀU TRUNG TÍNH) === */}
      <LogisticsControlOffice position={[40, -0.05, 18]} facadeTex={facadeTex} />
      <IndustrialWarehouseBlock
        position={[44, 0, -8]}
        size={[18, 6.2, 24]}
        wallColor="#dfe5eb"
        accentColor="#64748b"
        corrugatedTex={corrugatedTex}
        dockFace="west"
        dockCount={4}
      />
      <IndustrialUtilityZone position={[42, -0.05, -34]} />
      <IndustrialWarehouseBlock
        position={[46, 0, -56]}
        size={[22, 6.8, 18]}
        wallColor="#d7dfe6"
        accentColor="#52606e"
        corrugatedTex={corrugatedTex}
        dockFace="west"
        dockCount={3}
      />

      {/* === PHÍA TÂY KHUÔN VIÊN: BÃI CONTAINER & KHO PHÂN LOẠI PHỤ TRỢ === */}
      <ContainerYardStack position={[-33, -0.05, -6]} corrugatedTex={corrugatedTex} />
      <IndustrialWarehouseBlock
        position={[-46, 0, -34]}
        size={[20, 6.5, 28]}
        wallColor="#dce3ea"
        accentColor="#64748b"
        corrugatedTex={corrugatedTex}
        dockFace="east"
        dockCount={4}
      />
      <IndustrialWarehouseBlock
        position={[-46, 0, 10]}
        size={[20, 5.8, 22]}
        wallColor="#e2e8ee"
        accentColor="#52606e"
        corrugatedTex={corrugatedTex}
        dockFace="east"
        dockCount={3}
      />

      {/* === PHÍA BẮC KHU KHO: TRUNG TÂM LOGISTICS ĐÔNG LẠNH & KHO DỰ TRỮ === */}
      <IndustrialWarehouseBlock
        position={[-24, 0, -84]}
        size={[32, 7.2, 20]}
        wallColor="#dfe5eb"
        accentColor="#64748b"
        corrugatedTex={corrugatedTex}
        dockFace="south"
        dockCount={5}
      />
      <IndustrialWarehouseBlock
        position={[24, 0, -84]}
        size={[34, 7.5, 20]}
        wallColor="#d7dfe6"
        accentColor="#52606e"
        corrugatedTex={corrugatedTex}
        dockFace="south"
        dockCount={5}
      />

      {/* Hệ thống cây xanh công viên công nghiệp (InstancedMesh) */}
      <InstancedParkTrees />
    </group>
  );
}
