'use client';

import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function makeSeededRand(initialSeed: number) {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function makeTexture(
  key: string,
  size: number,
  repeatX: number,
  repeatY: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const existing = cache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  draw(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

export function getAsphaltTexture(repeatX = 4, repeatY = 24) {
  return makeTexture(`asphalt-${repeatX}-${repeatY}`, 256, repeatX, repeatY, (ctx, s) => {
    ctx.fillStyle = '#38414a';
    ctx.fillRect(0, 0, s, s);
    const rand = makeSeededRand(1337);
    for (let i = 0; i < 5500; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const v = Math.floor(42 + rand() * 34);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
      ctx.fillRect(x, y, 1.4, 1.4);
    }
    // Subtle wheel track polish bands
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    ctx.fillRect(s * 0.18, 0, s * 0.22, s);
    ctx.fillRect(s * 0.6, 0, s * 0.22, s);
  });
}

export function getConcreteYardTexture(repeatX = 16, repeatY = 24) {
  return makeTexture(`concrete-${repeatX}-${repeatY}`, 512, repeatX, repeatY, (ctx, s) => {
    ctx.fillStyle = '#c5cdd2';
    ctx.fillRect(0, 0, s, s);
    const rand = makeSeededRand(4242);
    // Multi-scale concrete troweled tonal blotches (prevents harsh tile pattern)
    for (let i = 0; i < 48; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = 24 + rand() * 58;
      const tone = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(65,78,90,0.035)';
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 6500; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const v = Math.floor(178 + rand() * 32);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 5})`;
      ctx.fillRect(x, y, 1.6, 1.6);
    }
    // Subtle saw-cut expansion joints
    ctx.strokeStyle = 'rgba(82, 96, 108, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, s - 2, s - 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(3, 3, s - 6, s - 6);
  });
}

/** Neutral industrial epoxy-coated interior warehouse floor map. */
export function getEpoxyConcreteTexture(repeatX = 4, repeatY = 4) {
  return makeTexture(`epoxy-floor-${repeatX}-${repeatY}`, 512, repeatX, repeatY, (ctx, s) => {
    ctx.fillStyle = '#b9c3ca';
    ctx.fillRect(0, 0, s, s);
    const rand = makeSeededRand(6161);
    for (let i = 0; i < 64; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = 30 + rand() * 75;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(71,85,105,0.045)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 4200; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const v = Math.floor(168 + rand() * 30);
      ctx.fillStyle = `rgba(${v},${v + 4},${v + 7},0.45)`;
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    // Subtle concrete control joints inside epoxy slab
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.26)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(s / 2, 0);
    ctx.lineTo(s / 2, s);
    ctx.moveTo(0, s / 2);
    ctx.lineTo(s, s / 2);
    ctx.stroke();
  });
}

/** Roughness map for epoxy concrete: slight floor sheen + rougher expansion joints. */
export function getEpoxyRoughnessTexture(repeatX = 4, repeatY = 4) {
  return makeTexture(
    `epoxy-rough-${repeatX}-${repeatY}`,
    256,
    repeatX,
    repeatY,
    (ctx, s) => {
      ctx.fillStyle = 'rgb(96,96,96)'; // ~0.38 roughness glossy-satin epoxy
      ctx.fillRect(0, 0, s, s);
      const rand = makeSeededRand(8181);
      for (let i = 0; i < 36; i++) {
        const x = rand() * s;
        const y = rand() * s;
        const r = 18 + rand() * 44;
        const val = Math.floor(74 + rand() * 48);
        ctx.fillStyle = `rgba(${val},${val},${val},0.22)`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgb(190,190,190)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s / 2, 0);
      ctx.lineTo(s / 2, s);
      ctx.moveTo(0, s / 2);
      ctx.lineTo(s, s / 2);
      ctx.stroke();
    },
    THREE.NoColorSpace,
  );
}

/** Realistic kraft/blue/white corrugated shipping carton texture with seam, tape & label. */
export function getCartonTexture(variant: 'kraft' | 'kraftDark' | 'blue' | 'white' = 'kraft') {
  return makeTexture(`carton-${variant}`, 256, 1, 1, (ctx, s) => {
    const palette = {
      kraft: { base: '#c69a68', grain: 'rgba(120,76,34,0.14)', tape: '#dfc296' },
      kraftDark: { base: '#b58654', grain: 'rgba(104,64,26,0.16)', tape: '#d4b17f' },
      blue: { base: '#2c5b8c', grain: 'rgba(15,38,66,0.16)', tape: '#93c5fd' },
      white: { base: '#e6eaef', grain: 'rgba(100,116,139,0.12)', tape: '#cbd5e1' },
    }[variant];
    ctx.fillStyle = palette.base;
    ctx.fillRect(0, 0, s, s);

    const rand = makeSeededRand(variant.length * 919 + 77);
    // Subtle paper fibers
    for (let i = 0; i < 1800; i++) {
      const x = rand() * s;
      const y = rand() * s;
      ctx.fillStyle = palette.grain;
      ctx.fillRect(x, y, 2 + rand() * 4, 1);
    }
    // Box flap seam & edge crease
    ctx.strokeStyle = 'rgba(30, 24, 18, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, s - 4, s - 4);
    ctx.beginPath();
    ctx.moveTo(0, s * 0.18);
    ctx.lineTo(s, s * 0.18);
    ctx.stroke();

    // Packing tape band along top/middle
    ctx.fillStyle = palette.tape;
    ctx.globalAlpha = 0.72;
    ctx.fillRect(0, s * 0.12, s, s * 0.11);
    ctx.globalAlpha = 1;

    // Shipping label with barcode bars
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(s * 0.56, s * 0.42, s * 0.34, s * 0.28);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(s * 0.56, s * 0.42, s * 0.34, s * 0.28);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(s * 0.6, s * 0.47, s * 0.24, 4);
    for (let b = 0; b < 9; b++) {
      ctx.fillRect(s * 0.6 + b * 7, s * 0.54, b % 2 === 0 ? 3 : 1.8, s * 0.11);
    }
  });
}

/** Natural industrial pine pallet wood texture. */
export function getWoodPalletTexture() {
  return makeTexture('wood-pallet', 256, 1, 1, (ctx, s) => {
    ctx.fillStyle = '#b98b5b';
    ctx.fillRect(0, 0, s, s);
    const rand = makeSeededRand(5503);
    for (let y = 0; y < s; y += 3) {
      const shade = Math.floor((rand() - 0.5) * 24);
      ctx.fillStyle = `rgb(${178 + shade},${133 + Math.floor(shade * 0.8)},${86 + Math.floor(shade * 0.6)})`;
      ctx.fillRect(0, y, s, 2.5);
    }
    ctx.strokeStyle = 'rgba(72, 46, 22, 0.22)';
    ctx.lineWidth = 1.5;
    for (let p = 0; p < 4; p++) {
      const py = Math.floor((p * s) / 4);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(s, py);
      ctx.stroke();
    }
  });
}

export function getGrassTexture(repeatX = 36, repeatY = 36) {
  return makeTexture(`grass-${repeatX}-${repeatY}`, 256, repeatX, repeatY, (ctx, s) => {
    ctx.fillStyle = '#8fa989';
    ctx.fillRect(0, 0, s, s);
    const rand = makeSeededRand(9001);
    for (let i = 0; i < 4200; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const g = Math.floor(136 + rand() * 38);
      ctx.fillStyle = `rgb(${Math.floor(g * 0.78)},${g},${Math.floor(g * 0.72)})`;
      ctx.fillRect(x, y, 2.2, 2.2);
    }
  });
}

export function getFacadeWindowTexture(repeatX = 3, repeatY = 3) {
  return makeTexture(`facade-${repeatX}-${repeatY}`, 256, repeatX, repeatY, (ctx, s) => {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, s, s);
    const cols = 4;
    const rows = 4;
    const cellW = s / cols;
    const cellH = s / rows;
    const rand = makeSeededRand(777);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cellW + 7;
        const y = r * cellH + 9;
        const w = cellW - 14;
        const h = cellH - 18;
        const warm = rand() > 0.72;
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        if (warm) {
          grad.addColorStop(0, '#476885');
          grad.addColorStop(1, '#d8c39b');
        } else {
          grad.addColorStop(0, '#2c4660');
          grad.addColorStop(1, '#6489aa');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
      }
    }
  });
}

export function getCorrugatedMetalTexture(repeatX = 8, repeatY = 2) {
  return makeTexture(`corrugated-${repeatX}-${repeatY}`, 256, repeatX, repeatY, (ctx, s) => {
    ctx.fillStyle = '#dde3e8';
    ctx.fillRect(0, 0, s, s);
    const ribs = 16;
    const step = s / ribs;
    for (let i = 0; i < ribs; i++) {
      const grad = ctx.createLinearGradient(i * step, 0, (i + 1) * step, 0);
      grad.addColorStop(0, '#cfd7de');
      grad.addColorStop(0.35, '#eef2f5');
      grad.addColorStop(0.7, '#d4dce3');
      grad.addColorStop(1, '#c3cdd6');
      ctx.fillStyle = grad;
      ctx.fillRect(i * step, 0, step, s);
    }
    // Horizontal panel joint seam
    ctx.fillStyle = 'rgba(51, 65, 85, 0.16)';
    ctx.fillRect(0, s * 0.5, s, 2);
  });
}

export function getCorrugatedBumpTexture(repeatX = 8, repeatY = 2) {
  return makeTexture(
    `corrugated-bump-${repeatX}-${repeatY}`,
    128,
    repeatX,
    repeatY,
    (ctx, s) => {
      ctx.fillStyle = 'rgb(128,128,128)';
      ctx.fillRect(0, 0, s, s);
      const ribs = 16;
      const step = s / ribs;
      for (let i = 0; i < ribs; i++) {
        ctx.fillStyle = 'rgb(215,215,215)';
        ctx.fillRect(i * step, 0, step * 0.45, s);
        ctx.fillStyle = 'rgb(75,75,75)';
        ctx.fillRect(i * step + step * 0.5, 0, step * 0.45, s);
      }
    },
    THREE.NoColorSpace,
  );
}

export function getSkyDomeTexture() {
  return makeTexture('skydome-gradient', 128, 1, 1, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0.0, '#78a5d1');
    grad.addColorStop(0.28, '#a7c6e4');
    grad.addColorStop(0.48, '#dbe6f0');
    grad.addColorStop(0.54, '#e4ebf1');
    grad.addColorStop(1.0, '#ced8e1');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
  });
}
