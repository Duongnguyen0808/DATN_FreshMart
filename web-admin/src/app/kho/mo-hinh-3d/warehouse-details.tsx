'use client';

import { Text } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, type Group } from 'three';
import { getConcreteYardTexture, getWoodPalletTexture } from './procedural-textures';

function YardWorker({ paused }: { paused: boolean }) {
  const person = useRef<Group>(null);
  const legs = useRef<Group>(null);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    if (paused) return;
    elapsed.current += Math.min(delta, .05);
    if (person.current) {
      person.current.position.z = 1 + Math.sin(elapsed.current * .16) * 3;
      const heading = Math.cos(elapsed.current * .16) >= 0 ? 0 : Math.PI;
      person.current.rotation.y = MathUtils.damp(person.current.rotation.y, heading, 4, Math.min(delta, .05));
    }
    const stride = Math.abs(Math.cos(elapsed.current * .16));
    if (legs.current) legs.current.children.forEach((leg, i) => { leg.rotation.x = Math.sin(elapsed.current * 5 + i * Math.PI) * .25 * stride; });
  });
  return <group ref={person} position={[-16, 0, 1]}>
    <group ref={legs} position={[0,.52,0]}>{[-.14,.14].map(x => <group key={x} position={[x,0,0]}>
      <mesh position={[0,-.23,0]} castShadow><boxGeometry args={[.17,.46,.2]}/><meshStandardMaterial color="#334155" roughness={0.82}/></mesh>
      <mesh position={[0,-.46,.06]} castShadow><boxGeometry args={[.2,.12,.34]}/><meshStandardMaterial color="#1e293b" roughness={0.65}/></mesh>
    </group>)}</group>
    <mesh position={[0,.84,0]} castShadow><boxGeometry args={[.46,.62,.28]}/><meshStandardMaterial color="#d97706" roughness={0.76}/></mesh>
    <mesh position={[0,.76,.15]}><boxGeometry args={[.47,.07,.015]}/><meshStandardMaterial color="#e2e8f0" roughness={0.4}/></mesh>
    <mesh position={[0,1.28,0]} castShadow><sphereGeometry args={[.18,12,10]}/><meshStandardMaterial color="#c99573" roughness={0.6}/></mesh>
    <mesh position={[0,1.43,0]} castShadow><sphereGeometry args={[.21,12,8,0,Math.PI*2,0,Math.PI/2]}/><meshStandardMaterial color="#eab308" roughness={0.35}/></mesh>
    {[-.3,.3].map(x => <mesh key={x} position={[x,.84,0]} castShadow><boxGeometry args={[.13,.47,.15]}/><meshStandardMaterial color="#334155" roughness={0.8}/></mesh>)}
  </group>;
}

/** Fixed equipment stays outside the forklift aisle and the loading apron. */
export function WarehouseDetails({ paused = false }: { paused?: boolean }) {
  const woodTex = useMemo(() => getWoodPalletTexture(), []);
  const padConcreteTex = useMemo(() => getConcreteYardTexture(2, 3), []);

  return <group>
    <YardWorker paused={paused}/>
    {/* Concrete expansion joints: flat markings, no obstacles in vehicle paths. */}
    {[-5,0,5].map(z => <mesh key={`joint-${z}`} rotation={[-Math.PI/2,0,0]} position={[0,-.042,z]}><planeGeometry args={[16,.024]}/><meshStandardMaterial color="#87939e" roughness={0.95} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1}/></mesh>)}
    {[-4,0,4].map(x => <mesh key={`joint-x-${x}`} rotation={[-Math.PI/2,0,0]} position={[x,-.042,0]}><planeGeometry args={[.024,13.4]}/><meshStandardMaterial color="#87939e" roughness={0.95} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1}/></mesh>)}
    {/* Service walkway outside vehicle and forklift routes */}
    <mesh rotation={[-Math.PI/2,0,0]} position={[-16,-.025,0]} receiveShadow><planeGeometry args={[2.1,14.2]}/><meshStandardMaterial color="#aeb9c2" roughness={0.86}/></mesh>
    {[-17.05,-14.95].map(x => <mesh key={x} rotation={[-Math.PI/2,0,0]} position={[x,-.01,0]}><planeGeometry args={[.07,14.2]}/><meshStandardMaterial color="#e2e8f0" roughness={0.6}/></mesh>)}
    {/* Pedestrian zebra crosswalk connecting walkway to RFID employee door */}
    {[-14.2,-13.4,-12.6,-11.8,-11.0,-10.2].map(cx => <mesh key={`zebra-${cx}`} rotation={[-Math.PI/2,0,0]} position={[cx,-.02,2.5]}><planeGeometry args={[.42,1.35]}/><meshStandardMaterial color="#e2e8f0" roughness={0.65}/></mesh>)}
    <Text font="/fonts/ibm-plex-sans.ttf" position={[-16,.01,5.4]} rotation={[-Math.PI/2,0,Math.PI/2]} fontSize={.22} color="#1e293b">LỐI ĐI BỘ</Text>
    {/* Weather canopy above packing desk */}
    <group position={[-12,0,-1]}>
      {[-1.7,1.7].map(x => <mesh key={x} position={[x,1.65,-2.1]} castShadow><boxGeometry args={[.09,3.3,.09]}/><meshStandardMaterial color="#334155" metalness={0.55} roughness={0.42}/></mesh>)}
      <mesh position={[0,3.3,-.7]} rotation={[-.08,0,0]} castShadow receiveShadow><boxGeometry args={[4.1,.12,3.8]}/><meshStandardMaterial color="#475569" roughness={0.45} metalness={0.45}/></mesh>
      <mesh position={[0,3.15,1.2]}><boxGeometry args={[4.1,.22,.08]}/><meshStandardMaterial color="#0f766e" roughness={0.4} metalness={0.28}/></mesh>
    </group>
    {/* Interior aisle wayfinding plates on rear wall */}
    {[-5.8,-1.8,2.2,6.2].map((x,i) => <group key={x} position={[x,3.7,-6.58]}>
      <mesh castShadow><boxGeometry args={[1.05,.42,.06]}/><meshStandardMaterial color="#1e293b" roughness={0.45} metalness={0.3}/></mesh>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0,0,.04]} fontSize={.22} color="#f8fafc">{i===0?'LỐI KHO':`A-${String(i).padStart(2,'0')}`}</Text>
    </group>)}
    {/* Exposed structural H-columns & guard rails along inner wall perimeter */}
    {[-8, 8].map(x => <group key={x}>
      {[-6, -1, 5.8].map(z => <mesh key={z} position={[x, 2.4, z]} castShadow receiveShadow><boxGeometry args={[.22, 4.8, .22]}/><meshStandardMaterial color="#3b4c5a" metalness={0.58} roughness={0.42}/></mesh>)}
      <mesh position={[x, .35, 0]} castShadow><boxGeometry args={[.12, .26, 13]}/><meshStandardMaterial color="#d99b1e" roughness={0.48} metalness={0.2}/></mesh>
    </group>)}
    {[-6, 5.8].map(z => <mesh key={z} position={[0, 4.65, z]} castShadow><boxGeometry args={[16.2, .22, .22]}/><meshStandardMaterial color="#3b4c5a" metalness={0.55} roughness={0.42}/></mesh>)}
    {[-6.2, -3.3].map(x => <mesh key={x} position={[x, -.032, -.8]} rotation={[-Math.PI/2, 0, 0]}><planeGeometry args={[.08, 10]}/><meshStandardMaterial color="#d99b1e" roughness={0.52} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2}/></mesh>)}
    {/* Inspection desk and empty pallet return area, beside the building. */}
    <group position={[-12, 0, 2]}>
      <mesh position={[0, -.015, 0]} rotation={[-Math.PI/2, 0, 0]} receiveShadow><planeGeometry args={[5.2, 7]}/><meshStandardMaterial color="#b9c3c9" map={padConcreteTex ?? undefined} roughness={0.86}/></mesh>
      {[-2.5, 2.5].map(x => <mesh key={x} position={[x, .005, 0]} rotation={[-Math.PI/2, 0, 0]}><planeGeometry args={[.08, 7]}/><meshStandardMaterial color="#d99b1e" roughness={0.52}/></mesh>)}
      <mesh position={[0, 1.15, -2]} castShadow receiveShadow><boxGeometry args={[2.6, .13, 1.1]}/><meshStandardMaterial color="#cbd5e1" roughness={0.55} metalness={0.18}/></mesh>
      {[-1.1, 1.1].map(x => <mesh key={x} position={[x, .55, -2]} castShadow><boxGeometry args={[.12, 1.1, .8]}/><meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45}/></mesh>)}
      <mesh position={[.5, 1.53, -2.3]} castShadow><boxGeometry args={[.75, .55, .08]}/><meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.35}/></mesh>
      <mesh position={[.5, 1.53, -2.25]}><planeGeometry args={[.64, .43]}/><meshStandardMaterial color="#0f172a" emissive="#0d9488" emissiveIntensity={0.22} roughness={0.25}/></mesh>
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0, 2.35, -2.5]} fontSize={.24} color="#0f172a" outlineWidth={0.026} outlineColor="#ffffff">KIỂM HÀNG · ĐÓNG GÓI</Text>
      {[0, 1, 2, 3].map(level => <group key={level} position={[0, .12 + level*.2, 1.5]}>
        {[-.62, -.2, .2, .62].map(z => <mesh key={z} position={[0, 0, z]} castShadow receiveShadow><boxGeometry args={[2, .05, .24]}/><meshStandardMaterial color="#c49a6c" map={woodTex ?? undefined} roughness={0.86}/></mesh>)}
        {[-.8, 0, .8].map(x => <mesh key={x} position={[x, -.07, 0]} castShadow receiveShadow><boxGeometry args={[.16, .09, 1.52]}/><meshStandardMaterial color="#9e7448" map={woodTex ?? undefined} roughness={0.88}/></mesh>)}
      </group>)}
      <Text font="/fonts/ibm-plex-sans.ttf" position={[0, .025, 2.8]} rotation={[-Math.PI/2, 0, 0]} fontSize={.26} color="#0f172a" outlineWidth={0.026} outlineColor="#ffffff">PALLET RỖNG</Text>
    </group>
    {/* Fire extinguisher next to main doorway */}
    <group position={[7.8, .65, 5.3]}>
      <mesh castShadow><cylinderGeometry args={[.15, .15, .75, 14]}/><meshStandardMaterial color="#b91c1c" roughness={0.35} metalness={0.35}/></mesh>
      <mesh position={[0, .43, 0]} castShadow><boxGeometry args={[.19, .12, .12]}/><meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.4}/></mesh>
    </group>
  </group>;
}
