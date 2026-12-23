import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TreeTextureSet {
  pineBoughOuter: THREE.CanvasTexture;
  pineBoughInner: THREE.CanvasTexture;
  barkColor: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  snowColor: THREE.CanvasTexture;
  snowBump: THREE.CanvasTexture;
  warmGlow: THREE.CanvasTexture;
  redGlow: THREE.CanvasTexture;
  starHalo: THREE.CanvasTexture;
  starRays: THREE.CanvasTexture;
  snowflake: THREE.CanvasTexture;
  heart: THREE.CanvasTexture;
  sparkle: THREE.CanvasTexture;
  floorLightPool: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Draws a feathery, realistic evergreen pine/spruce bough spray on a transparent canvas.
 * Base stem attaches at UV (0.5, 0.04) and extends to tip at (0.5, 0.96).
 */
function createPineBoughTexture(
  variant: 'outer' | 'inner',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(variant === 'outer' ? 104729 : 81913);
  const cx = size * 0.5;
  const startY = size * 0.96; // bottom of canvas = base of branch (UV v=0)
  const endY = size * 0.04;   // top of canvas = tip of branch (UV v=1)

  const drawNeedleCluster = (
    x: number,
    y: number,
    angle: number,
    length: number,
    count: number,
    spread: number,
    brightBoost: number,
    allowFrost: boolean
  ) => {
    for (let i = 0; i < count; i++) {
      const f = i / Math.max(1, count - 1);
      const side = i % 2 === 0 ? 1 : -1;
      const dist = f * length * 0.92;
      const bx = x + Math.cos(angle) * dist;
      const by = y + Math.sin(angle) * dist;
      const tipFactor = Math.pow(f, 0.78);

      const nAngle =
        angle + side * (spread * (0.42 + rand() * 0.48) * (1 - tipFactor * 0.34));
      const nLen =
        (variant === 'outer' ? 24 : 30) *
        (0.62 + rand() * 0.54) *
        (1.0 - tipFactor * 0.3);

      // Deep realistic Nordmann fir / spruce palette (dark mossy core -> lush evergreen tips)
      const baseShade = (variant === 'outer' ? 0.94 : 0.66) * brightBoost;
      const shade = baseShade * (0.48 + f * 0.54 + rand() * 0.16);
      const r = Math.min(255, Math.round(7 + shade * 20));
      const g = Math.min(255, Math.round(28 + shade * 58));
      const b = Math.min(255, Math.round(16 + shade * 28));

      const frostTip = allowFrost && f > 0.62 && rand() < 0.24;
      const rTip = frostTip
        ? Math.min(255, Math.round(156 + rand() * 44))
        : Math.min(255, Math.round(r + 14 + rand() * 14));
      const gTip = frostTip
        ? Math.min(255, Math.round(184 + rand() * 38))
        : Math.min(255, Math.round(g + 26 + rand() * 18));
      const bTip = frostTip
        ? Math.min(255, Math.round(178 + rand() * 38))
        : Math.min(255, Math.round(b + 12 + rand() * 10));

      const grad = ctx.createLinearGradient(
        bx,
        by,
        bx + Math.cos(nAngle) * nLen,
        by + Math.sin(nAngle) * nLen
      );
      grad.addColorStop(
        0,
        `rgba(${Math.max(3, r - 8)}, ${Math.max(12, g - 20)}, ${Math.max(6, b - 10)}, 0.98)`
      );
      grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, 0.96)`);
      grad.addColorStop(1, `rgba(${rTip}, ${gTip}, ${bTip}, ${frostTip ? 0.9 : 0.86})`);

      ctx.strokeStyle = grad;
      ctx.lineWidth = (variant === 'outer' ? 2.1 : 2.9) + rand() * 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      const curveX =
        bx + Math.cos(nAngle) * nLen * 0.52 + Math.cos(nAngle + side * 0.36) * 3.5;
      const curveY =
        by + Math.sin(nAngle) * nLen * 0.52 + Math.sin(nAngle + side * 0.36) * 3.5;
      ctx.quadraticCurveTo(
        curveX,
        curveY,
        bx + Math.cos(nAngle) * nLen,
        by + Math.sin(nAngle) * nLen
      );
      ctx.stroke();
    }
  };

  // Draw secondary lateral sub-branches from bottom to top
  const pairs = variant === 'outer' ? 16 : 12;
  for (let p = 0; p < pairs; p++) {
    const t = p / (pairs - 1);
    const py = startY + (endY - startY) * (0.04 + t * 0.86);
    const widthEnvelope = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.95);
    const subLen = (size * 0.13 + size * 0.35 * widthEnvelope) * (0.82 + rand() * 0.28);

    for (const side of [-1, 1]) {
      const jitterY = (rand() - 0.5) * 14;
      const baseAngle = -Math.PI * 0.5 + side * (0.68 + (1 - t) * 0.4 + (rand() - 0.5) * 0.18);
      const bright = 0.64 + t * 0.44 + rand() * 0.16;

      // Woody brown twig peeking subtly beneath needle tufts
      ctx.strokeStyle = 'rgba(46, 27, 14, 0.96)';
      ctx.lineWidth = Math.max(2, 6.2 * (1 - t * 0.62));
      ctx.beginPath();
      ctx.moveTo(cx, py + jitterY);
      ctx.lineTo(
        cx + Math.cos(baseAngle) * subLen * 0.9,
        py + jitterY + Math.sin(baseAngle) * subLen * 0.9
      );
      ctx.stroke();

      // Dense fanning individual pine needles
      drawNeedleCluster(
        cx,
        py + jitterY,
        baseAngle,
        subLen,
        Math.round(38 + widthEnvelope * 34),
        0.98,
        bright,
        variant === 'outer' && t > 0.28
      );

      // Tertiary lateral sprigs for organic layered feathery depth
      if (t < 0.84 && subLen > 88) {
        for (const subSide of [-1, 1]) {
          const st = 0.32 + rand() * 0.28;
          const sx = cx + Math.cos(baseAngle) * subLen * st;
          const sy = py + jitterY + Math.sin(baseAngle) * subLen * st;
          const sAngle = baseAngle + subSide * (0.45 + rand() * 0.22);
          drawNeedleCluster(
            sx,
            sy,
            sAngle,
            subLen * (0.34 + rand() * 0.18),
            20,
            0.88,
            bright * 1.05,
            variant === 'outer' && t > 0.42
          );
        }
      }
    }
  }

  // Central woody stem
  ctx.strokeStyle = 'rgba(48, 28, 14, 0.98)';
  ctx.lineWidth = 10.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, startY);
  ctx.lineTo(cx, endY + 22);
  ctx.stroke();

  // Dense central spine needles so center reads full and natural
  drawNeedleCluster(cx, startY - 12, -Math.PI * 0.5, startY - endY - 12, 132, 1.05, 0.92, false);

  // Feathered tip sprig
  drawNeedleCluster(cx, endY + 72, -Math.PI * 0.5, 70, 38, 0.72, 1.15, variant === 'outer');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

function createBarkTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  const rand = mulberry32(33921);

  // Deep weathered espresso-brown base inside bark crevices
  cCtx.fillStyle = '#251710';
  cCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#262626';
  bCtx.fillRect(0, 0, w, h);

  // Layered organic wavy bark plates (interlocking Nordmann fir / spruce ridges)
  for (let i = 0; i < 420; i++) {
    const startX = rand() * w;
    const startY = rand() * h;
    const segLen = 38 + rand() * 110;
    const width = 6 + rand() * 18;
    const tone = rand();

    let col: string;
    let bumpVal: number;
    if (tone < 0.24) {
      col = `rgba(34, 21, 14, ${0.65 + rand() * 0.3})`;
      bumpVal = Math.floor(32 + rand() * 35);
    } else if (tone < 0.62) {
      col = `rgba(74, 47, 31, ${0.55 + rand() * 0.35})`;
      bumpVal = Math.floor(115 + rand() * 50);
    } else if (tone < 0.9) {
      col = `rgba(104, 68, 44, ${0.42 + rand() * 0.34})`;
      bumpVal = Math.floor(175 + rand() * 45);
    } else {
      // Subtle weathered warm cinnamon rim highlight
      col = `rgba(128, 89, 58, ${0.32 + rand() * 0.28})`;
      bumpVal = Math.floor(210 + rand() * 35);
    }

    const drift1 = (rand() - 0.5) * 14;
    const drift2 = (rand() - 0.5) * 14;

    // Wrap horizontally and vertically so tiling seams never show
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const x0 = startX + ox;
        const y0 = startY + oy;
        if (x0 < -40 || x0 > w + 40 || y0 < -segLen || y0 > h + segLen) continue;

        cCtx.strokeStyle = col;
        cCtx.lineWidth = width;
        cCtx.lineCap = 'round';
        cCtx.beginPath();
        cCtx.moveTo(x0, y0);
        cCtx.bezierCurveTo(
          x0 + drift1,
          y0 + segLen * 0.33,
          x0 + drift2,
          y0 + segLen * 0.66,
          x0 + drift1 * 0.5,
          y0 + segLen
        );
        cCtx.stroke();

        bCtx.strokeStyle = `rgba(${bumpVal}, ${bumpVal}, ${bumpVal}, 0.68)`;
        bCtx.lineWidth = width * 0.88;
        bCtx.lineCap = 'round';
        bCtx.beginPath();
        bCtx.moveTo(x0, y0);
        bCtx.bezierCurveTo(
          x0 + drift1,
          y0 + segLen * 0.33,
          x0 + drift2,
          y0 + segLen * 0.66,
          x0 + drift1 * 0.5,
          y0 + segLen
        );
        bCtx.stroke();
      }
    }
  }

  // Fine dark vertical bark cracks carving sharp relief between plates
  for (let i = 0; i < 190; i++) {
    const startX = rand() * w;
    const startY = rand() * h;
    const segLen = 28 + rand() * 90;
    const drift = (rand() - 0.5) * 10;
    cCtx.strokeStyle = `rgba(18, 10, 6, ${0.55 + rand() * 0.35})`;
    cCtx.lineWidth = 1.2 + rand() * 2.4;
    cCtx.beginPath();
    cCtx.moveTo(startX, startY);
    cCtx.quadraticCurveTo(startX + drift, startY + segLen * 0.5, startX + drift * 0.4, startY + segLen);
    cCtx.stroke();

    bCtx.strokeStyle = 'rgba(10, 10, 10, 0.72)';
    bCtx.lineWidth = 1.6 + rand() * 2.2;
    bCtx.beginPath();
    bCtx.moveTo(startX, startY);
    bCtx.quadraticCurveTo(startX + drift, startY + segLen * 0.5, startX + drift * 0.4, startY + segLen);
    bCtx.stroke();
  }

  // Subtle weathered bark knots (old branch scars)
  for (let i = 0; i < 18; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const rx = 7 + rand() * 11;
    const ry = 4 + rand() * 6;
    const rot = (rand() - 0.5) * 0.35;

    cCtx.save();
    cCtx.translate(x, y);
    cCtx.rotate(rot);
    const knotGrad = cCtx.createRadialGradient(0, 0, 1, 0, 0, rx);
    knotGrad.addColorStop(0, 'rgba(20, 11, 7, 0.88)');
    knotGrad.addColorStop(0.55, 'rgba(62, 37, 22, 0.58)');
    knotGrad.addColorStop(1, 'rgba(110, 72, 46, 0)');
    cCtx.fillStyle = knotGrad;
    cCtx.beginPath();
    cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    cCtx.fill();
    cCtx.restore();

    bCtx.save();
    bCtx.translate(x, y);
    bCtx.rotate(rot);
    bCtx.fillStyle = 'rgba(18, 18, 18, 0.6)';
    bCtx.beginPath();
    bCtx.ellipse(0, 0, rx * 0.65, ry * 0.65, 0, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Very delicate pale sage-grey lichen flecks for lived-in forest realism
  for (let i = 0; i < 80; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 1.5 + rand() * 4.5;
    cCtx.fillStyle = `rgba(112, 118, 96, ${0.12 + rand() * 0.14})`;
    cCtx.beginPath();
    cCtx.ellipse(x, y, r * (0.8 + rand() * 0.6), r * 0.65, rand() * Math.PI, 0, Math.PI * 2);
    cCtx.fill();
  }

  const color = new THREE.CanvasTexture(colorCanvas);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(2, 3);
  color.anisotropy = maxAnisotropy;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 3);
  bump.anisotropy = maxAnisotropy;

  return { color, bump };
}

function createSnowTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const rand = mulberry32(90210);

  // Smooth cool twilight snow base
  const grad = cCtx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0, '#c6dde2');
  grad.addColorStop(0.32, '#9abac2');
  grad.addColorStop(0.68, '#4e747a');
  grad.addColorStop(1, '#1c3b40');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle snow drifts & fine ice glints
  for (let i = 0; i < 600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 24;
    const light = rand() > 0.5;
    cCtx.fillStyle = light
      ? `rgba(225, 240, 245, ${0.015 + rand() * 0.025})`
      : `rgba(25, 58, 66, ${0.015 + rand() * 0.025})`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    bCtx.fillStyle = light
      ? `rgba(200, 200, 200, ${0.03 + rand() * 0.04})`
      : `rgba(60, 60, 60, ${0.03 + rand() * 0.04})`;
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = 0.25 + rand() * 0.65;
    cCtx.fillStyle = `rgba(255, 255, 255, ${bright * 0.14})`;
    cCtx.fillRect(x, y, 1.5, 1.5);
  }

  const color = new THREE.CanvasTexture(colorCanvas);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = maxAnisotropy;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = maxAnisotropy;

  return { color, bump };
}

function createRadialGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string,
  size = 128
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.18, midColor);
  grad.addColorStop(0.5, outerColor);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createHeartParticleTexture(size = 96): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.52;
  const s = size * 0.34;

  // Soft outer rose halo
  const halo = ctx.createRadialGradient(cx, cy - s * 0.08, 0, cx, cy - s * 0.08, size * 0.48);
  halo.addColorStop(0, 'rgba(255, 130, 165, 0.55)');
  halo.addColorStop(0.5, 'rgba(255, 78, 128, 0.18)');
  halo.addColorStop(1, 'rgba(255, 60, 110, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Smooth heart silhouette
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.92);
  ctx.bezierCurveTo(cx - s * 1.18, cy + s * 0.2, cx - s * 1.18, cy - s * 0.85, cx, cy - s * 0.3);
  ctx.bezierCurveTo(cx + s * 1.18, cy - s * 0.85, cx + s * 1.18, cy + s * 0.2, cx, cy + s * 0.92);
  ctx.closePath();

  const fill = ctx.createRadialGradient(cx - s * 0.2, cy - s * 0.32, s * 0.05, cx, cy, s * 1.1);
  fill.addColorStop(0, 'rgba(255, 240, 244, 0.98)');
  fill.addColorStop(0.45, 'rgba(255, 128, 164, 0.96)');
  fill.addColorStop(1, 'rgba(235, 58, 108, 0.92)');
  ctx.fillStyle = fill;
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createStarRaysTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Soft central bloom
  const center = ctx.createRadialGradient(half, half, 0, half, half, half * 0.72);
  center.addColorStop(0, 'rgba(255, 252, 224, 0.95)');
  center.addColorStop(0.22, 'rgba(255, 214, 92, 0.45)');
  center.addColorStop(0.55, 'rgba(255, 175, 42, 0.12)');
  center.addColorStop(1, 'rgba(255, 160, 20, 0)');
  ctx.fillStyle = center;
  ctx.fillRect(0, 0, size, size);

  // 8 subtle golden diffraction flares
  const drawRay = (angle: number, len: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, 'rgba(255, 220, 120, 0)');
    g.addColorStop(0.5, `rgba(255, 245, 200, ${alpha})`);
    g.addColorStop(1, 'rgba(255, 220, 120, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, width, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawRay(0, half * 0.95, 2.2, 0.55);
  drawRay(Math.PI * 0.5, half * 0.92, 2.2, 0.55);
  drawRay(Math.PI * 0.25, half * 0.65, 1.5, 0.28);
  drawRay(-Math.PI * 0.25, half * 0.65, 1.5, 0.28);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createFloorLightPoolTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const rand = mulberry32(4411);

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 206, 108, 0.58)');
  grad.addColorStop(0.32, 'rgba(255, 165, 58, 0.28)');
  grad.addColorStop(0.62, 'rgba(180, 90, 42, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle dappled red/gold caustic pools matching ornaments & fairy lights
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const d = size * (0.12 + rand() * 0.26);
    const rx = half + Math.cos(a) * d;
    const ry = half + Math.sin(a) * d;
    const rr = 14 + rand() * 24;
    const isRed = i % 3 === 0;
    const g = ctx.createRadialGradient(rx, ry, 0, rx, ry, rr);
    g.addColorStop(0, isRed ? 'rgba(255, 70, 50, 0.14)' : 'rgba(255, 224, 130, 0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx - rr, ry - rr, rr * 2, rr * 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createTreeTextures(maxAnisotropy: number): TreeTextureSet {
  const pineBoughOuter = createPineBoughTexture('outer', maxAnisotropy);
  const pineBoughInner = createPineBoughTexture('inner', maxAnisotropy);
  const bark = createBarkTextures(maxAnisotropy);
  const snow = createSnowTextures(maxAnisotropy);

  const warmGlow = createRadialGlowTexture(
    'rgba(255, 253, 232, 1.0)',
    'rgba(255, 206, 86, 0.65)',
    'rgba(255, 136, 20, 0.18)',
    128
  );
  const redGlow = createRadialGlowTexture(
    'rgba(255, 180, 140, 0.75)',
    'rgba(255, 68, 42, 0.28)',
    'rgba(180, 15, 15, 0.05)',
    128
  );
  const starHalo = createRadialGlowTexture(
    'rgba(255, 253, 220, 0.96)',
    'rgba(255, 204, 62, 0.50)',
    'rgba(255, 152, 18, 0.12)',
    256
  );
  const starRays = createStarRaysTexture(256);
  const snowflake = createRadialGlowTexture(
    'rgba(255, 255, 255, 0.95)',
    'rgba(220, 242, 248, 0.62)',
    'rgba(170, 215, 226, 0.16)',
    64
  );
  const heart = createHeartParticleTexture(96);
  const sparkle = createRadialGlowTexture(
    'rgba(255, 252, 224, 1.0)',
    'rgba(255, 214, 96, 0.75)',
    'rgba(255, 170, 40, 0.12)',
    64
  );
  const floorLightPool = createFloorLightPoolTexture(256);

  return {
    pineBoughOuter,
    pineBoughInner,
    barkColor: bark.color,
    barkBump: bark.bump,
    snowColor: snow.color,
    snowBump: snow.bump,
    warmGlow,
    redGlow,
    starHalo,
    starRays,
    snowflake,
    heart,
    sparkle,
    floorLightPool,
    dispose: () => {
      pineBoughOuter.dispose();
      pineBoughInner.dispose();
      bark.color.dispose();
      bark.bump.dispose();
      snow.color.dispose();
      snow.bump.dispose();
      warmGlow.dispose();
      redGlow.dispose();
      starHalo.dispose();
      starRays.dispose();
      snowflake.dispose();
      heart.dispose();
      sparkle.dispose();
      floorLightPool.dispose();
    },
  };
}
