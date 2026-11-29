'use client';

import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createForklift } from '../../../vendor/waretrack/models/forklift.js';
import { createPallet } from '../../../vendor/waretrack/models/pallet.js';
import { createCharger, createContainer, createFence, createGuardBooth, createParkingBay } from '../../../vendor/waretrack/models/props.js';
import { createTruck } from '../../../vendor/waretrack/models/truck.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const ROAD_CENTER_X = 18;
export const ROAD_WIDTH = 8;
export const ROAD_LANES = [ROAD_CENTER_X - 2, ROAD_CENTER_X + 2] as const;
export const ROAD_START_Z = 28;
export const ROAD_LENGTH = 100;
export const ROAD_CENTER_Z = -15;

export function yardPatrolPose(phase: number, warehouseZ: number) {
  return { x: 6.2 + 2.2 * Math.cos(phase), z: warehouseZ + 8.4 + 0.7 * Math.sin(phase), heading: Math.atan2(2.2 * Math.sin(phase), -0.7 * Math.cos(phase)) };
}

export function createYardCircuit() {
  const [nearLane, farLane] = ROAD_LANES;
  const north = -57, south = ROAD_START_Z - 1;
  const radius = (farLane - nearLane) / 2;
  const k = radius * 4 * (Math.sqrt(2) - 1) / 3;
  const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(v(nearLane, south), v(nearLane, north)));
  path.add(new THREE.CubicBezierCurve3(v(nearLane, north), v(nearLane, north - k), v(ROAD_CENTER_X - k, north - radius), v(ROAD_CENTER_X, north - radius)));
  path.add(new THREE.CubicBezierCurve3(v(ROAD_CENTER_X, north - radius), v(ROAD_CENTER_X + k, north - radius), v(farLane, north - k), v(farLane, north)));
  path.add(new THREE.LineCurve3(v(farLane, north), v(farLane, south)));
  path.add(new THREE.CubicBezierCurve3(v(farLane, south), v(farLane, south + k), v(ROAD_CENTER_X + k, south + radius), v(ROAD_CENTER_X, south + radius)));
  path.add(new THREE.CubicBezierCurve3(v(ROAD_CENTER_X, south + radius), v(ROAD_CENTER_X - k, south + radius), v(nearLane, south + k), v(nearLane, south)));
  return path;
}

/** Spins cached model wheels from actual displacement, including reverse motion (zero per-frame allocs). */
export function useRollingWheels(model: THREE.Group, scale = 1) {
  const hasPrev = useRef(false);
  const prevPos = useMemo(() => new THREE.Vector3(), []);
  const position = useMemo(() => new THREE.Vector3(), []);
  const delta = useMemo(() => new THREE.Vector3(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);
  const rotation = useMemo(() => new THREE.Quaternion(), []);
  useFrame(() => {
    model.getWorldPosition(position);
    if (hasPrev.current) {
      model.getWorldQuaternion(rotation);
      forward.set(0, 0, 1).applyQuaternion(rotation);
      delta.copy(position).sub(prevPos);
      const distance = forward.dot(delta);
      if (Math.abs(distance) < 2) {
        const wheels = model.userData.wheels as THREE.Mesh[];
        for (let i = 0; i < wheels.length; i++) {
          const wheel = wheels[i]!;
          wheel.rotation.x += distance / (wheel.userData.radius * scale);
        }
      }
    }
    hasPrev.current = true;
    prevPos.copy(position);
  });
}

export function FreightTruckModel({ refrigerated = false }: { refrigerated?: boolean }) {
  const model = useMemo(() => createTruck({ carrier: 'waretrack', reefer: refrigerated }), [refrigerated]);
  useRollingWheels(model, 0.45);
  return <group position={[0.25, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
    <primitive object={model} scale={[0.63, 0.45, 0.355]} dispose={null} />
  </group>;
}

/** WareTrack forklift adapted to FreshMart's -Z travel axis and cargo anchor. */
export function ForkliftVehicle({ liftRef, driverRef, steeringRef, cargo }: {
  liftRef: RefObject<THREE.Group | null>; driverRef: RefObject<THREE.Group | null>;
  steeringRef: RefObject<THREE.Mesh | null>; cargo?: ReactNode;
}) {
  const model = useMemo(() => createForklift({ operator: true }), []);
  const cargoAnchor = useRef<THREE.Group>(null);
  useRollingWheels(model);
  useEffect(() => {
    const anchor = model.userData.forkAnchor as THREE.Group;
    const pallet = cargoAnchor.current;
    if (!pallet) return;
    anchor.add(pallet);
    pallet.position.set(0, 0, 0);
    pallet.rotation.set(0, 0, 0);
    return () => { anchor.remove(pallet); };
  }, [model]);
  useEffect(() => {
    driverRef.current = model.userData.driver;
    return () => { driverRef.current = null; };
  }, [model, driverRef]);
  useFrame(() => {
    model.userData.setForkHeight((liftRef.current?.position.y ?? 0.08) + 0.09);
  });
  return <group>
    <group position={[0, 0, -0.39]} rotation={[0, Math.PI, 0]}>
      <primitive object={model} dispose={null} />
    </group>
    <group ref={liftRef} position={[0, 0.08, 0]} />
    <group ref={cargoAnchor}>{cargo}</group>
    <mesh ref={steeringRef} position={[0, 1.35, -0.48]} rotation={[Math.PI / 3, 0, 0]}>
      <torusGeometry args={[0.15, 0.02, 6, 16]} /><meshStandardMaterial color="#202a32" />
    </mesh>
  </group>;
}

function CircuitTruck({ phase, enabled }: { phase: number; enabled: boolean }) {
  const vehicle = useRef<THREE.Group>(null);
  const distance = useRef(phase);
  const curve = useMemo(createYardCircuit, []);
  const length = useMemo(() => curve.getLength(), [curve]);
  const point = useMemo(() => new THREE.Vector3(), []);
  const tangent = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, delta) => {
    if (!vehicle.current) return;
    if (enabled) {
      curve.getTangentAt(distance.current, tangent);
      const speed = Math.abs(tangent.x) > 0.15 ? 0.9 : 2.2;
      distance.current = (distance.current + Math.min(delta, 0.1) * speed / length) % 1;
    }
    curve.getPointAt(distance.current, point);
    curve.getTangentAt(distance.current, tangent);
    vehicle.current.position.copy(point);
    vehicle.current.rotation.y = Math.atan2(-tangent.z, tangent.x);
  });
  return <group ref={vehicle}>
    <FreightTruckModel refrigerated={phase > 0} />
  </group>;
}

export function YardTraffic({ enabled }: { enabled: boolean }) {
  return <group><CircuitTruck phase={0.16} enabled={enabled} /><CircuitTruck phase={0.66} enabled={enabled} /></group>;
}

export function LogisticsPallet({ kind = 'cardboard' }: { kind?: 'cardboard' | 'blue' | 'white' }) {
  const model = useMemo(() => createPallet({ kind, layers: 2, seed: 7 }), [kind]);
  return <primitive object={model} scale={[1.08, 1, 1.05]} dispose={null} />;
}

/** Packaging is illustrative; names and stock quantities remain sourced from inventory. */
export function packagingFor(name: string): 'cardboard' | 'blue' | 'white' {
  if (/sữa|milk|sua/i.test(name)) return 'white';
  if (/nước|chai|water|nuoc/i.test(name)) return 'blue';
  return 'cardboard';
}

const YARD_TREE_Z = [-55, -45, -37, -29, -19, -11, -1, 8, 16, 23];
const YARD_TREE_GREENS = ['#2f6840', '#3a7a4a', '#468a57', '#265936'];
const YARD_LAMP_Z = [-48, -24, 0, 22];
const HEDGE_PLANTER_Z = [-36, -12, 12];

function InstancedYardTrees() {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const parts = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.11, 0.18, 2.3, 6).translate(0, 1.15, 0);
    const lobes = [
      new THREE.DodecahedronGeometry(1.02, 0).translate(0, 2.75, 0),
      new THREE.DodecahedronGeometry(0.65, 0).translate(0.45, 2.45, 0.3),
      new THREE.DodecahedronGeometry(0.62, 0).translate(-0.42, 2.5, -0.25),
    ];
    const canopy = mergeGeometries(lobes, false);
    lobes.forEach(g => g.dispose());
    return { trunk, canopy };
  }, []);
  const trunkMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6b4f3a', roughness: 0.92 }), []);
  const canopyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0 }), []);
  const count = YARD_TREE_Z.length * 2;
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    if (!trunkRef.current || !canopyRef.current) return;
    let idx = 0;
    YARD_TREE_Z.forEach((z, i) => {
      const specs: [number, number][] = [[-20.5, 1.15], [23.5, 1.0]];
      specs.forEach(([x, baseScale], sideIdx) => {
        const s = baseScale * (0.94 + ((i + sideIdx * 3) % 5) * 0.035);
        dummy.position.set(x, -0.055, z);
        dummy.rotation.set(0, ((i * 7 + sideIdx) % 12) * 0.52, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        trunkRef.current!.setMatrixAt(idx, dummy.matrix);
        canopyRef.current!.setMatrixAt(idx, dummy.matrix);
        color.set(YARD_TREE_GREENS[(i + sideIdx) % YARD_TREE_GREENS.length]!);
        canopyRef.current!.setColorAt(idx, color);
        idx++;
      });
    });
    trunkRef.current.instanceMatrix.needsUpdate = true;
    canopyRef.current.instanceMatrix.needsUpdate = true;
    if (canopyRef.current.instanceColor) canopyRef.current.instanceColor.needsUpdate = true;
  }, []);
  useEffect(() => () => {
    parts.trunk.dispose();
    parts.canopy.dispose();
    trunkMat.dispose();
    canopyMat.dispose();
  }, [parts, trunkMat, canopyMat]);
  return (
    <group>
      <instancedMesh ref={trunkRef} args={[parts.trunk, trunkMat, count]} />
      <instancedMesh ref={canopyRef} args={[parts.canopy, canopyMat, count]} castShadow receiveShadow />
    </group>
  );
}

function InstancedYardLampsAndHedges() {
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const bulbRef = useRef<THREE.InstancedMesh>(null);
  const planterRef = useRef<THREE.InstancedMesh>(null);
  const soilRef = useRef<THREE.InstancedMesh>(null);
  const shrubRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    YARD_LAMP_Z.forEach((z, i) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(23, 2.65, z);
      dummy.updateMatrix();
      poleRef.current?.setMatrixAt(i, dummy.matrix);
      dummy.position.set(22.35, 5.25, z);
      dummy.updateMatrix();
      armRef.current?.setMatrixAt(i, dummy.matrix);
      dummy.position.set(21.8, 5.19, z);
      dummy.updateMatrix();
      bulbRef.current?.setMatrixAt(i, dummy.matrix);
    });
    if (poleRef.current) poleRef.current.instanceMatrix.needsUpdate = true;
    if (armRef.current) armRef.current.instanceMatrix.needsUpdate = true;
    if (bulbRef.current) bulbRef.current.instanceMatrix.needsUpdate = true;

    let sIdx = 0;
    HEDGE_PLANTER_Z.forEach((z) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(-20, 0.1, z);
      dummy.updateMatrix();
      const pIdx = HEDGE_PLANTER_Z.indexOf(z);
      planterRef.current?.setMatrixAt(pIdx, dummy.matrix);
      dummy.position.set(-20, 0.3, z);
      dummy.updateMatrix();
      soilRef.current?.setMatrixAt(pIdx, dummy.matrix);
      [-1.5, -0.5, 0.5, 1.5].forEach((pz) => {
        dummy.position.set(-20, 0.62, z + pz);
        dummy.updateMatrix();
        shrubRef.current?.setMatrixAt(sIdx, dummy.matrix);
        c.set(pz > 0 ? '#3a7a4a' : '#2f6840');
        shrubRef.current?.setColorAt(sIdx, c);
        sIdx++;
      });
    });
    if (planterRef.current) planterRef.current.instanceMatrix.needsUpdate = true;
    if (soilRef.current) soilRef.current.instanceMatrix.needsUpdate = true;
    if (shrubRef.current) {
      shrubRef.current.instanceMatrix.needsUpdate = true;
      if (shrubRef.current.instanceColor) shrubRef.current.instanceColor.needsUpdate = true;
    }
  }, []);

  return (
    <group>
      <instancedMesh ref={poleRef} args={[undefined, undefined, YARD_LAMP_Z.length]} castShadow>
        <cylinderGeometry args={[0.07, 0.12, 5.3, 8]} />
        <meshStandardMaterial color="#475569" metalness={0.45} roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={armRef} args={[undefined, undefined, YARD_LAMP_Z.length]}>
        <boxGeometry args={[1.4, 0.08, 0.1]} />
        <meshStandardMaterial color="#475569" />
      </instancedMesh>
      <instancedMesh ref={bulbRef} args={[undefined, undefined, YARD_LAMP_Z.length]}>
        <boxGeometry args={[0.7, 0.1, 0.3]} />
        <meshStandardMaterial color="#f8fafc" emissive="#f1dca3" emissiveIntensity={0.35} />
      </instancedMesh>
      <instancedMesh ref={planterRef} args={[undefined, undefined, HEDGE_PLANTER_Z.length]} receiveShadow>
        <boxGeometry args={[2.7, 0.32, 4.6]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={soilRef} args={[undefined, undefined, HEDGE_PLANTER_Z.length]}>
        <boxGeometry args={[2.45, 0.15, 4.35]} />
        <meshStandardMaterial color="#475c49" roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={shrubRef} args={[undefined, undefined, HEDGE_PLANTER_Z.length * 4]} castShadow>
        <sphereGeometry args={[0.65, 10, 8]} />
        <meshStandardMaterial color="#ffffff" roughness={0.88} />
      </instancedMesh>
    </group>
  );
}

/** Decorative equipment only; warehouse inventory continues to come from the API. */
export function LogisticsYard() {
  const assets = useMemo(() => {
    const result: THREE.Object3D[] = [];
    const place = (object: THREE.Object3D, x: number, z: number, scale = 1, rotation = 0) => {
      object.position.set(x, -0.055, z);
      object.scale.setScalar(scale);
      object.rotation.y = rotation;
      result.push(object);
    };
    [-10, -28, -46].forEach((z) => {
      place(createCharger(), 12.5, z + 7, 0.8, -Math.PI / 2);
    });
    [[26.5, -25], [26.5, -7], [-26.5, -43], [-26.5, -7]].forEach(([x, z], i) => {
      place(createContainer({ color: i % 2 ? 0x475569 : 0x52606d, label: 'FRESHMART', length: 6.1 }), x, z, 0.95, Math.PI / 2);
    });
    place(createGuardBooth({ barrier: false }), -13.7, 15, 0.75);
    const perimeter = createFence(78, { height: 1.8 });
    perimeter.position.set(-23, -0.055, 29);
    perimeter.rotation.y = Math.PI / 2;
    result.push(perimeter);
    [-1, -25, -49].forEach((z) => {
      const bay = createParkingBay(4.4, 7.2);
      bay.position.set(12.2, -0.08, z);
      result.push(bay);
    });
    return result;
  }, []);
  useEffect(() => () => {
    assets.forEach(object => {
      const led = object.userData.led as THREE.Mesh | undefined;
      if (led && led.material instanceof THREE.Material) led.material.dispose();
    });
  }, [assets]);
  return <group>
    {assets.map((object, index) => <primitive key={index} object={object} dispose={null} />)}
    <InstancedYardTrees />
    <InstancedYardLampsAndHedges />
  </group>;
}
