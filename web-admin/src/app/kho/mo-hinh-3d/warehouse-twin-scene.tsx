'use client';

import { Fragment, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Billboard, Environment, Lightformer, MapControls, Text } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Inventory } from '../../../lib/inventory-api';
import {
  ForkliftVehicle,
  FreightTruckModel,
  LogisticsPallet,
  LogisticsYard,
  packagingFor,
  ROAD_CENTER_X,
  ROAD_CENTER_Z,
  ROAD_LANES,
  ROAD_LENGTH,
  ROAD_WIDTH,
  YardTraffic,
} from './logistics-yard';
import { WarehouseDetails } from './warehouse-details';
import { SurroundingWorld } from './surrounding-world';
import {
  getAsphaltTexture,
  getCartonTexture,
  getConcreteYardTexture,
  getCorrugatedMetalTexture,
  getEpoxyConcreteTexture,
  getEpoxyRoughnessTexture,
  getSkyDomeTexture,
  getWoodPalletTexture,
} from './procedural-textures';
import type { AccessPhase } from './warehouse-door-experience';

type SceneTargets = {
  truck: THREE.Group | null;
  fork: THREE.Group | null;
  destinationFork: THREE.Group | null;
  employee: THREE.Group | null;
};

export type DemoState = 'IDLE' | 'TRUCK_APPROACHING' | 'TRUCK_DOCKING' | 'DOCKED' | 'TRUCK_UNLOADING' | 'WORKER_APPROACHING' | 'FORKLIFT_TO_TRUCK' | 'PALLET_UNLOADING' | 'IOT_CAMERA_SIMULATED' | 'WAITING_CONFIRMATION' | 'GOODS_RECEIVED' | 'MOVE_TO_STORAGE' | 'STORED' | 'TRANSFER_PREPARING' | 'FORKLIFT_PICKUP' | 'MOVE_TO_OUTBOUND' | 'IOT_CAMERA_OUT_SIMULATED' | 'FORKLIFT_DELIVER_TO_TRUCK' | 'TRANSFER_LOADING_TRUCK' | 'WAITING_DISPATCH_CONFIRM' | 'DISPATCHED' | 'IN_TRANSIT' | 'DESTINATION_ARRIVAL' | 'DESTINATION_PALLET_PICKUP' | 'IOT_CAMERA_IN_SIMULATED' | 'WAITING_RECEIVE_CONFIRM' | 'RECEIVED' | 'COMPLETE';
export type FefoRiskStatus = { severity: 'EXPIRED' | 'WARNING'; daysRemaining: number };
export const WAREHOUSE_BRANCH_PALETTE = ['#0D9488', '#2563EB', '#D97706'] as const;
export function getWarehouseIdentityColor(
  site: { id?: string; code?: string; storeId?: string; storeName?: string; color?: string },
  fallbackIndex = 0,
): string {
  if (site.color) return site.color;
  const code = (site.code ?? '').toUpperCase();
  const storeName = (site.storeName ?? '').toLowerCase();
  if (code.includes('001') || storeName.includes('ba đình') || storeName.includes('ba dinh')) return '#0D9488';
  if (code.includes('002') || storeName.includes('hải châu') || storeName.includes('hai chau')) return '#2563EB';
  if (code.includes('003') || storeName.includes('quận 1') || storeName.includes('quan 1')) return '#D97706';
  const key = site.storeId || site.id || code;
  if (!key) return WAREHOUSE_BRANCH_PALETTE[fallbackIndex % WAREHOUSE_BRANCH_PALETTE.length]!;
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return WAREHOUSE_BRANCH_PALETTE[hash % WAREHOUSE_BRANCH_PALETTE.length]!;
}
type Site = { id: string; name: string; code: string; storeId?: string; storeName: string; color?: string; items: Inventory[] };
type Props = {
  demoRunId: number; onMotionComplete: (state: DemoState) => void; warehouseName: string;
  destinationWarehouseId: string; campusWarehouses: Site[]; transferMode: boolean; items: Inventory[];
  selectedItem: Inventory | null; onSelectItem: (item: Inventory) => void; selectedZone: string;
  onSelectZone: (zone: string) => void; selectedWarehouseId?: string; onSelectWarehouse?: (id: string) => void;
  demoState: DemoState; demoPaused: boolean;
  demoProduct: { code: string; name: string; unit: string } | null; demoInventory?: Inventory;
  fefoRiskBySku?: Record<string, FefoRiskStatus>;
  accessDoorState?: 'OPEN' | 'CLOSED' | 'UNKNOWN'; accessAlert?: boolean;
  accessFocus?: boolean; onAccessMotionComplete?: (phase: AccessPhase) => void; accessEmployeePhase?: AccessPhase; accessEmployeeName?: string; onSelectDoor?: () => void;
  speedMultiplier?: number;
};

const movement = new Set<DemoState>(['TRUCK_APPROACHING','TRUCK_DOCKING','TRUCK_UNLOADING','FORKLIFT_TO_TRUCK','FORKLIFT_PICKUP','MOVE_TO_OUTBOUND','MOVE_TO_STORAGE','TRANSFER_LOADING_TRUCK','IN_TRANSIT','DESTINATION_ARRIVAL','DESTINATION_PALLET_PICKUP','TRANSFER_PREPARING','IOT_CAMERA_SIMULATED','IOT_CAMERA_IN_SIMULATED','FORKLIFT_DELIVER_TO_TRUCK']);
const route: Partial<Record<DemoState, [number, number][]>> = {
  // Inbound truck parks to the right of the entrance, leaving the doorway and camera aisle clear.
  // Start on the centre of the inbound lane, follow the road straight, then turn once at the apron.
  TRUCK_APPROACHING: [[ROAD_LANES[0],28],[ROAD_LANES[0],15],[ROAD_LANES[0],11.5],[9,11.5],[4.4,11.5]], TRUCK_DOCKING: [[4.4,11.5],[3.8,11.5]],
  WORKER_APPROACHING: [[10,5.1],[10,10]],
  // Approach the inbound truck's rear loading edge from the east apron.
  FORKLIFT_TO_TRUCK: [[10,10],[10,11.5],[8.8,11.5]],
  // Pass through the clear front doorway (x=-4.7), turn in the yard apron (z=12.6), and enter the camera gate from the front.
  // Keeping x=-4.7 all the way through the door guarantees large clearance from the racks at x=-1.8.
  MOVE_TO_OUTBOUND: [[-4.7,-.3],[-4.7,4.5],[-4.7,8.2],[-4.7,12.6],[6,12.6],[6,9.2]],
  // Back straight out through guard bollards (z=12.6), turn onto the east apron (z=14.6), and drive straight (+X) up to the rear doors of the parked truck at [16, 10.7] (rear door at x=14.39, z=10.7).
  FORKLIFT_DELIVER_TO_TRUCK: [[6,9.2],[6,14.6],[11.6,14.6],[11.6,10.7],[12.8,10.7]],
  // Back out of receiving bay past bollards (z=12.6), move to doorway axis (x=-4.7), and drive straight through the front door into the west aisle.
  MOVE_TO_STORAGE: [[-6,9.2],[-6,12.6],[-4.7,12.6],[-4.7,8.2],[-4.7,4.5],[-4.7,-1.3]],
  IN_TRANSIT: [[16,10.7],[16,-10],[16,-28]],
  DESTINATION_ARRIVAL: [[16,-12.5],[9,-12.5],[4.4,-12.5],[3.8,-12.5]],
  IOT_CAMERA_SIMULATED: [[8.8,11.5],[8.8,14.2],[-6,14.2],[-6,9.2]],
  IOT_CAMERA_IN_SIMULATED: [[1.2,-26],[0,-27],[-5.5,-27]],
};
type GridNode = { x: number; z: number; g: number; f: number };
const PICKUP_START: [number,number] = [0,11.8];
const PICKUP_STAGING: [number,number] = [-4.7,-.3];
const transferPickupRoute: [number, number][] = [
  [0, 11.8],
  [0, 8.8],
  [-4.7, 8.8],
  [-4.7, 6.8],
  [-4.7, 4.5],
  [-4.7, -0.3],
];
function smoothstep(a: number, b: number, x: number) { const t = THREE.MathUtils.clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); }
/** Frame-rate independent shortest-path angle damping (prevents heading snaps at waypoints). */
function dampAngle(current: number, target: number, lambda: number, delta: number) {
  const diff = Math.atan2(Math.sin(target-current), Math.cos(target-current));
  return current + diff*(1-Math.exp(-lambda*delta));
}
type CachedSpline = { path: THREE.Vector3[]; lengths: number[]; total: number };
const ROUTE_SPLINE_CACHE = new WeakMap<[number, number][], Map<number, CachedSpline>>();
const TMP_P = new THREE.Vector3();
const TMP_REAR = new THREE.Vector3();
const TMP_FRONT = new THREE.Vector3();

function getCachedSpline(points: [number, number][], corner: number): CachedSpline {
  let byCorner = ROUTE_SPLINE_CACHE.get(points);
  if (!byCorner) {
    byCorner = new Map();
    ROUTE_SPLINE_CACHE.set(points, byCorner);
  }
  const existing = byCorner.get(corner);
  if (existing) return existing;

  const path: THREE.Vector3[] = [new THREE.Vector3(points[0][0], 0, points[0][1])];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = new THREE.Vector3(points[i - 1][0], 0, points[i - 1][1]);
    const turn = new THREE.Vector3(points[i][0], 0, points[i][1]);
    const next = new THREE.Vector3(points[i + 1][0], 0, points[i + 1][1]);
    const radius = Math.min(corner, prev.distanceTo(turn) * 0.32, next.distanceTo(turn) * 0.32);
    const before = turn.clone().add(prev.clone().sub(turn).normalize().multiplyScalar(radius));
    const after = turn.clone().add(next.clone().sub(turn).normalize().multiplyScalar(radius));
    path.push(before);
    for (let s = 1; s <= 6; s++) {
      const t = s / 6;
      path.push(before.clone().multiplyScalar((1 - t) * (1 - t)).add(turn.clone().multiplyScalar(2 * (1 - t) * t)).add(after.clone().multiplyScalar(t * t)));
    }
  }
  path.push(new THREE.Vector3(points.at(-1)![0], 0, points.at(-1)![1]));
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + path[i].distanceTo(path[i - 1]));
  const built: CachedSpline = { path, lengths, total: lengths.at(-1)! };
  byCorner.set(corner, built);
  return built;
}

function evalSplineDistance(spline: CachedSpline, distance: number, out: THREE.Vector3) {
  const target = THREE.MathUtils.clamp(distance, 0, spline.total);
  let i = 1;
  while (i < spline.lengths.length - 1 && spline.lengths[i] < target) i++;
  const t = (target - spline.lengths[i - 1]) / Math.max(0.0001, spline.lengths[i] - spline.lengths[i - 1]);
  out.copy(spline.path[i - 1]!).lerp(spline.path[i]!, t);
}

/** Smooth, clearance-conscious turns and distance-based motion (zero per-frame allocations). */
function sampleRoute(points: [number, number][], progress: number, corner = .4) {
  if (points.length < 2) return { x: points[0]?.[0] ?? 0, z: points[0]?.[1] ?? 0, dx: 0, dz: -1 };
  const spline = getCachedSpline(points, corner);
  const target = THREE.MathUtils.clamp(progress, 0, 1) * spline.total;
  evalSplineDistance(spline, target, TMP_P);
  evalSplineDistance(spline, target - 0.42, TMP_REAR);
  evalSplineDistance(spline, target + 0.42, TMP_FRONT);
  TMP_FRONT.sub(TMP_REAR).normalize();
  return { x: TMP_P.x, z: TMP_P.z, dx: TMP_FRONT.x, dz: TMP_FRONT.z };
}

function Label({ children, position, color = '#0f172a', bg = '#ffffff', border = '#0f766e', size = .22 }: { children: string; position: [number,number,number]; color?: string; bg?: string; border?: string; size?: number }) {
  const padX = Math.max(1.5, Math.min(5.6, children.length * size * 0.56 + 0.52));
  const padY = size * 1.95;
  return (
    <Billboard position={position}>
      <mesh position={[0, 0, -0.02]}>
        <planeGeometry args={[padX + 0.09, padY + 0.08]} />
        <meshBasicMaterial color={border} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -0.01]}>
        <planeGeometry args={[padX, padY]} />
        <meshBasicMaterial color={bg} toneMapped={false} />
      </mesh>
      <Text font="/fonts/ibm-plex-sans.ttf" fontSize={size} color={color} anchorX="center" anchorY="middle" maxWidth={5.4}>
        {children}
      </Text>
    </Billboard>
  );
}
const RACK_PALLET_GEO = new THREE.BoxGeometry(0.94, 0.075, 0.8);
const RACK_BOX_GEO = new THREE.BoxGeometry(0.86, 0.48, 0.72);
const RACK_FEFO_TAG_GEO = new THREE.BoxGeometry(0.24, 0.09, 0.03);
const RACK_LABEL_GEO = new THREE.BoxGeometry(0.28, 0.16, 0.012);

const RACK_POST_MAT = new THREE.MeshStandardMaterial({ color: '#1e3a5f', metalness: 0.52, roughness: 0.4 });
const RACK_GUARD_MAT = new THREE.MeshStandardMaterial({ color: '#d99b1e', metalness: 0.22, roughness: 0.46 });
const RACK_BEAM_MAT = new THREE.MeshStandardMaterial({ color: '#c85a17', metalness: 0.3, roughness: 0.45 });
const RACK_DECK_MAT = new THREE.MeshStandardMaterial({ color: '#8f9ba6', metalness: 0.48, roughness: 0.44 });
const RACK_LABEL_MAT = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 });
const FEFO_WARN_MAT = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.38, emissive: '#c2410c', emissiveIntensity: 0.18 });
const FEFO_EXPIRED_MAT = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, emissive: '#991b1b', emissiveIntensity: 0.28 });

function buildMergedPart(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  parts.forEach(p => p.dispose());
  return merged;
}

function makeTranslatedBox(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

const RACK_MERGED_POSTS_GEO = buildMergedPart([
  ...[-1.55, 1.55].flatMap(px => [
    ...[-0.48, 0.48].map(pz => makeTranslatedBox(0.11, 4, 0.11, px, 2, pz)),
    ...[0.55, 1.7, 2.85, 3.88].map(ty => makeTranslatedBox(0.05, 0.05, 0.98, px, ty, 0)),
    ...[1.12, 2.28, 3.36].map((dy, di) => makeTranslatedBox(0.045, 0.045, 1.24, px, dy, 0, di % 2 === 0 ? 0.64 : -0.64)),
  ]),
  ...[0, 1, 2, 3].flatMap(level =>
    [-1.48, 1.48].map(px => makeTranslatedBox(0.1, 0.32, 1.02, px, 0.67 + level * 0.86, 0)),
  ),
]);

const RACK_MERGED_GUARDS_GEO = buildMergedPart(
  [-1.55, 1.55].flatMap(px => [-0.48, 0.48].map(pz => makeTranslatedBox(0.16, 0.42, 0.16, px, 0.21, pz))),
);

const RACK_MERGED_BEAMS_GEO = buildMergedPart(
  [0, 1, 2, 3].map(level => makeTranslatedBox(3.3, 0.11, 1.05, 0, 0.72 + level * 0.86, 0)),
);

const RACK_MERGED_DECKS_GEO = buildMergedPart([
  ...[0, 1, 2, 3].map(level => makeTranslatedBox(3.06, 0.025, 0.94, 0, 0.785 + level * 0.86, 0)),
  ...[-1.55, 1.55].flatMap(px => [-0.48, 0.48].map(pz => makeTranslatedBox(0.24, 0.03, 0.24, px, 0.015, pz))),
]);

let sharedRackBoxMats: {
  cardboard: THREE.MeshStandardMaterial;
  cardboardDark: THREE.MeshStandardMaterial;
  blue: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  selected: THREE.MeshStandardMaterial;
  woodPallet: THREE.MeshStandardMaterial;
} | null = null;

function getSharedRackBoxMats() {
  if (sharedRackBoxMats) return sharedRackBoxMats;
  const kraftTex = getCartonTexture('kraft');
  const kraftDarkTex = getCartonTexture('kraftDark');
  const blueTex = getCartonTexture('blue');
  const whiteTex = getCartonTexture('white');
  const woodTex = getWoodPalletTexture();
  sharedRackBoxMats = {
    cardboard: new THREE.MeshStandardMaterial({ color: '#ffffff', map: kraftTex ?? undefined, roughness: 0.8, metalness: 0.04 }),
    cardboardDark: new THREE.MeshStandardMaterial({ color: '#ffffff', map: kraftDarkTex ?? undefined, roughness: 0.82, metalness: 0.04 }),
    blue: new THREE.MeshStandardMaterial({ color: '#ffffff', map: blueTex ?? undefined, roughness: 0.58, metalness: 0.1 }),
    white: new THREE.MeshStandardMaterial({ color: '#ffffff', map: whiteTex ?? undefined, roughness: 0.65, metalness: 0.06 }),
    selected: new THREE.MeshStandardMaterial({ color: '#99f6e4', map: kraftTex ?? undefined, roughness: 0.45, metalness: 0.12, emissive: '#0d9488', emissiveIntensity: 0.32 }),
    woodPallet: new THREE.MeshStandardMaterial({ color: '#ffffff', map: woodTex ?? undefined, roughness: 0.86, metalness: 0.02 }),
  };
  return sharedRackBoxMats;
}

type RackBoxBucket = 'cardboard' | 'cardboardDark' | 'blue' | 'white' | 'selected';
const RACK_BOX_BUCKETS: RackBoxBucket[] = ['cardboard', 'cardboardDark', 'blue', 'white', 'selected'];
const RACK_ROWS = [-3, 0.5] as const;
const RACK_COLS = [-1.8, 2.2, 6.2] as const;

type InstancedMatrixEntry = { m: THREE.Matrix4; item: Inventory };

const WarehouseRacksInstanced = memo(function WarehouseRacksInstanced({
  stocks,
  onSelect,
  selectedItemId,
  fefoRiskBySku,
  castShadows = true,
}: {
  stocks: Inventory[];
  onSelect: (item: Inventory) => void;
  selectedItemId?: string;
  fefoRiskBySku?: Record<string, FefoRiskStatus>;
  castShadows?: boolean;
}) {
  const boxMats = useMemo(() => getSharedRackBoxMats(), []);
  const postsRef = useRef<THREE.InstancedMesh>(null);
  const guardsRef = useRef<THREE.InstancedMesh>(null);
  const beamsRef = useRef<THREE.InstancedMesh>(null);
  const decksRef = useRef<THREE.InstancedMesh>(null);
  const palletRef = useRef<THREE.InstancedMesh>(null);
  const labelRef = useRef<THREE.InstancedMesh>(null);
  const warnRef = useRef<THREE.InstancedMesh>(null);
  const expiredRef = useRef<THREE.InstancedMesh>(null);
  const bucketRefs = useRef<Record<RackBoxBucket, THREE.InstancedMesh | null>>({
    cardboard: null,
    cardboardDark: null,
    blue: null,
    white: null,
    selected: null,
  });

  // Set static 6 rack steel frames once
  useEffect(() => {
    const dummy = new THREE.Object3D();
    let idx = 0;
    RACK_ROWS.forEach((rz) => {
      RACK_COLS.forEach((rx) => {
        dummy.position.set(rx, 0, rz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postsRef.current?.setMatrixAt(idx, dummy.matrix);
        guardsRef.current?.setMatrixAt(idx, dummy.matrix);
        beamsRef.current?.setMatrixAt(idx, dummy.matrix);
        decksRef.current?.setMatrixAt(idx, dummy.matrix);
        idx++;
      });
    });
    [postsRef.current, guardsRef.current, beamsRef.current, decksRef.current].forEach((m) => {
      if (m) m.instanceMatrix.needsUpdate = true;
    });
  }, []);

  const layout = useMemo(() => {
    const pallets: THREE.Matrix4[] = [];
    const labels: THREE.Matrix4[] = [];
    const warns: THREE.Matrix4[] = [];
    const expireds: THREE.Matrix4[] = [];
    const buckets: Record<RackBoxBucket, InstancedMatrixEntry[]> = {
      cardboard: [],
      cardboardDark: [],
      blue: [],
      white: [],
      selected: [],
    };
    if (!stocks.length) return { pallets, labels, warns, expireds, buckets };

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    RACK_ROWS.forEach((rz, row) => {
      RACK_COLS.forEach((rx, col) => {
        const rotated = stocks.slice(row * 3 + col).concat(stocks.slice(0, row * 3 + col));
        for (let level = 0; level < 4; level++) {
          for (let i = 0; i < 3; i++) {
            const item = rotated[(level * 3 + i) % rotated.length];
            if (!item) continue;
            const slotX = rx - 1.08 + i * 1.08;
            const slotY = 0.72 + level * 0.86 + 0.1;
            const slotZ = rz;

            const pMat = new THREE.Matrix4();
            pos.set(slotX, slotY + 0.015, slotZ);
            scl.set(1, 1, 1);
            pMat.compose(pos, quat, scl);
            pallets.push(pMat);

            const pkg = packagingFor(item.sku.product.name);
            const variant = (level * 3 + i) % 2;
            const matKey: RackBoxBucket = item.id === selectedItemId
              ? 'selected'
              : pkg === 'cardboard'
                ? (variant === 0 ? 'cardboard' : 'cardboardDark')
                : pkg;
            const sx = variant === 0 ? 1 : 0.95;
            const sy = variant === 0 ? 1 : 0.92;
            const sz = variant === 0 ? 1 : 0.96;

            const bMat = new THREE.Matrix4();
            pos.set(slotX, slotY + 0.28 * sy, slotZ);
            scl.set(sx, sy, sz);
            bMat.compose(pos, quat, scl);
            buckets[matKey].push({ m: bMat, item });

            const lMat = new THREE.Matrix4();
            pos.set(slotX, slotY + 0.28 * sy, slotZ + 0.366 * sz);
            scl.set(sx, sy, sz);
            lMat.compose(pos, quat, scl);
            labels.push(lMat);

            const risk = fefoRiskBySku?.[item.skuId];
            if (risk) {
              const fMat = new THREE.Matrix4();
              pos.set(slotX + 0.26 * sx, slotY + 0.28 * sy + 0.16 * sy, slotZ + 0.372 * sz);
              scl.set(sx, sy, sz);
              fMat.compose(pos, quat, scl);
              (risk.severity === 'EXPIRED' ? expireds : warns).push(fMat);
            }
          }
        }
      });
    });

    return { pallets, labels, warns, expireds, buckets };
  }, [stocks, selectedItemId, fefoRiskBySku]);

  useEffect(() => {
    const apply = (mesh: THREE.InstancedMesh | null, list: THREE.Matrix4[]) => {
      if (!mesh) return;
      mesh.count = list.length;
      for (let i = 0; i < list.length; i++) mesh.setMatrixAt(i, list[i]!);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    apply(palletRef.current, layout.pallets);
    apply(labelRef.current, layout.labels);
    apply(warnRef.current, layout.warns);
    apply(expiredRef.current, layout.expireds);
    RACK_BOX_BUCKETS.forEach((key) => {
      const list = layout.buckets[key];
      const mesh = bucketRefs.current[key];
      if (!mesh) return;
      mesh.count = list.length;
      for (let i = 0; i < list.length; i++) mesh.setMatrixAt(i, list[i]!.m);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }, [layout]);

  return (
    <group>
      <instancedMesh ref={postsRef} args={[RACK_MERGED_POSTS_GEO, RACK_POST_MAT, 6]} castShadow={castShadows} receiveShadow />
      <instancedMesh ref={guardsRef} args={[RACK_MERGED_GUARDS_GEO, RACK_GUARD_MAT, 6]} castShadow={castShadows} />
      <instancedMesh ref={beamsRef} args={[RACK_MERGED_BEAMS_GEO, RACK_BEAM_MAT, 6]} castShadow={castShadows} receiveShadow />
      <instancedMesh ref={decksRef} args={[RACK_MERGED_DECKS_GEO, RACK_DECK_MAT, 6]} receiveShadow />
      {stocks.length > 0 && (
        <>
          <instancedMesh ref={palletRef} args={[RACK_PALLET_GEO, boxMats.woodPallet, 72]} castShadow={castShadows} receiveShadow />
          <instancedMesh ref={labelRef} args={[RACK_LABEL_GEO, RACK_LABEL_MAT, 72]} />
          <instancedMesh ref={warnRef} args={[RACK_FEFO_TAG_GEO, FEFO_WARN_MAT, 72]} visible={layout.warns.length > 0} />
          <instancedMesh ref={expiredRef} args={[RACK_FEFO_TAG_GEO, FEFO_EXPIRED_MAT, 72]} visible={layout.expireds.length > 0} />
          {RACK_BOX_BUCKETS.map((key) => (
            <instancedMesh
              key={key}
              ref={(el) => { bucketRefs.current[key] = el; }}
              args={[RACK_BOX_GEO, boxMats[key], 72]}
              visible={layout.buckets[key].length > 0}
              castShadow={castShadows}
              receiveShadow
              onClick={(e) => {
                e.stopPropagation();
                if (e.instanceId == null) return;
                const entry = layout.buckets[key][e.instanceId];
                if (entry) onSelect(entry.item);
              }}
            />
          ))}
        </>
      )}
    </group>
  );
});
function speedScale(raw = 1) { return raw === 1.5 ? 1.6 : raw === 2 ? 2.2 : raw; }
function vehicleSpeedScale(raw = 1) { return raw === 1.5 ? 2.4 : raw === 2 ? 4 : raw; }
function AccessDoor({ state, alert, phase, speedMultiplier = 1, onSelect, onComplete }: { state: 'OPEN' | 'CLOSED' | 'UNKNOWN'; alert: boolean; phase: AccessPhase; speedMultiplier?: number; onSelect?: () => void; onComplete?: (phase: AccessPhase) => void }) {
  const curtain = useRef<THREE.Group>(null), drum = useRef<THREE.Mesh>(null);
  const amount = useRef(state === 'OPEN' ? 1 : 0), velocity = useRef(0);
  const reported = useRef<AccessPhase | null>(null);
  const speedRef = useRef(speedMultiplier);
  speedRef.current = speedMultiplier;
  useEffect(() => { reported.current = null; }, [phase]);
  useFrame((_, delta) => {
    const target = state === 'OPEN' ? 1 : 0;
    // When not running a door-access simulation (phase === 'IDLE'), open rapidly so vehicles never hit a half-lowered shutter.
    const dt = Math.min(delta, .05);
    const speed = speedScale(speedRef.current);
    const motorRate = (phase === 'IDLE' && target === 1 ? 1.8 : 0.45) * speed;
    if (amount.current < target) {
      amount.current = Math.min(target, amount.current + motorRate * dt);
    } else if (amount.current > target) {
      amount.current = Math.max(target, amount.current - motorRate * dt);
    }
    if (curtain.current) {
      curtain.current.scale.y = Math.max(0.035, 1 - amount.current * 0.965);
    }
    if (drum.current) {
      drum.current.rotation.x = amount.current * Math.PI * 6;
    }
    if (reported.current !== phase && Math.abs(amount.current - target) < .01 && ((phase === 'OPENING' && target === 1) || (phase === 'CLOSING' && target === 0))) {
      reported.current = phase; onComplete?.(phase);
    }
  });
  const checkpoint = alert ? '#dc2626' : phase === 'SCANNING' || phase === 'VERIFYING' ? '#d97706' : ['GRANTED','OPENING','ENTERING','WAITING_CLOSE','WAITING_ALERT'].includes(phase) || state === 'OPEN' ? '#16a34a' : '#64748b';
  const slatCount = 7;
  return <group position={[0, 0, 6.82]} onClick={event => { event.stopPropagation(); onSelect?.(); }} onPointerOver={() => { document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
    {/* Heavy-duty vertical side guide tracks + anchor brackets for front roller shutter */}
    {[-6.46, 6.46].map(x => <group key={`guide-${x}`}>
      <mesh position={[x, 1.82, 0.08]} castShadow receiveShadow><boxGeometry args={[0.18, 3.64, 0.28]}/><meshStandardMaterial color={alert ? '#991b1b' : '#2b3b47'} roughness={0.44} metalness={0.55}/></mesh>
      {[0.7, 1.85, 3.0].map(hy => (
        <mesh key={`hinge-${hy}`} position={[x, hy, 0.23]} castShadow><boxGeometry args={[0.24, 0.1, 0.06]}/><meshStandardMaterial color="#475569" metalness={0.68} roughness={0.35}/></mesh>
      ))}
    </group>)}
    {/* Overhead roller drum inside front portal header */}
    <mesh ref={drum} position={[0, 3.66, 0.06]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.16, 0.16, 12.76, 16]}/><meshStandardMaterial color="#475569" metalness={0.65} roughness={0.34}/></mesh>
    {/* Compact industrial status beacon on header (green = authorized/open, red = alert, neutral steel = idle) */}
    <mesh position={[-5.95, 3.88, 0.28]}><sphereGeometry args={[0.09, 12, 10]}/><meshStandardMaterial color={checkpoint} emissive={checkpoint} emissiveIntensity={alert || state === 'OPEN' || phase !== 'IDLE' ? 0.9 : 0.2}/></mesh>
    <mesh position={[0, 3.86, 0.25]}><boxGeometry args={[12.8, 0.07, 0.03]}/><meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4}/></mesh>
    {/* Reed Switch magnetic door sensor mounted at top-left of roller frame */}
    <mesh position={[-5.95, 3.5, 0.25]}><boxGeometry args={[0.38, 0.11, 0.1]}/><meshStandardMaterial color={state === 'OPEN' ? '#eab308' : '#16a34a'} emissive={state === 'OPEN' ? '#eab308' : '#16a34a'} emissiveIntensity={0.4}/></mesh>
    {/* Safety yellow threshold strip across front entrance */}
    <mesh position={[0, 0.014, 0.18]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[12.76, 0.42]}/><meshStandardMaterial color={alert ? '#dc2626' : '#d99b1e'} roughness={0.58} transparent opacity={0.78}/></mesh>
    {/* Motorised galvanized steel roller-shutter curtain */}
    <group ref={curtain} position={[0, 3.62, 0.06]}>
      <mesh position={[0, -1.81, 0]} castShadow receiveShadow>
        <boxGeometry args={[12.76, 3.58, 0.09]}/>
        <meshStandardMaterial color={alert ? '#c79a96' : '#8c99a3'} roughness={0.4} metalness={0.58}/>
      </mesh>
      {Array.from({ length: slatCount }, (_, i) => {
        const y = -0.26 - i * (3.1 / slatCount);
        return <mesh key={`slat-${i}`} position={[0, y, 0]} castShadow>
          <boxGeometry args={[12.72, 0.22, 0.13]}/>
          <meshStandardMaterial color={alert ? '#b87f7a' : i % 2 === 0 ? '#a9b6c0' : '#96a4af'} roughness={0.38} metalness={0.62}/>
        </mesh>;
      })}
      {/* Glazed polycarbonate vision strip */}
      <mesh position={[0, -1.48, 0]}>
        <boxGeometry args={[11.2, 0.28, 0.15]}/>
        <meshPhysicalMaterial color="#cbd5e1" transparent opacity={0.68} roughness={0.18} metalness={0.1} clearcoat={0.75}/>
      </mesh>
      {/* Heavy bottom sealing bar with safety hazard stripe */}
      <mesh position={[0, -3.54, 0]} castShadow>
        <boxGeometry args={[12.78, 0.16, 0.16]}/>
        <meshStandardMaterial color={alert ? '#dc2626' : '#d99b1e'} roughness={0.45} metalness={0.28}/>
      </mesh>
    </group>
    {/* RFID + Reed Switch access control pedestal stationed at left front column */}
    <group position={[-7.25, 0, 0.62]}>
      <mesh position={[0, 0.58, 0]} castShadow receiveShadow><boxGeometry args={[0.22, 1.16, 0.22]}/><meshStandardMaterial color="#334155" metalness={0.55} roughness={0.42}/></mesh>
      <mesh position={[0, 1.28, 0.06]} castShadow><boxGeometry args={[0.52, 0.68, 0.26]}/><meshStandardMaterial color="#1e293b" metalness={0.45} roughness={0.4}/></mesh>
      <mesh position={[0, 1.44, 0.2]}><boxGeometry args={[0.36, 0.18, 0.025]}/><meshStandardMaterial color={checkpoint} emissive={checkpoint} emissiveIntensity={0.65}/></mesh>
      <mesh position={[0, 1.16, 0.2]}><boxGeometry args={[0.3, 0.22, 0.025]}/><meshStandardMaterial color="#e2e8f0" emissive={checkpoint} emissiveIntensity={phase === 'SCANNING' ? 0.5 : 0.12}/></mesh>
      <Label position={[-0.85, 1.72, 0.35]} size={0.14} bg="#ffffff" border="#0f766e" color="#0f172a">TRẠM ĐỌC RFID</Label>
    </group>
    <Label position={[3.8, 4.18, 0.72]} size={0.18} bg={alert ? '#fff1f2' : '#ffffff'} border={alert ? '#dc2626' : '#0f766e'} color={alert ? '#991b1b' : '#0f172a'}>{alert ? 'CẢNH BÁO · CỬA KHO' : phase === 'OPENING' ? 'ĐANG MỞ · CỬA KHO' : phase === 'CLOSING' ? 'ĐANG ĐÓNG · CỬA KHO' : state === 'OPEN' ? 'CỬA KHO ĐANG MỞ' : 'CỬA KHO ĐANG ĐÓNG'}</Label>
  </group>;
}
function WarehouseEmployee({ phase, doorOpen, employeeName, speedMultiplier = 1, onComplete, targetsRef }: { phase: AccessPhase; doorOpen: boolean; employeeName?: string; speedMultiplier?: number; onComplete?: (phase: AccessPhase) => void; targetsRef?: React.MutableRefObject<SceneTargets> }) {
  const actor = useRef<THREE.Group>(null), body = useRef<THREE.Group>(null), torso = useRef<THREE.Group>(null);
  useEffect(() => {
    if (targetsRef) targetsRef.current.employee = actor.current;
  }, [targetsRef]);
  const leftLeg = useRef<THREE.Group>(null), rightLeg = useRef<THREE.Group>(null), leftShin = useRef<THREE.Group>(null), rightShin = useRef<THREE.Group>(null);
  const arm = useRef<THREE.Group>(null), otherArm = useRef<THREE.Group>(null), head = useRef<THREE.Group>(null);
  const elapsed = useRef(0), reported = useRef(false), entered = useRef(false);
  const speed = useRef(0), gait = useRef(0), stride = useRef(0);
  const speedRef = useRef(speedMultiplier);
  speedRef.current = speedMultiplier;
  const target = useMemo(() => new THREE.Vector3(), []), offset = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    elapsed.current = 0;
    reported.current = false;
    if (phase === 'APPROACH' || phase === 'IDLE' || phase === 'WAITING_REAL') {
      entered.current = false;
      if (actor.current && actor.current.position.z < 7.5) {
        actor.current.position.set(-7.25, 0, 10.6);
        actor.current.rotation.y = Math.PI;
      }
    }
  }, [phase]);
  useFrame(({ clock }, rawDelta) => {
    const sp = speedScale(speedRef.current);
    const delta = Math.min(rawDelta, .05) * sp; elapsed.current += delta;
    if (!actor.current) return;
    // Wait in the front yard facing the main roller-shutter entrance.
    target.set(-7.25, 0, 10.6);
    if (phase !== 'IDLE' && phase !== 'WAITING_REAL') target.set(-7.25, 0, 8.05);
    if ((['ENTERING','WAITING_CLOSE','WAITING_ALERT'].includes(phase) || entered.current) && doorOpen) {
      // Step sideways to clear the front portal column, then walk straight through the main roller shutter door.
      if (Math.abs(actor.current.position.x - -4.6) > .12 && actor.current.position.z > 6.8) target.set(-4.6, 0, 8.05);
      else target.set(-4.6, 0, 4.2);
      if (actor.current.position.z < 5.8) entered.current = true;
    } else if (entered.current) target.set(-4.6, 0, 4.2);
    // A closed roller shutter never permits walking through the front entrance.
    if (!doorOpen && actor.current.position.z > 7.2 && target.z < 7.2) target.set(-4.6, 0, 7.85);
    offset.copy(target).sub(actor.current.position);
    const distance = offset.length();
    const moving = distance > .025;
    // Human-like locomotion: ~1.35 m/s cruise, accelerate from rest, decelerate before stopping.
    const desired = moving ? Math.min(1.35, Math.sqrt(2 * 1.6 * distance)) : 0;
    speed.current = THREE.MathUtils.damp(speed.current, desired, 6, delta);
    if (moving) {
      const step = Math.min(distance, speed.current * delta);
      actor.current.position.addScaledVector(offset.normalize(), step);
      stride.current += step;
      actor.current.rotation.y = dampAngle(actor.current.rotation.y, Math.atan2(offset.x, offset.z), 9, delta);
    } else if (phase === 'SCANNING' || phase === 'VERIFYING' || phase === 'IDLE' || phase === 'WAITING_REAL') {
      actor.current.rotation.y = dampAngle(actor.current.rotation.y, Math.PI, 7, delta);
    }
    // Gait phase follows travelled distance (≈0.7 m per step), so feet never slide.
    gait.current = stride.current / .7 * Math.PI;
    const walk = THREE.MathUtils.clamp(speed.current / 1.35, 0, 1);
    const swing = Math.sin(gait.current) * .5 * walk;
    const knee = (s: number) => Math.max(0, Math.sin(gait.current + s)) * .75 * walk;
    if (leftLeg.current) leftLeg.current.rotation.x = swing;
    if (rightLeg.current) rightLeg.current.rotation.x = -swing;
    if (leftShin.current) leftShin.current.rotation.x = knee(Math.PI);
    if (rightShin.current) rightShin.current.rotation.x = knee(0);
    // Vertical bob twice per stride, slight lean forward and torso twist; idle breathing when still.
    const breathe = Math.sin(clock.elapsedTime * 1.8) * .012 * (1 - walk);
    if (body.current) { body.current.position.y = Math.abs(Math.cos(gait.current)) * .045 * walk + breathe; body.current.rotation.x = .06 * walk; }
    if (torso.current) torso.current.rotation.y = -swing * .18;
    if (head.current) head.current.rotation.y = swing * .12 + (phase === 'VERIFYING' ? Math.sin(clock.elapsedTime * 1.2) * .08 : 0);
    const scanning = phase === 'SCANNING';
    if (arm.current) arm.current.rotation.x = THREE.MathUtils.damp(arm.current.rotation.x, scanning ? -1.35 : -swing * .85, scanning ? 7 : 12, delta);
    if (otherArm.current) otherArm.current.rotation.x = THREE.MathUtils.damp(otherArm.current.rotation.x, swing * .85, 12, delta);
    // ENTERING completes as soon as the employee clears the front roller shutter (z < 6.0).
    const enteredDoor = actor.current ? actor.current.position.z < 6.0 : false;
    if (enteredDoor && !entered.current && phase !== 'CLOSING' && phase !== 'COMPLETE') entered.current = true;
    const done = phase === 'APPROACH' ? distance < .03 : phase === 'GRANTED' ? elapsed.current > .7 : phase === 'ENTERING' ? entered.current : false;
    if (done && !reported.current) { reported.current = true; onComplete?.(phase); }
  });
  const uniform = '#4fb8b0', trousers = '#2c4a57', skin = '#d2a07e';
  return <group ref={actor} position={[-7.25, 0, 10.6]} rotation={[0, Math.PI, 0]}>
    <group ref={body}>
      {[-1,1].map(side => <group key={side} ref={side < 0 ? leftLeg : rightLeg} position={[side*.13,.92,0]}>
        <mesh position={[0,-.22,0]} castShadow><boxGeometry args={[.16,.44,.18]}/><meshStandardMaterial color={trousers} roughness={.85}/></mesh>
        <group ref={side < 0 ? leftShin : rightShin} position={[0,-.44,0]}>
          <mesh position={[0,-.21,0]} castShadow><boxGeometry args={[.14,.42,.16]}/><meshStandardMaterial color={trousers} roughness={.85}/></mesh>
          <mesh position={[0,-.44,.05]} castShadow><boxGeometry args={[.16,.1,.28]}/><meshStandardMaterial color="#1d2a30" roughness={.6}/></mesh>
        </group>
      </group>)}
      <group ref={torso} position={[0,1.22,0]}>
        <mesh castShadow><boxGeometry args={[.5,.66,.28]}/><meshStandardMaterial color={uniform} roughness={.75}/></mesh>
        {/* High-visibility safety vest stripes */}
        {[.12,-.12].map(y => <mesh key={y} position={[0,y,.146]}><boxGeometry args={[.48,.045,.01]}/><meshStandardMaterial color="#f4f1d0" emissive="#f4f1d0" emissiveIntensity={.25}/></mesh>)}
        <mesh position={[.14,.18,.148]}><boxGeometry args={[.1,.07,.01]}/><meshStandardMaterial color="#ffffff"/></mesh>
        <group ref={arm} position={[-.32,.27,0]}>
          <mesh position={[0,-.29,0]} castShadow><boxGeometry args={[.13,.58,.14]}/><meshStandardMaterial color={uniform} roughness={.75}/></mesh>
          <mesh position={[0,-.61,0]} castShadow><sphereGeometry args={[.068,10,8]}/><meshStandardMaterial color={skin} roughness={.6}/></mesh>
          {/* RFID card in hand */}
          <mesh position={[0,-.65,.08]} rotation={[-.3,0,0]}><boxGeometry args={[.14,.09,.01]}/><meshStandardMaterial color="#fff9e8" emissive="#65cfc7" emissiveIntensity={phase === 'SCANNING' ? .6 : 0}/></mesh>
        </group>
        <group ref={otherArm} position={[.32,.27,0]}>
          <mesh position={[0,-.29,0]} castShadow><boxGeometry args={[.13,.58,.14]}/><meshStandardMaterial color={uniform} roughness={.75}/></mesh>
          <mesh position={[0,-.61,0]} castShadow><sphereGeometry args={[.068,10,8]}/><meshStandardMaterial color={skin} roughness={.6}/></mesh>
        </group>
        <group ref={head} position={[0,.5,0]}>
          <mesh position={[0,-.08,0]}><cylinderGeometry args={[.07,.08,.1,10]}/><meshStandardMaterial color={skin}/></mesh>
          <mesh position={[0,.1,0]} castShadow><sphereGeometry args={[.17,14,12]}/><meshStandardMaterial color={skin} roughness={.55}/></mesh>
          {/* Safety helmet */}
          <mesh position={[0,.17,0]} castShadow><sphereGeometry args={[.19,14,10,0,Math.PI*2,0,Math.PI/2]}/><meshStandardMaterial color="#f2b632" roughness={.35}/></mesh>
          <mesh position={[0,.17,.05]}><cylinderGeometry args={[.21,.21,.02,14]}/><meshStandardMaterial color="#e3a520" roughness={.4}/></mesh>
        </group>
      </group>
    </group>
    <Label position={[0,2.55,0]} size={.155} bg="#ffffff" border="#059669" color="#0f172a">{employeeName ? `${employeeName.toUpperCase()} · THẺ RFID` : 'NHÂN VIÊN · THẺ RFID'}</Label>
  </group>;
}
function IndoorWarehouseWorker({ paused }: { paused: boolean }) {
  const actor = useRef<THREE.Group>(null), leftLeg = useRef<THREE.Group>(null), rightLeg = useRef<THREE.Group>(null), arm = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (paused || !actor.current) return;
    const t = clock.elapsedTime * 0.55;
    const cycle = Math.sin(t);
    const walking = Math.abs(Math.cos(t)) > 0.25;
    actor.current.position.set(0.2, 0, -1.25 + cycle * 2.2);
    actor.current.rotation.y = Math.cos(t) >= 0 ? 0 : Math.PI;
    const swing = walking ? Math.sin(clock.elapsedTime * 4.6) * 0.36 : 0;
    if (leftLeg.current) leftLeg.current.rotation.x = swing;
    if (rightLeg.current) rightLeg.current.rotation.x = -swing;
    if (arm.current) arm.current.rotation.x = -0.55 + Math.sin(clock.elapsedTime * 2.4) * 0.08;
  });
  const uniform = '#2563eb', trousers = '#1e293b', skin = '#d2a07e';
  return <group ref={actor} position={[0.2, 0, -1.25]}>
    {[-1, 1].map(side => <group key={side} ref={side < 0 ? leftLeg : rightLeg} position={[side * 0.13, 0.92, 0]}>
      <mesh position={[0, -0.42, 0]} castShadow><boxGeometry args={[0.15, 0.84, 0.17]}/><meshStandardMaterial color={trousers} roughness={0.85}/></mesh>
    </group>)}
    <group position={[0, 1.22, 0]}>
      <mesh castShadow><boxGeometry args={[0.48, 0.64, 0.27]}/><meshStandardMaterial color={uniform} roughness={0.75}/></mesh>
      {[0.11, -0.11].map(y => <mesh key={y} position={[0, y, 0.14]}><boxGeometry args={[0.46, 0.045, 0.01]}/><meshStandardMaterial color="#fde047" emissive="#fde047" emissiveIntensity={0.22}/></mesh>)}
      <group ref={arm} position={[0.31, 0.24, 0]}>
        <mesh position={[0, -0.26, 0]} castShadow><boxGeometry args={[0.12, 0.52, 0.13]}/><meshStandardMaterial color={uniform}/></mesh>
        <mesh position={[0, -0.54, 0.1]} rotation={[-0.4, 0, 0]}><boxGeometry args={[0.18, 0.22, 0.02]}/><meshStandardMaterial color="#f8fafc" emissive="#38bdf8" emissiveIntensity={0.2}/></mesh>
      </group>
      <group position={[-0.31, 0.24, 0]}>
        <mesh position={[0, -0.26, 0]} castShadow><boxGeometry args={[0.12, 0.52, 0.13]}/><meshStandardMaterial color={uniform}/></mesh>
      </group>
      <group position={[0, 0.48, 0]}>
        <mesh position={[0, 0.1, 0]} castShadow><sphereGeometry args={[0.16, 12, 10]}/><meshStandardMaterial color={skin}/></mesh>
        <mesh position={[0, 0.17, 0]} castShadow><sphereGeometry args={[0.18, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2]}/><meshStandardMaterial color="#38bdf8" roughness={0.35}/></mesh>
      </group>
    </group>
    <Label position={[0, 2.28, 0]} size={0.135} bg="#ffffff" border="#2563eb" color="#0f172a">NV KHO · KIỂM KỆ</Label>
  </group>;
}
const TRUCK_STATES = new Set<DemoState>(['TRUCK_APPROACHING', 'TRUCK_DOCKING', 'DOCKED', 'TRUCK_UNLOADING', 'IN_TRANSIT', 'DESTINATION_ARRIVAL']);
const DEST_FORK_STATES = new Set<DemoState>(['DESTINATION_PALLET_PICKUP', 'IOT_CAMERA_IN_SIMULATED', 'WAITING_RECEIVE_CONFIRM', 'RECEIVED', 'MOVE_TO_STORAGE', 'STORED']);
const CAMERA_GATE_STATES = new Set<DemoState>(['IOT_CAMERA_SIMULATED', 'WAITING_CONFIRMATION', 'GOODS_RECEIVED', 'IOT_CAMERA_OUT_SIMULATED', 'WAITING_DISPATCH_CONFIRM', 'IOT_CAMERA_IN_SIMULATED', 'WAITING_RECEIVE_CONFIRM']);
const ACTIVE_ACCESS_PHASES = new Set<AccessPhase>(['WAITING_REAL', 'APPROACH', 'SCANNING', 'VERIFYING', 'GRANTED', 'OPENING', 'ENTERING', 'WAITING_CLOSE', 'WAITING_ALERT', 'CLOSING']);

function SceneCameraDirector({
  phase,
  demoState,
  transferMode,
  campusCount,
  targetsRef,
  selectedZone,
  selectedItem,
  selectedWarehouseIndex = -1,
}: {
  focus: boolean;
  phase: AccessPhase;
  demoState: DemoState;
  transferMode: boolean;
  campusCount: number;
  targetsRef: React.MutableRefObject<SceneTargets>;
  selectedZone?: string;
  selectedItem?: Inventory | null;
  selectedWarehouseIndex?: number;
}) {
  const camera = useThree(state => state.camera);
  const gl = useThree(state => state.gl);
  const controls = useThree(state => state.controls) as { target: THREE.Vector3; update: () => void } | null;
  const returningToOverview = useRef(false);
  const focusGlideUntil = useRef(0);
  const wasTracking = useRef(false);
  const userInteractingUntil = useRef(0);
  const desiredTarget = useMemo(() => new THREE.Vector3(), []);
  const desiredPos = useMemo(() => new THREE.Vector3(), []);

  // Only follow automatically when a demo animation is actively moving or user clicked a zone/item. Never lock camera!
  const accessActive = ACTIVE_ACCESS_PHASES.has(phase);
  const demoActive = demoState !== 'IDLE' && demoState !== 'COMPLETE';
  const tracking = accessActive || demoActive;

  useEffect(() => {
    const dom = gl.domElement;
    const onUserInteract = () => {
      returningToOverview.current = false;
      focusGlideUntil.current = 0;
      userInteractingUntil.current = performance.now() + 2400;
    };
    dom.addEventListener('pointerdown', onUserInteract, { passive: true });
    dom.addEventListener('wheel', onUserInteract, { passive: true });
    return () => {
      dom.removeEventListener('pointerdown', onUserInteract);
      dom.removeEventListener('wheel', onUserInteract);
    };
  }, [gl]);

  useEffect(() => {
    if (wasTracking.current && !tracking) {
      returningToOverview.current = true;
    }
    if (tracking) {
      returningToOverview.current = false;
      focusGlideUntil.current = 0;
    }
    wasTracking.current = tracking;
  }, [tracking]);

  useEffect(() => {
    if (tracking) return;
    if (selectedItem || selectedZone === 'receiving' || selectedZone === 'shipping' || selectedZone === 'warehouse') {
      userInteractingUntil.current = 0;
      focusGlideUntil.current = performance.now() + 1400;
    } else if (selectedZone === 'overview') {
      returningToOverview.current = true;
      focusGlideUntil.current = 0;
    }
  }, [selectedZone, selectedItem?.id, selectedWarehouseIndex, tracking]);

  useFrame((_, delta) => {
    const focusGliding = !tracking && performance.now() < focusGlideUntil.current;
    if (!tracking && !returningToOverview.current && !focusGliding) return;
    if (performance.now() < userInteractingUntil.current) return;

    if (accessActive) {
      const emp = targetsRef.current.employee?.position;
      const ex = emp ? emp.x : -6.5;
      const ez = emp ? emp.z : 8.2;
      const checkpoint = ['SCANNING', 'VERIFYING', 'GRANTED', 'OPENING'].includes(phase);
      desiredTarget.set((ex + -2.5) * 0.5, 1.85, (ez + 6.8) * 0.5);
      desiredPos.set(ex - (checkpoint ? 5.8 : 7.5), checkpoint ? 6.2 : 7.8, ez + (checkpoint ? 9.2 : 11.5));
    } else if (demoActive) {
      if (TRUCK_STATES.has(demoState) && targetsRef.current.truck) {
        const tp = targetsRef.current.truck.position;
        desiredTarget.set(tp.x - 1.2, 1.4, tp.z - 0.4);
        desiredPos.set(tp.x + 14.5, 12.2, tp.z + 15.5);
      } else if (transferMode && DEST_FORK_STATES.has(demoState) && targetsRef.current.destinationFork) {
        const dfp = targetsRef.current.destinationFork.position;
        const closeGate = CAMERA_GATE_STATES.has(demoState);
        desiredTarget.set(dfp.x, 1.35, dfp.z);
        desiredPos.set(dfp.x + (closeGate ? 10.2 : 12.2), closeGate ? 9.2 : 11.0, dfp.z + (closeGate ? 11.2 : 13.2));
      } else if (targetsRef.current.fork) {
        const fp = targetsRef.current.fork.position;
        const closeGate = CAMERA_GATE_STATES.has(demoState);
        desiredTarget.set(fp.x, 1.35, fp.z);
        desiredPos.set(fp.x + (closeGate ? 10.2 : 12.2), closeGate ? 9.2 : 11.0, fp.z + (closeGate ? 11.2 : 13.2));
      } else {
        desiredTarget.set(0, 0, campusCount > 1 ? -12 * (campusCount - 1) : 2);
        desiredPos.set(campusCount > 1 ? 34 : 26, campusCount > 1 ? 36 : 24, campusCount > 1 ? 22 : 32);
      }
    } else if (focusGliding) {
      const wz = selectedWarehouseIndex > 0 ? -selectedWarehouseIndex * 28 : 0;
      if (selectedItem) {
        desiredTarget.set(2.0, 1.8, -1.2);
        desiredPos.set(11.5, 9.6, 12.5);
      } else if (selectedZone === 'warehouse') {
        desiredTarget.set(0, 1.4, wz);
        desiredPos.set(18.5, 18.5, wz + 23);
      } else if (selectedZone === 'receiving') {
        desiredTarget.set(-6, 1.2, 9.2);
        desiredPos.set(-12.5, 8.6, 18.2);
      } else if (selectedZone === 'shipping') {
        desiredTarget.set(6, 1.2, 9.2);
        desiredPos.set(13.5, 8.6, 18.2);
      }
    } else {
      desiredTarget.set(0, 0, campusCount > 1 ? -12 * (campusCount - 1) : 2);
      desiredPos.set(campusCount > 1 ? 34 : 26, campusCount > 1 ? 36 : 24, campusCount > 1 ? 22 : 32);
    }

    const alpha = 1 - Math.exp(-3.6 * Math.min(delta, 0.08));
    camera.position.lerp(desiredPos, alpha);
    controls?.target.lerp(desiredTarget, alpha);
    controls?.update();

    if (
      returningToOverview.current &&
      camera.position.distanceTo(desiredPos) < 0.25 &&
      (!controls || controls.target.distanceTo(desiredTarget) < 0.25)
    ) {
      returningToOverview.current = false;
    }
  });
  return null;
}
const WH_WALLS_GEO = buildMergedPart([
  makeTranslatedBox(17, 4.8, 0.35, 0, 2.2, -6.8),
  makeTranslatedBox(0.35, 4.8, 13.6, 8.3, 2.2, 0),
  makeTranslatedBox(0.35, 4.8, 13.6, -8.3, 2.2, 0),
  makeTranslatedBox(1.85, 4.8, 0.35, -7.55, 2.2, 6.8),
  makeTranslatedBox(1.85, 4.8, 0.35, 7.55, 2.2, 6.8),
  makeTranslatedBox(13.25, 0.7, 0.35, 0, 4.25, 6.8),
]);

const WH_PLINTH_GEO = buildMergedPart([
  makeTranslatedBox(17.08, 0.72, 0.39, 0, 0.35, -6.8),
  makeTranslatedBox(0.39, 0.72, 13.68, 8.3, 0.35, 0),
  makeTranslatedBox(0.39, 0.72, 13.68, -8.3, 0.35, 0),
  makeTranslatedBox(1.89, 0.72, 0.39, -7.55, 0.35, 6.8),
  makeTranslatedBox(1.89, 0.72, 0.39, 7.55, 0.35, 6.8),
]);

const WH_PLINTH_ACCENT_GEO = buildMergedPart([
  makeTranslatedBox(17.12, 0.08, 0.42, 0, 0.72, -6.8),
  makeTranslatedBox(0.42, 0.08, 13.72, 8.3, 0.72, 0),
  makeTranslatedBox(0.42, 0.08, 13.72, -8.3, 0.72, 0),
  makeTranslatedBox(1.92, 0.08, 0.42, -7.55, 0.72, 6.8),
  makeTranslatedBox(1.92, 0.08, 0.42, 7.55, 0.72, 6.8),
]);

const WH_FASCIA_GEO = buildMergedPart([
  makeTranslatedBox(17.12, 0.28, 0.43, 0, 4.52, -6.8),
  makeTranslatedBox(0.43, 0.28, 13.74, 8.3, 4.52, 0),
  makeTranslatedBox(0.43, 0.28, 13.74, -8.3, 4.52, 0),
  makeTranslatedBox(17.12, 0.28, 0.43, 0, 4.52, 6.8),
]);

const WH_FLOOR_PERIMETER_GEO = buildMergedPart([
  makeTranslatedBox(18.2, 0.032, 0.22, 0, -0.04, -7.45),
  makeTranslatedBox(18.2, 0.032, 0.22, 0, -0.04, 7.45),
  makeTranslatedBox(0.22, 0.032, 15.1, -9.0, -0.04, 0),
  makeTranslatedBox(0.22, 0.032, 15.1, 9.0, -0.04, 0),
]);

const WH_PORTAL_STEEL_GEO = buildMergedPart([
  makeTranslatedBox(13.1, 0.38, 0.44, 0, 3.72, 6.82),
  makeTranslatedBox(0.16, 3.6, 0.4, -6.55, 1.8, 6.82),
  makeTranslatedBox(0.16, 3.6, 0.4, 6.55, 1.8, 6.82),
  ...[-3.6, 0, 3.6].flatMap(tz => [
    makeTranslatedBox(16.5, 0.12, 0.14, 0, 4.56, tz),
    ...[-5.5, 0, 5.5].flatMap(tx => [
      makeTranslatedBox(0.14, 0.18, 0.14, tx, 4.68, tz),
      makeTranslatedBox(0.84, 0.08, 0.3, tx, 4.47, tz),
    ]),
  ]),
]);

const WH_HIGHBAY_LED_GEO = buildMergedPart(
  [-3.6, 0, 3.6].flatMap(tz =>
    [-5.5, 0, 5.5].map(tx => makeTranslatedBox(0.76, 0.02, 0.22, tx, 4.425, tz)),
  ),
);

const WH_PORTAL_BOLLARD_GEO = buildMergedPart([
  ...[-6.55, 6.55].map(x => {
    const c = new THREE.CylinderGeometry(0.1, 0.12, 0.84, 10);
    c.translate(x, 0.42, 7.05);
    return c;
  }),
  ...[-6.2, 6.2].map(sx => makeTranslatedBox(0.14, 0.014, 5.8, sx, -0.044, 10.4)),
]);

const WH_AISLE_LINES_GEO = buildMergedPart(
  [-5.75, -3.65].map(ax => makeTranslatedBox(0.09, 0.008, 11.4, ax, -0.034, 0.4)),
);

const WH_PLINTH_MAT = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.82, metalness: 0.1 });
const WH_APRON_MAT = new THREE.MeshStandardMaterial({ color: '#8f9aa6', roughness: 0.84, metalness: 0.04 });
const WH_PORTAL_STEEL_MAT = new THREE.MeshStandardMaterial({ color: '#2b3b47', metalness: 0.52, roughness: 0.42 });
const WH_LED_MAT = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
const WH_YELLOW_SAFETY_MAT = new THREE.MeshStandardMaterial({ color: '#d99b1e', roughness: 0.5, metalness: 0.16 });

const Warehouse = memo(function Warehouse({ site, index, onSelectItem, selectedItemId, onSelectZone, selectedZone, selectedWarehouse, onSelectWarehouse, activeSite, demoState, paused, accessDoorState, accessAlert, onSelectDoor, accessEmployeePhase, accessEmployeeName, onAccessMotionComplete, speedMultiplier, targetsRef, transferMode, fefoRiskBySku }: { site: Site; index: number; onSelectItem: (item: Inventory)=>void; selectedItemId?: string; onSelectZone: (zone:string)=>void; selectedZone:string; selectedWarehouse?: boolean; onSelectWarehouse?: (id: string)=>void; activeSite:boolean; demoState:DemoState; paused:boolean; accessDoorState?: 'OPEN' | 'CLOSED' | 'UNKNOWN'; accessAlert?: boolean; onSelectDoor?: () => void; accessEmployeePhase?: AccessPhase; accessEmployeeName?: string; onAccessMotionComplete?: (phase: AccessPhase) => void; speedMultiplier?: number; targetsRef?: React.MutableRefObject<SceneTargets>; transferMode?: boolean; fefoRiskBySku?: Record<string, FefoRiskStatus> }) {
  const z = -index*28;
  const stocks = site.items;
  const [hovered, setHovered] = useState(false);
  const brandColor = getWarehouseIdentityColor(site, index);
  const isHighlighted = !!selectedWarehouse || hovered;
  const corrugatedTex = useMemo(() => getCorrugatedMetalTexture(8, 2), []);
  const epoxyFloorTex = useMemo(() => getEpoxyConcreteTexture(4, 4), []);
  const epoxyRoughTex = useMemo(() => getEpoxyRoughnessTexture(4, 4), []);
  const effectiveDoorState: 'OPEN' | 'CLOSED' | 'UNKNOWN' =
    index > 0 || transferMode || (demoState !== 'IDLE' && demoState !== 'COMPLETE') || ['OPENING', 'ENTERING', 'WAITING_CLOSE', 'WAITING_ALERT'].includes(accessEmployeePhase ?? 'IDLE')
      ? 'OPEN'
      : ['WAITING_REAL', 'APPROACH', 'SCANNING', 'VERIFYING', 'GRANTED', 'CLOSING', 'COMPLETE'].includes(accessEmployeePhase ?? 'IDLE')
        ? 'CLOSED'
        : accessEmployeePhase === 'ALERT'
          ? 'OPEN'
          : 'CLOSED';

  const handleSelectHub = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelectWarehouse?.(site.id);
  };

  return <group position={[0,0,z]}>
    <WarehouseDetails paused={paused} accentColor={brandColor}/>
    <AccessDoor state={effectiveDoorState} alert={!!accessAlert && demoState === 'IDLE'} phase={accessEmployeePhase ?? 'IDLE'} speedMultiplier={speedMultiplier} onSelect={onSelectDoor} onComplete={onAccessMotionComplete}/>
    {index===0 && <WarehouseEmployee phase={accessEmployeePhase ?? 'IDLE'} doorOpen={effectiveDoorState === 'OPEN'} employeeName={accessEmployeeName} speedMultiplier={speedMultiplier} onComplete={onAccessMotionComplete} targetsRef={targetsRef}/>}
    <IndoorWarehouseWorker paused={paused}/>
    {/* Uniform precast foundation slab apron + neutral light-gray industrial epoxy-coated floor (identical across all 3 warehouses) */}
    <mesh position={[0,-0.24,0]} receiveShadow material={WH_APRON_MAT}><boxGeometry args={[17.4,0.34,14.4]}/></mesh>
    <mesh position={[0,-0.22,0]} receiveShadow><boxGeometry args={[16.8,0.35,13.8]}/><meshStandardMaterial color="#cfd7de" map={epoxyFloorTex ?? undefined} roughnessMap={epoxyRoughTex ?? undefined} roughness={0.42} metalness={0.08} envMapIntensity={0.85}/></mesh>
    {/* Thin solid geometry floor perimeter ring in branch identity color */}
    <mesh
      geometry={WH_FLOOR_PERIMETER_GEO}
      scale={[1, isHighlighted ? 1.45 : 1, 1]}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={(e) => { e.stopPropagation(); setHovered(false); }}
      onClick={handleSelectHub}
    >
      <meshStandardMaterial color={brandColor} roughness={0.42} metalness={0.22} emissive={brandColor} emissiveIntensity={selectedWarehouse ? 0.2 : hovered ? 0.14 : 0.04} />
    </mesh>
    {/* Forklift aisle zone */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-4.7, -0.038, 0.4]}>
      <planeGeometry args={[2.1, 11.4]} />
      <meshStandardMaterial color="#64748b" transparent opacity={0.14} roughness={0.5} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
    <mesh geometry={WH_AISLE_LINES_GEO} material={WH_YELLOW_SAFETY_MAT} />
    <mesh geometry={WH_PORTAL_BOLLARD_GEO} material={WH_YELLOW_SAFETY_MAT} castShadow receiveShadow />
    {/* Merged exterior walls, concrete plinth, lower plinth accent stripe, top fascia trim, and roof trusses */}
    <mesh
      geometry={WH_WALLS_GEO}
      castShadow
      receiveShadow
      onPointerOver={(e) => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={(e) => { e.stopPropagation(); setHovered(false); }}
      onClick={handleSelectHub}
    >
      <meshStandardMaterial color="#e4eaef" map={corrugatedTex ?? undefined} roughness={0.58} metalness={0.18} />
    </mesh>
    <mesh geometry={WH_PLINTH_GEO} material={WH_PLINTH_MAT} receiveShadow />
    <mesh geometry={WH_PLINTH_ACCENT_GEO}>
      <meshStandardMaterial color={brandColor} roughness={0.44} metalness={0.25} emissive={brandColor} emissiveIntensity={selectedWarehouse ? 0.16 : hovered ? 0.1 : 0} />
    </mesh>
    <mesh geometry={WH_FASCIA_GEO}>
      <meshStandardMaterial color={brandColor} roughness={0.42} metalness={0.3} emissive={brandColor} emissiveIntensity={selectedWarehouse ? 0.18 : hovered ? 0.12 : 0.02} />
    </mesh>
    <mesh geometry={WH_PORTAL_STEEL_GEO} material={WH_PORTAL_STEEL_MAT} castShadow />
    <mesh geometry={WH_HIGHBAY_LED_GEO} material={WH_LED_MAT} />
    <Billboard
      position={[0, 5.95, 6.98]}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={(e) => { e.stopPropagation(); setHovered(false); }}
      onClick={handleSelectHub}
    >
      <mesh position={[0, 0, -0.02]}>
        <boxGeometry args={[isHighlighted ? 6.8 : 6.64, isHighlighted ? 1.16 : 1.08, 0.1]} />
        <meshBasicMaterial color={brandColor} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[6.4, 0.9, 0.12]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
      <mesh position={[-3.02, 0, 0.07]}>
        <boxGeometry args={[0.16, 0.68, 0.02]} />
        <meshBasicMaterial color={brandColor} toneMapped={false} />
      </mesh>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0, 0.15, 0.085]} fontSize={0.3} color="#0f172a" anchorX="center" anchorY="middle" maxWidth={5.8}>{site.name}</Text>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0, -0.18, 0.085]} fontSize={0.155} color={brandColor} anchorX="center" anchorY="middle" maxWidth={5.8}>{`${site.storeName} · ${site.code}`}</Text>
    </Billboard>
    {/* Instanced rack bank (6 racks + up to 72 pallets/cartons per warehouse) */}
    <WarehouseRacksInstanced
      stocks={stocks}
      onSelect={onSelectItem}
      selectedItemId={selectedItemId}
      fefoRiskBySku={index === 0 ? fefoRiskBySku : undefined}
      castShadows={index === 0}
    />
    {!activeSite && demoState === 'IDLE' && <ParkedForklift position={[10, 0, 5.1]} />}
    <CameraGate x={-6} z={9.2} zone="receiving" selected={selectedZone === 'receiving'} active={activeSite && ['WAITING_CONFIRMATION', 'IOT_CAMERA_SIMULATED', 'IOT_CAMERA_IN_SIMULATED'].includes(demoState)} onSelect={onSelectZone} />
    <CameraGate x={6} z={9.2} zone="shipping" selected={selectedZone === 'shipping'} active={activeSite && ['IOT_CAMERA_OUT_SIMULATED', 'WAITING_DISPATCH_CONFIRM'].includes(demoState)} onSelect={onSelectZone} />
    {stocks.length === 0 && <Label position={[0, 0.4, 0]} size={0.28}>Chưa có tồn kho</Label>}
  </group>;
});
function ParkedForklift({position}:{position:[number,number,number]}){
  const lift=useRef<THREE.Group>(null);const driver=useRef<THREE.Group>(null);const wheel=useRef<THREE.Mesh>(null);
  return <group position={position}><ForkliftVehicle liftRef={lift} driverRef={driver} steeringRef={wheel}/></group>;
}
const CAM_STEEL_GEO = buildMergedPart([
  makeTranslatedBox(0.18, 3.4, 0.18, -1.75, 1.7, -1.55),
  makeTranslatedBox(1.9, 0.14, 0.14, -0.875, 3.4, -1.55),
  makeTranslatedBox(0.14, 0.14, 0.25, 0, 3.45, -1.63),
  makeTranslatedBox(0.1, 0.1, 1.48, 0, 3.45, -0.87),
]);

const CAM_HOUSING_GEO = buildMergedPart([
  makeTranslatedBox(0.55, 0.7, 0.28, -1.75, 1.35, -1.35),
  makeTranslatedBox(0.65, 0.4, 0.72, 0, 3.27, -0.23),
  makeTranslatedBox(0.48, 0.5, 0.22, 0, 2.97, -1.63),
]);

const CAM_YELLOW_GUARD_GEO = buildMergedPart(
  [-1, 1].map(side => {
    const c = new THREE.CylinderGeometry(0.09, 0.12, 0.8, 10);
    c.translate(side * 1.9, 0.4, 0.8);
    return c;
  }),
);

const CAM_DARK_TRIM_GEO = buildMergedPart([
  ...[-1, 1].map(side => {
    const c = new THREE.CylinderGeometry(0.094, 0.1, 0.15, 10);
    c.translate(side * 1.9, 0.52, 0.8);
    return c;
  }),
  new THREE.CylinderGeometry(0.17, 0.17, 0.16, 16).rotateX(Math.PI / 2).translate(0, 3.23, 0.16),
]);

const CAM_ZONE_BORDER_GEO = buildMergedPart([
  makeTranslatedBox(0.045, 0.004, 2.35, -1.28, 0.018, 0),
  makeTranslatedBox(0.045, 0.004, 2.35, 1.28, 0.018, 0),
  makeTranslatedBox(2.6, 0.004, 0.045, 0, 0.018, -1.18),
  makeTranslatedBox(2.6, 0.004, 0.045, 0, 0.018, 1.18),
]);

const CAM_STEEL_MAT = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6, roughness: 0.38 });
const CAM_HOUSING_MAT = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.25, roughness: 0.42 });
const CAM_DARK_MAT = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.52, roughness: 0.38 });

const CameraGate = memo(function CameraGate({x,z,zone,selected,active,onSelect}:{x:number;z:number;zone:'receiving'|'shipping';selected:boolean;active:boolean;onSelect:(zone:string)=>void}){
  const led=useRef<THREE.Mesh>(null); const ring=useRef<THREE.Mesh>(null);
  const receiving=zone==='receiving';
  const accent=receiving?'#0d9488':'#ea580c';
  const borderHex=receiving?(active?'#0d9488':'#14b8a6'):(active?'#c2410c':'#ea580c');
  const subtitleColor=receiving?'#0f766e':'#c2410c';
  const title=receiving?'NHẬP · ESP32-CAM':'XUẤT · ESP32-CAM';
  useFrame(({clock})=>{
    if (!active && !selected) return;
    const pulse=(Math.sin(clock.elapsedTime*4)+1)/2;
    if(led.current){const material=led.current.material as THREE.MeshBasicMaterial;material.color.set(active?(receiving?'#16a34a':'#ea580c'):accent);material.opacity=active?.75+pulse*.25:.9;}
    if(ring.current){ring.current.scale.setScalar(active?1+pulse*.08:1);const material=ring.current.material as THREE.MeshBasicMaterial;material.color.set(accent);material.opacity=active?.28+pulse*.18:.4;}
  });
  return <group position={[x,0,z]} onClick={()=>onSelect(zone)}>
    <mesh geometry={CAM_STEEL_GEO} material={CAM_STEEL_MAT} castShadow />
    <mesh geometry={CAM_HOUSING_GEO} material={CAM_HOUSING_MAT} castShadow />
    <mesh geometry={CAM_YELLOW_GUARD_GEO} material={WH_YELLOW_SAFETY_MAT} castShadow />
    <mesh geometry={CAM_DARK_TRIM_GEO} material={CAM_DARK_MAT} />
    <mesh position={[-1.75,0.12,-1.55]} receiveShadow><boxGeometry args={[.65,.24,.65]}/><meshStandardMaterial color="#64748b" roughness={0.78}/></mesh>
    <mesh position={[-1.75,1.4,-1.2]}><planeGeometry args={[.38,.32]}/><meshStandardMaterial color={active?accent:'#1e293b'} emissive={active?accent:'#000000'} emissiveIntensity={active?0.45:0}/></mesh>
    <mesh position={[0,3.23,.25]}><circleGeometry args={[.11,12]}/><meshStandardMaterial color="#0f172a" roughness={0.18} metalness={0.65} emissive={active?'#0f766e':'#000000'} emissiveIntensity={0.45}/></mesh>
    <mesh ref={led} position={[.15,2.98,-1.51]}><sphereGeometry args={[.055,8,8]}/><meshBasicMaterial color="#64748b"/></mesh>
    <Billboard position={[0,3.58,.68]}>
      <mesh position={[0,0,-0.02]}><boxGeometry args={[3.22,.88,.05]}/><meshBasicMaterial color={borderHex} toneMapped={false}/></mesh>
      <mesh><boxGeometry args={[3.06,.74,.06]}/><meshBasicMaterial color="#ffffff" toneMapped={false}/></mesh>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0,.13,.055]} fontSize={.21} color="#0f172a" anchorX="center" anchorY="middle" maxWidth={2.9}>{title}</Text>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0,-.15,.055]} fontSize={.13} color={subtitleColor} anchorX="center" anchorY="middle" maxWidth={2.9}>{receiving?(active?'ĐANG ĐỐI CHIẾU MÃ KIỆN':'ĐƯA TEM QR VÀO CAMERA'):'QUÉT MÃ XUẤT KHO'}</Text>
    </Billboard>
    <mesh geometry={CAM_ZONE_BORDER_GEO}>
      <meshStandardMaterial color={accent} transparent opacity={selected||active?.7:.35} roughness={0.5} />
    </mesh>
    <mesh ref={ring} rotation={[-Math.PI/2,0,0]} position={[0,.02,0]}><planeGeometry args={[2.3,2.1]}/><meshBasicMaterial color={accent} transparent opacity={.12} depthWrite={false}/></mesh>
    <Text font="/fonts/ibm-plex-sans.ttf" position={[0,.035,.4]} rotation={[-Math.PI/2,0,0]} fontSize={.26} color={receiving ? '#0f766e' : '#c2410c'} outlineWidth={0.025} outlineColor="#ffffff">{receiving?'01 · NHẬP':'02 · XUẤT'}</Text>
  </group>;
});
function ActiveVehicles({ state, paused, runId, callback, product, inventory, destinationZ, transferMode, speedMultiplier = 1, targetsRef }: { state:DemoState; paused:boolean; runId:number; callback:(s:DemoState)=>void; product:Props['demoProduct']; inventory?:Inventory; destinationZ:number; transferMode:boolean; speedMultiplier?: number; targetsRef?: React.MutableRefObject<SceneTargets> }) {
  const truck=useRef<THREE.Group>(null); const fork=useRef<THREE.Group>(null); const lift=useRef<THREE.Group>(null); const driver=useRef<THREE.Group>(null); const steering=useRef<THREE.Mesh>(null);
  const destinationFork=useRef<THREE.Group>(null); const destinationLift=useRef<THREE.Group>(null); const destinationDriver=useRef<THREE.Group>(null); const destinationSteering=useRef<THREE.Mesh>(null); const destinationCargo=useRef<THREE.Group>(null);
  const elapsed=useRef(0); const done=useRef(''); const current=useRef(state); const cargo=useRef<THREE.Group>(null); const forkCargo=useRef<THREE.Group>(null); const pickPallet=useRef<THREE.Group>(null); const gate=useRef<THREE.Group>(null);
  const speedRef=useRef(speedMultiplier); speedRef.current=speedMultiplier;
  useEffect(() => {
    if (!targetsRef) return;
    targetsRef.current.truck = truck.current;
    targetsRef.current.fork = fork.current;
    targetsRef.current.destinationFork = destinationFork.current;
  });
  useEffect(()=>{if(current.current!==state){current.current=state;elapsed.current=0;done.current='';}},[state,runId]);
  useEffect(()=>{
    if(state==='TRUCK_APPROACHING'&&truck.current){
      truck.current.position.set(ROAD_LANES[0],0,28);truck.current.rotation.y=Math.PI/2;
      if(cargo.current){cargo.current.visible=true;cargo.current.position.set(-.55,.68,0);}
      if(gate.current)gate.current.rotation.z=0;
      if(forkCargo.current)forkCargo.current.visible=false;
      if(pickPallet.current){pickPallet.current.visible=false;pickPallet.current.position.y=0;}
      if(fork.current){fork.current.position.set(10,0,5.1);fork.current.rotation.y=0;}
      if(lift.current)lift.current.position.y=.08;
    }
    if(state==='TRANSFER_PREPARING'&&truck.current){
      truck.current.position.set(ROAD_LANES[0],0,10.7);truck.current.rotation.y=0;
      if(cargo.current){cargo.current.visible=false;cargo.current.position.set(-.55,.68,0);}
      if(gate.current)gate.current.rotation.z=0;
      if(forkCargo.current)forkCargo.current.visible=false;
      if(pickPallet.current){pickPallet.current.visible=true;pickPallet.current.position.y=0;}
      if(fork.current){fork.current.position.set(0,0,11.8);fork.current.rotation.y=0;}
      if(lift.current)lift.current.position.y=.08;
    }
  },[state,runId]);
  useFrame((_,delta)=>{
    if(paused)return;
    const sp=vehicleSpeedScale(speedRef.current);
    const dt=Math.min(delta,.16)*sp;
    elapsed.current+=dt;
    const phase=current.current;
    const routeNow=phase==='TRANSFER_PREPARING' ? transferPickupRoute
      : phase==='IN_TRANSIT' ? [[ROAD_LANES[0],10.7],[ROAD_LANES[0],-10],[ROAD_LANES[0],destinationZ+11.5]] as [number,number][]
      : phase==='DESTINATION_ARRIVAL' ? [[ROAD_LANES[0],destinationZ+11.5],[9,destinationZ+11.5],[4.4,destinationZ+11.5],[3.8,destinationZ+11.5]] as [number,number][]
      : phase==='DESTINATION_PALLET_PICKUP' ? [[10,destinationZ+5.1],[10,destinationZ+11.5],[8.8,destinationZ+11.5]] as [number,number][]
      : phase==='IOT_CAMERA_IN_SIMULATED' ? [[8.8,destinationZ+11.5],[8.8,destinationZ+12.8],[-6,destinationZ+12.8],[-6,destinationZ+9.2]] as [number,number][]
      : phase==='MOVE_TO_STORAGE' ? (transferMode ? [[-6,destinationZ+9.2],[-6,destinationZ+12.2],[-4.7,destinationZ+12.2],[-4.7,destinationZ+8.2],[-4.7,destinationZ+4.5],[-4.7,destinationZ-1.3]] : [[-6,9.2],[-6,12.2],[-4.7,12.2],[-4.7,8.2],[-4.7,4.5],[-4.7,-1.3]]) as [number,number][]
      : route[phase];
    if(phase==='TRUCK_APPROACHING'||phase==='TRUCK_DOCKING'||phase==='IN_TRANSIT'||phase==='DESTINATION_ARRIVAL'){
      const t=Math.min(1,elapsed.current*(phase==='IN_TRANSIT'?1/5.5:phase==='TRUCK_APPROACHING'?1/5.5:phase==='DESTINATION_ARRIVAL'?1/2.2:.7));
      if(truck.current&&routeNow){const p=sampleRoute(routeNow,smoothstep(0,1,t),1.7);truck.current.position.set(p.x,0,p.z);const heading=Math.atan2(-p.dz,p.dx);truck.current.rotation.y=elapsed.current<.05?heading:dampAngle(truck.current.rotation.y,heading,7,dt);}
      if(((phase==='TRUCK_APPROACHING'||phase==='TRUCK_DOCKING')&&t>=1 || phase==='DESTINATION_ARRIVAL'&&elapsed.current>=4.2 || phase==='IN_TRANSIT'&&t>=1)&&done.current!==phase){done.current=phase;callback(phase)}
    }
    if(phase==='TRUCK_UNLOADING'||phase==='DESTINATION_ARRIVAL'){
      if(cargo.current){
        if(phase==='TRUCK_UNLOADING'){
          cargo.current.position.x=-.55-2.75*smoothstep(0,3.2,elapsed.current);
          cargo.current.position.y=.68*(1-smoothstep(2.5,3.4,elapsed.current));
        } else {
          // Wait until truck completely stops (2.2s), open rear liftgate, then slide pallet out and lower smoothly.
          cargo.current.position.x=-.55-2.45*smoothstep(2.7,3.45,elapsed.current);
          cargo.current.position.y=.68*(1-smoothstep(3.4,4.05,elapsed.current));
        }
      }
      if(gate.current)gate.current.rotation.z=phase==='TRUCK_UNLOADING'?-.55*smoothstep(0,1.2,elapsed.current):-.55*smoothstep(2.2,2.9,elapsed.current);
      if(phase==='TRUCK_UNLOADING'&&elapsed.current>3.6&&done.current!==phase){done.current=phase;callback(phase)}
    }
    if(transferMode&&cargo.current){
      const loaded=['DISPATCHED','IN_TRANSIT','DESTINATION_ARRIVAL','DESTINATION_PALLET_PICKUP'].includes(phase);
      if(phase!=='TRANSFER_LOADING_TRUCK')cargo.current.visible=loaded;
      if(['DISPATCHED','IN_TRANSIT'].includes(phase)){
        cargo.current.position.set(-.55,.68,0);
        if(gate.current)gate.current.rotation.z=0;
      }
    }
    if(phase==='WAITING_CONFIRMATION'||phase==='GOODS_RECEIVED'){if(forkCargo.current)forkCargo.current.visible=true;}
    if(phase==='IOT_CAMERA_OUT_SIMULATED'||phase==='WAITING_DISPATCH_CONFIRM'){if(forkCargo.current)forkCargo.current.visible=true;if(fork.current){fork.current.position.set(6,0,9.2);fork.current.rotation.y=0;}if(lift.current)lift.current.position.y=.58;}
    if(phase==='WAITING_RECEIVE_CONFIRM'||phase==='RECEIVED'){if(destinationCargo.current)destinationCargo.current.visible=true;}
    const destinationPhase=transferMode&&['DESTINATION_PALLET_PICKUP','IOT_CAMERA_IN_SIMULATED','WAITING_RECEIVE_CONFIRM','RECEIVED','MOVE_TO_STORAGE','STORED'].includes(phase);
    const activeForkRef=destinationPhase?destinationFork:fork;const activeLiftRef=destinationPhase?destinationLift:lift;const activeCargoRef=destinationPhase?destinationCargo:forkCargo;
    if(activeForkRef.current&&routeNow&&['WORKER_APPROACHING','TRANSFER_PREPARING','FORKLIFT_TO_TRUCK','FORKLIFT_PICKUP','MOVE_TO_OUTBOUND','MOVE_TO_STORAGE','IOT_CAMERA_SIMULATED','DESTINATION_PALLET_PICKUP','IOT_CAMERA_IN_SIMULATED','FORKLIFT_DELIVER_TO_TRUCK'].includes(phase)){
      // WareTrack's simulated forklift cruises around 2.2–2.6 m/s. Smoothstep has a 1.5×
      // peak/average ratio, so durations below are based on measured route length and keep peaks realistic.
      const travel=phase==='WORKER_APPROACHING'?2.4:phase==='TRANSFER_PREPARING'?5.2:phase==='MOVE_TO_OUTBOUND'?9.5:phase==='MOVE_TO_STORAGE'?7.8:phase==='IOT_CAMERA_IN_SIMULATED'?11:phase==='IOT_CAMERA_SIMULATED'?10:phase==='FORKLIFT_DELIVER_TO_TRUCK'?8.5:phase==='FORKLIFT_TO_TRUCK'?3.4:phase==='DESTINATION_PALLET_PICKUP'?3.6:4.8;
      const t=Math.min(1,elapsed.current/travel);const p=sampleRoute(routeNow,smoothstep(0,1,t),.34);activeForkRef.current.position.set(p.x,0,p.z);
      // The WareTrack forklift points along local -Z in this scene; steer through turns smoothly.
      const heading=Math.atan2(-p.dx,-p.dz);
      const prevHeading=activeForkRef.current.rotation.y;
      activeForkRef.current.rotation.y=elapsed.current<.05?heading:dampAngle(prevHeading,heading,11,dt);
      // Steering wheel follows the yaw rate, like a driver turning into the corner.
      const yawRate=Math.atan2(Math.sin(activeForkRef.current.rotation.y-prevHeading),Math.cos(activeForkRef.current.rotation.y-prevHeading))/Math.max(dt,.001);
      const wheelRef=destinationPhase?destinationSteering:steering;
      if(wheelRef.current)wheelRef.current.rotation.z=THREE.MathUtils.damp(wheelRef.current.rotation.z,THREE.MathUtils.clamp(yawRate*1.6,-2.4,2.4),6,dt);
      if(phase==='FORKLIFT_DELIVER_TO_TRUCK'&&gate.current)gate.current.rotation.z=-.55*smoothstep(.15,.65,t);
      if(activeLiftRef.current){activeLiftRef.current.position.y=phase==='FORKLIFT_TO_TRUCK'?.08:phase==='FORKLIFT_PICKUP'?.08+.5*smoothstep(12.2,13.2,elapsed.current):phase==='DESTINATION_PALLET_PICKUP'?.08+.5*smoothstep(3.6,4.4,elapsed.current):phase==='MOVE_TO_STORAGE'?.08+.5*(1-smoothstep(7.2,8.2,elapsed.current)):phase==='IOT_CAMERA_IN_SIMULATED'?.58:phase==='IOT_CAMERA_SIMULATED'||phase==='MOVE_TO_OUTBOUND'||phase==='FORKLIFT_DELIVER_TO_TRUCK'?.58:.08;}
      if(activeCargoRef.current)activeCargoRef.current.visible=phase==='FORKLIFT_TO_TRUCK'?false:phase==='DESTINATION_PALLET_PICKUP'?elapsed.current>4.4:phase==='PALLET_UNLOADING'||phase==='MOVE_TO_OUTBOUND'||phase==='IOT_CAMERA_OUT_SIMULATED'||phase==='FORKLIFT_DELIVER_TO_TRUCK'||phase==='MOVE_TO_STORAGE'||phase==='IOT_CAMERA_SIMULATED'||phase==='IOT_CAMERA_IN_SIMULATED';
      if(phase==='DESTINATION_PALLET_PICKUP'&&elapsed.current>4.4&&cargo.current)cargo.current.visible=false;
      if(done.current!==phase&&(phase==='DESTINATION_PALLET_PICKUP'?elapsed.current>=4.8:t>=1)){done.current=phase;callback(phase)}
    }
    if(phase==='FORKLIFT_PICKUP'){
      const liftProgress=smoothstep(.15,1.5,elapsed.current);
      if(lift.current)lift.current.position.y=.08+.5*liftProgress;
      if(pickPallet.current){pickPallet.current.position.y=.55*liftProgress;pickPallet.current.visible=liftProgress<.88;}
      if(forkCargo.current)forkCargo.current.visible=liftProgress>=.88;
      if(elapsed.current>=2.25&&done.current!==phase){done.current=phase;callback(phase);}
    }
    if(phase==='PALLET_UNLOADING'){
      const liftProgress=smoothstep(.05,1.25,elapsed.current);
      if(lift.current)lift.current.position.y=.08+.5*liftProgress;
      if(cargo.current){cargo.current.position.y=.7*liftProgress;cargo.current.visible=liftProgress<.84;}
      if(forkCargo.current)forkCargo.current.visible=liftProgress>=.84;
      if(elapsed.current>=1.5&&done.current!==phase){done.current=phase;callback(phase);}
    }
    if(phase==='TRANSFER_LOADING_TRUCK'){
      if(truck.current){truck.current.position.set(ROAD_LANES[0],0,10.7);truck.current.rotation.y=0;}
      const nudge=smoothstep(0,.45,elapsed.current)*(1-smoothstep(1.35,1.85,elapsed.current));
      if(fork.current){fork.current.position.set(12.8+.65*nudge,0,10.7);fork.current.rotation.y=-Math.PI/2;}
      if(lift.current){lift.current.position.y=elapsed.current<1.25?.58+.18*smoothstep(0,.6,elapsed.current):.76-.68*smoothstep(1.25,1.9,elapsed.current);}
      const placed=elapsed.current>=.85;
      if(forkCargo.current)forkCargo.current.visible=!placed;
      if(cargo.current){
        cargo.current.visible=placed;
        if(placed)cargo.current.position.set(-1.55+1.0*smoothstep(.85,1.5,elapsed.current),.68,0);
      }
      if(gate.current)gate.current.rotation.z=-.55*(1-smoothstep(1.55,2.25,elapsed.current));
      if(elapsed.current>=2.45&&done.current!==phase){done.current=phase;callback(phase);}
    }
    if(phase==='STORED'){if(forkCargo.current)forkCargo.current.visible=false;if(destinationCargo.current)destinationCargo.current.visible=false;}
  });
  const activeTruck=state!=='IDLE'&&state!=='COMPLETE';
  const destinationForkActive=transferMode&&['DESTINATION_PALLET_PICKUP','IOT_CAMERA_IN_SIMULATED','WAITING_RECEIVE_CONFIRM','RECEIVED','MOVE_TO_STORAGE','STORED','COMPLETE'].includes(state);
  const activeFork=!destinationForkActive&&!['DISPATCHED','IN_TRANSIT','DESTINATION_ARRIVAL'].includes(state);
  if(fork.current&&(state==='IDLE'||state==='COMPLETE'))fork.current.position.set(transferMode?0:10,0,transferMode?11.8:5.1);
  return <>
    <group ref={truck} position={[ROAD_LANES[0],0,28]} rotation={[0,Math.PI/2,0]} visible={activeTruck}>
      <FreightTruckModel refrigerated/>
      <group ref={gate} position={[-1.61,.55,0]}><mesh><boxGeometry args={[.1,1.05,1.45]}/><meshStandardMaterial color="#d8e5eb"/></mesh></group>
      <group ref={cargo} position={[-.55,.68,0]}><LogisticsPallet kind={inventory?packagingFor(inventory.sku.product.name):'cardboard'}/><Label position={[0,1.35,0]} size={.18} bg="#ffffff" border="#0f766e" color="#0f172a">{product?.name ?? 'KIỆN HÀNG'}</Label></group>
    </group>
    <group ref={fork} position={[transferMode?0:10,0,transferMode?11.8:5.1]} visible={activeFork}>
      <ForkliftVehicle liftRef={lift} driverRef={driver} steeringRef={steering} cargo={<group ref={forkCargo} position={[0,.1,0]} visible={false}><LogisticsPallet kind={inventory?packagingFor(inventory.sku.product.name):'cardboard'}/></group>}/>
    </group>
    {transferMode&&<group ref={pickPallet} position={[-4.7,0,-2.2]} visible={state==='TRANSFER_PREPARING'||state==='FORKLIFT_PICKUP'}>
      <LogisticsPallet kind={inventory?packagingFor(inventory.sku.product.name):'cardboard'}/>
      <Label position={[0,1.25,0]} size={.16} bg="#ffffff" border="#d97706" color="#0f172a">{product?.name ?? 'PALLET THEO PHIẾU'}</Label>
    </group>}
    {transferMode&&<group ref={destinationFork} position={[10,0,destinationZ+5.1]} visible={destinationForkActive}>
      <ForkliftVehicle liftRef={destinationLift} driverRef={destinationDriver} steeringRef={destinationSteering} cargo={<group ref={destinationCargo} position={[0,.1,0]} visible={false}><LogisticsPallet kind={inventory?packagingFor(inventory.sku.product.name):'cardboard'}/></group>}/>
    </group>}
  </>;
}
function InstancedMainRoadMarkings() {
  const centerRef = useRef<THREE.InstancedMesh>(null);
  const edgeRef = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (centerRef.current) {
      for (let i = 0; i < 16; i++) {
        dummy.position.set(ROAD_CENTER_X, -0.025, 28 - i * 6);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        centerRef.current.setMatrixAt(i, dummy.matrix);
      }
      centerRef.current.instanceMatrix.needsUpdate = true;
    }
    if (edgeRef.current) {
      let idx = 0;
      for (let i = 0; i < 16; i++) {
        dummy.position.set(ROAD_CENTER_X - ROAD_WIDTH / 2 + 0.18, -0.026, 28 - i * 6);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        edgeRef.current.setMatrixAt(idx++, dummy.matrix);
        dummy.position.set(ROAD_CENTER_X + ROAD_WIDTH / 2 - 0.18, -0.026, 28 - i * 6);
        dummy.updateMatrix();
        edgeRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      edgeRef.current.instanceMatrix.needsUpdate = true;
    }
  }, []);
  return (
    <group>
      <instancedMesh ref={centerRef} args={[undefined, undefined, 16]}>
        <planeGeometry args={[0.16, 2.4]} />
        <meshBasicMaterial color="#fbbf24" />
      </instancedMesh>
      <instancedMesh ref={edgeRef} args={[undefined, undefined, 32]}>
        <planeGeometry args={[0.09, 2.6]} />
        <meshBasicMaterial color="#f8fafc" transparent opacity={0.75} />
      </instancedMesh>
    </group>
  );
}

function Campus({ props }: { props: Props }) {
  const selectedId=props.selectedItem?.id;
  const idle=props.demoState==='IDLE'||props.demoState==='COMPLETE';
  const targetsRef = useRef<SceneTargets>({ truck: null, fork: null, destinationFork: null, employee: null });
  const yardConcreteTex = useMemo(() => getConcreteYardTexture(14, 24), []);
  const roadAsphaltTex = useMemo(() => getAsphaltTexture(3, 28), []);
  const skyTex = useMemo(() => getSkyDomeTexture(), []);
  const selectedWarehouseIndex = useMemo(
    () => props.campusWarehouses.findIndex(site => site.id === props.selectedWarehouseId),
    [props.campusWarehouses, props.selectedWarehouseId],
  );
  const shadowSize: [number, number] = [1024, 1024];
  return <>
    <color attach="background" args={['#dbe5ee']}/><fog attach="fog" args={['#dbe5ee',95,235]}/>
    <mesh position={[0, 0, -15]}>
      <sphereGeometry args={[240, 12, 8]} />
      <meshBasicMaterial map={skyTex ?? undefined} color="#ffffff" side={THREE.BackSide} fog={false} />
    </mesh>
    <Environment resolution={64} frames={1}>
      <Lightformer form="rect" intensity={1.65} position={[0, 14, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[32, 32, 1]} color="#f8fafc" />
      <Lightformer form="circle" intensity={2.1} position={[-22, 18, 16]} scale={8} color="#fff7ed" />
      <Lightformer form="rect" intensity={0.9} position={[22, 8, -14]} rotation={[0, -Math.PI / 2, 0]} scale={[26, 10, 1]} color="#e2e8f0" />
      <Lightformer form="rect" intensity={0.55} position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[42, 42, 1]} color="#94a3b8" />
    </Environment>
    <hemisphereLight args={['#f0f6fc','#6b7785',.68]}/><ambientLight intensity={.26}/>
    <directionalLight position={[-28,46,24]} color="#fff9f0" intensity={2.15} castShadow shadow-mapSize={shadowSize} shadow-bias={-.0004} shadow-normalBias={.028} shadow-camera-near={8} shadow-camera-far={135} shadow-camera-left={-26} shadow-camera-right={26} shadow-camera-top={24} shadow-camera-bottom={-68}/>
    <directionalLight position={[24,18,-22]} color="#dbeafe" intensity={.42}/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.055,-15]} receiveShadow><planeGeometry args={[64,104]}/><meshStandardMaterial color="#cfd7de" map={yardConcreteTex ?? undefined} roughness={.84} metalness={0.04}/></mesh>
    {/* marked two-way truck road and yard apron */}
    <mesh rotation={[-Math.PI/2,0,0]} position={[ROAD_CENTER_X,-.045,ROAD_CENTER_Z]} receiveShadow><planeGeometry args={[ROAD_WIDTH,ROAD_LENGTH]}/><meshStandardMaterial color="#2e3740" map={roadAsphaltTex ?? undefined} roughness={.88}/></mesh>
    <InstancedMainRoadMarkings />
    {['TRUCK_UNLOADING','WORKER_APPROACHING','FORKLIFT_TO_TRUCK','PALLET_UNLOADING'].includes(props.demoState)&&<>
      <group position={[7.1,-.02,11.5]}>
        <mesh position={[0,0,-1.15]}><boxGeometry args={[2.5,.025,.07]}/><meshStandardMaterial color="#d99b1e" roughness={0.5}/></mesh>
        <mesh position={[0,0,1.15]}><boxGeometry args={[2.5,.025,.07]}/><meshStandardMaterial color="#d99b1e" roughness={0.5}/></mesh>
        <mesh position={[-1.22,0,0]}><boxGeometry args={[.07,.025,2.3]}/><meshStandardMaterial color="#d99b1e" roughness={0.5}/></mesh>
        <mesh position={[1.22,0,0]}><boxGeometry args={[.07,.025,2.3]}/><meshStandardMaterial color="#d99b1e" roughness={0.5}/></mesh>
      </group>
      <Label position={[7.1,2,11.5]} size={.2} bg="#ffffff" border="#d97706" color="#0f172a">{props.demoState==='TRUCK_UNLOADING'?'ĐIỂM HẠ PALLET':props.demoState==='PALLET_UNLOADING'?'XE NÂNG ĐANG NHẤC PALLET':'PALLET ĐÃ HẠ · CHỜ XE NÂNG'}</Label>
    </>}
    {props.campusWarehouses.map((site,i)=><Warehouse key={site.id} site={site} index={i} onSelectItem={props.onSelectItem} selectedItemId={selectedId} onSelectZone={props.onSelectZone} selectedZone={props.selectedZone} selectedWarehouse={site.id === props.selectedWarehouseId} onSelectWarehouse={props.onSelectWarehouse} activeSite={i===0||(props.transferMode&&props.campusWarehouses[i]?.id===props.destinationWarehouseId&&['DESTINATION_PALLET_PICKUP','IOT_CAMERA_IN_SIMULATED','WAITING_RECEIVE_CONFIRM','RECEIVED','MOVE_TO_STORAGE','STORED','COMPLETE'].includes(props.demoState))} demoState={props.demoState} paused={props.demoPaused} accessDoorState={i===0?props.accessDoorState:undefined} accessAlert={i===0 && props.demoState === 'IDLE' ? props.accessAlert : false} onSelectDoor={i===0?props.onSelectDoor:undefined} accessEmployeePhase={i===0?props.accessEmployeePhase:'IDLE'} accessEmployeeName={i===0?props.accessEmployeeName:undefined} onAccessMotionComplete={i===0?props.onAccessMotionComplete:undefined} speedMultiplier={props.speedMultiplier} targetsRef={i===0?targetsRef:undefined} transferMode={props.transferMode} fefoRiskBySku={i===0?props.fefoRiskBySku:undefined}/>)}
    <SurroundingWorld paused={props.demoPaused}/>
    <LogisticsYard/>{idle&&!props.demoPaused&&<YardTraffic enabled/>}
    <ActiveVehicles state={props.demoState} paused={props.demoPaused} runId={props.demoRunId} callback={props.onMotionComplete} product={props.demoProduct} inventory={props.demoInventory} transferMode={props.transferMode} destinationZ={props.transferMode?-Math.max(0,props.campusWarehouses.findIndex(site=>site.id===props.destinationWarehouseId))*28:0} speedMultiplier={props.speedMultiplier} targetsRef={targetsRef}/>
    <MapControls makeDefault enableRotate enableDamping dampingFactor={.075} panSpeed={1.1} rotateSpeed={0.8} zoomSpeed={1.05} minDistance={6.5} maxDistance={96} maxPolarAngle={Math.PI/2.18} target={[0,0,props.campusWarehouses.length > 1 ? -14*(props.campusWarehouses.length-1) : 2]}/>
    <SceneCameraDirector phase={props.accessEmployeePhase ?? 'IDLE'} focus={!!props.accessFocus} demoState={props.demoState} transferMode={props.transferMode} campusCount={props.campusWarehouses.length} targetsRef={targetsRef} selectedZone={props.selectedZone} selectedItem={props.selectedItem} selectedWarehouseIndex={selectedWarehouseIndex}/>
  </>;
}

export const WarehouseTwinScene = memo(function WarehouseTwinScene(props: Props) {
  return <Canvas frameloop={props.demoPaused && props.demoState === 'IDLE' ? 'demand' : 'always'} shadows={{ type: THREE.PCFSoftShadowMap }} dpr={[1, 1.25]} camera={{position:props.campusWarehouses.length > 1 ? [34,36,22] : [26,24,32],fov:42,near:1.2,far:240}} gl={{antialias:true,alpha:false,powerPreference:'high-performance',toneMapping:THREE.ACESFilmicToneMapping,toneMappingExposure:0.96}}>
    <color attach="background" args={['#dbe5ee']}/>
    <Suspense fallback={null}><Campus props={props}/></Suspense>
  </Canvas>;
});
