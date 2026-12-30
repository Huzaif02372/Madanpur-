import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import {
  CardRenderState,
  ensureFontsLoaded,
  getThemeOverlayStyle,
  loadImage,
  LoadedCardAssets,
  MASTER_H,
  MASTER_W,
  renderCardToCanvas,
} from './cardRenderer';

// 16:9 mobile-friendly animated GIF spec (exact 6.00-second seamless loop)
export const GIF_WIDTH = 960;
export const GIF_HEIGHT = 540;
export const GIF_FRAME_COUNT = 50;
export const GIF_FRAME_DELAY_MS = 120; // 12 centiseconds exact -> 50 * 120ms = 6.00s

// Exact hanging light bulb coordinates measured from the 2688x1512 master card
const HANGING_BULBS: Array<[number, number]> = [
  [1170, 96],
  [1230, 120],
  [1294, 135],
  [1353, 141],
  [1411, 142],
  [1470, 139],
  [1531, 131],
  [1594, 115],
  [1655, 92],
  [1715, 68],
  [1772, 35],
  [2067, 37],
  [2123, 69],
  [2182, 95],
  [2240, 118],
  [2298, 136],
  [2355, 148],
  [2412, 158],
  [2468, 165],
  [2538, 167],
  [2600, 165],
  [2661, 152],
];

// Exact golden 4-point star sparkle positions (outside face, name plate, and role ribbon)
const TWINKLE_STARS: Array<{ x: number; y: number; size: number; phase: number; freq: number }> = [
  { x: 244, y: 470, size: 32, phase: 0.08, freq: 2 },
  { x: 285, y: 721, size: 42, phase: 0.42, freq: 2 },
  { x: 284, y: 1023, size: 28, phase: 0.71, freq: 3 },
  { x: 1195, y: 729, size: 44, phase: 0.19, freq: 2 },
  { x: 1207, y: 412, size: 38, phase: 0.56, freq: 2 },
  { x: 1792, y: 199, size: 62, phase: 0.31, freq: 2 },
  { x: 1645, y: 227, size: 26, phase: 0.84, freq: 3 },
  { x: 2217, y: 215, size: 24, phase: 0.14, freq: 3 },
  { x: 1449, y: 495, size: 22, phase: 0.63, freq: 2 },
  { x: 2438, y: 495, size: 24, phase: 0.92, freq: 2 },
];

// Seamless periodic fireworks in open sky zones (zero overlap with face, name, or ribbon)
const FIREWORK_BURSTS: Array<{
  x: number;
  y: number;
  maxRadius: number;
  rays: number;
  startPhase: number;
  duration: number;
  coreColor: string;
  sparkColor: string;
}> = [
  {
    x: 1281,
    y: 254,
    maxRadius: 118,
    rays: 18,
    startPhase: 0.0,
    duration: 0.46,
    coreColor: '#fff6c8',
    sparkColor: '#ffcb4d',
  },
  {
    x: 2051,
    y: 177,
    maxRadius: 148,
    rays: 22,
    startPhase: 0.24,
    duration: 0.48,
    coreColor: '#fffbe0',
    sparkColor: '#ffd45e',
  },
  {
    x: 2556,
    y: 284,
    maxRadius: 108,
    rays: 16,
    startPhase: 0.48,
    duration: 0.44,
    coreColor: '#fff2be',
    sparkColor: '#ffbc42',
  },
  {
    x: 230,
    y: 310,
    maxRadius: 115,
    rays: 16,
    startPhase: 0.66,
    duration: 0.42,
    coreColor: '#fff5c4',
    sparkColor: '#f8be4a',
  },
  {
    x: 2385,
    y: 295,
    maxRadius: 96,
    rays: 14,
    startPhase: 0.80,
    duration: 0.38,
    coreColor: '#fff7d2',
    sparkColor: '#ffdf75',
  },
  {
    x: 1525,
    y: 220,
    maxRadius: 92,
    rays: 14,
    startPhase: 0.12,
    duration: 0.40,
    coreColor: '#fff8d8',
    sparkColor: '#ffc857',
  },
];

// Deterministic celebration particles floating cleanly in outer margins & around mascot
interface CelebrationParticle {
  baseX: number;
  baseY: number;
  driftX: number;
  driftY: number;
  radius: number;
  phase: number;
  freq: number;
  color: string;
  kind: 'dot' | 'diamond';
}

function buildParticles(): CelebrationParticle[] {
  let seed = 202701;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const colors = ['#ffe999', '#ffd059', '#ff9e5e', '#f7f0d4', '#ff7aa8'];
  const list: CelebrationParticle[] = [];

  // Zone A: Left dark sky / margin (x=60..280, y=240..1180)
  for (let i = 0; i < 16; i++) {
    list.push({
      baseX: 60 + rnd() * 210,
      baseY: 260 + rnd() * 880,
      driftX: (rnd() - 0.5) * 44,
      driftY: -(45 + rnd() * 95),
      radius: 4 + rnd() * 7,
      phase: rnd(),
      freq: rnd() < 0.5 ? 1 : 2,
      color: colors[Math.floor(rnd() * colors.length)],
      kind: rnd() < 0.35 ? 'diamond' : 'dot',
    });
  }

  // Zone B: Upper sky above heading (x=1140..2630, y=70..330)
  for (let i = 0; i < 20; i++) {
    list.push({
      baseX: 1140 + rnd() * 1490,
      baseY: 80 + rnd() * 250,
      driftX: (rnd() - 0.5) * 52,
      driftY: -(28 + rnd() * 54),
      radius: 4 + rnd() * 6.5,
      phase: rnd(),
      freq: rnd() < 0.5 ? 1 : 2,
      color: colors[Math.floor(rnd() * colors.length)],
      kind: rnd() < 0.4 ? 'diamond' : 'dot',
    });
  }

  // Zone C: Celebrating mascot confetti zone (bottom-right x=2110..2640, y=890..1360)
  for (let i = 0; i < 16; i++) {
    list.push({
      baseX: 2110 + rnd() * 520,
      baseY: 900 + rnd() * 430,
      driftX: (rnd() - 0.5) * 56,
      driftY: -(36 + rnd() * 72),
      radius: 4.5 + rnd() * 7.5,
      phase: rnd(),
      freq: 1,
      color: colors[Math.floor(rnd() * colors.length)],
      kind: rnd() < 0.55 ? 'diamond' : 'dot',
    });
  }

  // Zone D: Subtle bottom open dark space below waveform & right of skyline (x=1080..2040, y=1180..1450)
  for (let i = 0; i < 12; i++) {
    list.push({
      baseX: 1100 + rnd() * 920,
      baseY: 1200 + rnd() * 230,
      driftX: (rnd() - 0.5) * 40,
      driftY: -(34 + rnd() * 66),
      radius: 3.5 + rnd() * 6,
      phase: rnd(),
      freq: 1,
      color: colors[Math.floor(rnd() * colors.length)],
      kind: rnd() < 0.35 ? 'diamond' : 'dot',
    });
  }

  return list;
}

const PARTICLES = buildParticles();

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number
) {
  if (alpha <= 0.02 || radius <= 0.5) return;
  const inner = radius * 0.22;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - radius);
  ctx.quadraticCurveTo(x + inner * 0.4, y - inner * 0.4, x + radius, y);
  ctx.quadraticCurveTo(x + inner * 0.4, y + inner * 0.4, x, y + radius);
  ctx.quadraticCurveTo(x - inner * 0.4, y + inner * 0.4, x - radius, y);
  ctx.quadraticCurveTo(x - inner * 0.4, y - inner * 0.4, x, y - radius);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFireworkBurst(
  ctx: CanvasRenderingContext2D,
  fw: (typeof FIREWORK_BURSTS)[number],
  normPhase: number
) {
  // Cyclic wrapped local time in [0, 1) so loops are 100% seamless
  const rel = ((normPhase - fw.startPhase) % 1 + 1) % 1;
  if (rel > fw.duration) return;

  const u = rel / fw.duration; // 0..1 inside burst life
  // Fast crisp launch expansion, smooth lingering fade
  const easeOut = 1 - Math.pow(1 - u, 2.7);
  const fade = u < 0.14 ? u / 0.14 : Math.pow(1 - (u - 0.14) / 0.86, 1.55);
  const outerR = fw.maxRadius * easeOut;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Soft golden core flash at the burst center
  const glowR = fw.maxRadius * (0.42 + easeOut * 0.45);
  const coreGrad = ctx.createRadialGradient(fw.x, fw.y, 0, fw.x, fw.y, glowR);
  coreGrad.addColorStop(0, `rgba(255, 246, 198, ${(0.72 * fade).toFixed(3)})`);
  coreGrad.addColorStop(0.4, `rgba(255, 196, 72, ${(0.32 * fade).toFixed(3)})`);
  coreGrad.addColorStop(1, 'rgba(255, 170, 38, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(fw.x, fw.y, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Radiating spark trails
  ctx.lineCap = 'round';
  for (let i = 0; i < fw.rays; i++) {
    const angle = (i / fw.rays) * Math.PI * 2 + (i % 2 === 0 ? 0.08 : -0.05);
    const lenFactor = i % 2 === 0 ? 1.0 : 0.72;
    const gravityDrop = u * u * 26;
    const rStart = outerR * lenFactor * 0.28;
    const rEnd = outerR * lenFactor;
    const sx = fw.x + Math.cos(angle) * rStart;
    const sy = fw.y + Math.sin(angle) * rStart + gravityDrop * 0.25;
    const ex = fw.x + Math.cos(angle) * rEnd;
    const ey = fw.y + Math.sin(angle) * rEnd + gravityDrop;

    ctx.strokeStyle = i % 3 === 0 ? fw.coreColor : fw.sparkColor;
    ctx.globalAlpha = 0.88 * fade;
    ctx.lineWidth = i % 2 === 0 ? 4.5 : 3.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Glowing spark tip
    ctx.fillStyle = '#fffce0';
    ctx.globalAlpha = 0.95 * fade;
    ctx.beginPath();
    ctx.arc(ex, ey, i % 2 === 0 ? 5.2 : 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Secondary micro ring of glints mid-burst
  if (u > 0.16 && u < 0.88) {
    const subFade = Math.sin(((u - 0.16) / 0.72) * Math.PI);
    for (let j = 0; j < 10; j++) {
      const a = (j / 10) * Math.PI * 2 + 0.31;
      const rr = outerR * 0.56;
      const gx = fw.x + Math.cos(a) * rr;
      const gy = fw.y + Math.sin(a) * rr + u * u * 16;
      ctx.fillStyle = '#fff7cc';
      ctx.globalAlpha = 0.75 * subFade;
      ctx.beginPath();
      ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

export function drawFestiveOverlay(
  ctx: CanvasRenderingContext2D,
  normPhase: number,
  outputWidth: number,
  outputHeight: number
) {
  ctx.save();
  ctx.scale(outputWidth / MASTER_W, outputHeight / MASTER_H);

  // 1. Golden hanging string lights — smooth sequential twinkle wave
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  HANGING_BULBS.forEach(([bx, by], idx) => {
    const wave =
      0.5 + 0.5 * Math.sin((normPhase * 2 + idx * 0.13) * Math.PI * 2);
    const pulse = 0.28 + 0.72 * Math.pow(wave, 1.5);
    const r = 34 + pulse * 40;
    const grad = ctx.createRadialGradient(bx, by, 2, bx, by, r);
    grad.addColorStop(0, `rgba(255, 246, 198, ${(0.72 * pulse).toFixed(3)})`);
    grad.addColorStop(0.35, `rgba(255, 202, 82, ${(0.38 * pulse).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 174, 48, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // 2. Fireworks bursts timed smoothly around the 6-second loop
  for (const fw of FIREWORK_BURSTS) {
    drawFireworkBurst(ctx, fw, normPhase);
  }

  // 3. Glowing golden star sparkles twinkling harmoniously
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const st of TWINKLE_STARS) {
    const w = 0.5 + 0.5 * Math.sin((normPhase * st.freq + st.phase) * Math.PI * 2);
    const flare = Math.pow(w, 2.1);
    if (flare < 0.08) continue;

    const haloR = st.size * (1.2 + flare * 0.9);
    const grad = ctx.createRadialGradient(st.x, st.y, 1, st.x, st.y, haloR);
    grad.addColorStop(0, `rgba(255, 250, 214, ${(0.65 * flare).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(255, 210, 92, ${(0.28 * flare).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 192, 62, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(st.x, st.y, haloR, 0, Math.PI * 2);
    ctx.fill();

    drawFourPointStar(ctx, st.x, st.y, st.size * (0.65 + flare * 0.72), '#fff8d4', 0.85 * flare);
  }
  ctx.restore();

  // 4. Rising celebration particles & bokeh glints strictly outside face/name/ribbon
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of PARTICLES) {
    const life = (normPhase * p.freq + p.phase) % 1;
    const alpha = Math.sin(life * Math.PI);
    if (alpha <= 0.05) continue;
    const x = p.baseX + Math.sin(life * Math.PI * 2) * p.driftX * 0.5;
    const y = p.baseY + life * p.driftY;
    const size = p.radius * (0.7 + 0.5 * alpha);

    if (p.kind === 'diamond') {
      drawFourPointStar(ctx, x, y, size * 1.9, p.color, 0.72 * alpha);
    } else {
      ctx.globalAlpha = 0.72 * alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 5. Subtle golden pulse on bottom-left skyline infinity logo & heading accent lines
  const ambientPulse = 0.5 + 0.5 * Math.sin(normPhase * Math.PI * 2);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const crestGlow = ctx.createRadialGradient(408, 1412, 8, 408, 1412, 130);
  crestGlow.addColorStop(0, `rgba(255, 224, 132, ${(0.18 + 0.24 * ambientPulse).toFixed(3)})`);
  crestGlow.addColorStop(1, 'rgba(255, 194, 62, 0)');
  ctx.fillStyle = crestGlow;
  ctx.beginPath();
  ctx.arc(408, 1412, 130, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

// Exact pixel-verified articulated mascot rig bounds & joint pivots in 2688x1512 master space.
// Clipped strictly inside the bottom-right outer gold borders (x <= 2632, y <= 1456).
const MASCOT_CLIP = { x: 2120, y: 975, w: 512, h: 481 };

const MASCOT_PARTS = {
  leftArm: { x: 2207, y: 1121, w: 129, h: 192, pivotX: 2309, pivotY: 1283 },
  rightArm: { x: 2464, y: 1148, w: 134, h: 158, pivotX: 2490, pivotY: 1275 },
  torso: { x: 2248, y: 1211, w: 257, h: 245, anchorX: 2368, anchorY: 1456 },
  head: { x: 2280, y: 1029, w: 265, h: 236, pivotX: 2391, pivotY: 1251 },
} as const;

interface MascotRigAssets {
  bgPatch: HTMLImageElement;
  leftArm: HTMLImageElement;
  rightArm: HTMLImageElement;
  torso: HTMLImageElement;
  head: HTMLImageElement;
}

let cachedMascotRigPromise: Promise<MascotRigAssets | null> | null = null;

function loadMascotRig(): Promise<MascotRigAssets | null> {
  if (!cachedMascotRigPromise) {
    cachedMascotRigPromise = Promise.all([
      loadImage('/assets/mascot-rig/bg-patch.png'),
      loadImage('/assets/mascot-rig/left-arm.png'),
      loadImage('/assets/mascot-rig/right-arm.png'),
      loadImage('/assets/mascot-rig/torso.png'),
      loadImage('/assets/mascot-rig/head.png'),
    ]).then(([bgPatch, leftArm, rightArm, torso, head]) => {
      if (!bgPatch || !leftArm || !rightArm || !torso || !head) {
        return null;
      }
      return { bgPatch, leftArm, rightArm, torso, head };
    });
  }
  return cachedMascotRigPromise;
}

/**
 * Applies exact card theme color grading (filter + optional radial wash tint)
 * onto an offscreen canvas so the animated mascot & background patch seamlessly
 * match every selected New Year theme while leaving golden-celebration untouched.
 */
function tintRigCanvas(
  img: HTMLImageElement,
  filter: string,
  wash?: [string, string, number]
): HTMLCanvasElement | HTMLImageElement {
  if ((!filter || filter === 'none') && !wash) {
    return img;
  }
  const off = document.createElement('canvas');
  off.width = img.naturalWidth || img.width;
  off.height = img.naturalHeight || img.height;
  const octx = off.getContext('2d');
  if (!octx) return img;

  if (filter && filter !== 'none') {
    octx.filter = filter;
  }
  octx.drawImage(img, 0, 0, off.width, off.height);
  octx.filter = 'none';

  if (wash) {
    const [topColor, bottomColor, alpha] = wash;
    octx.save();
    octx.globalCompositeOperation = 'source-atop';
    const grad = octx.createLinearGradient(0, 0, 0, off.height);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, bottomColor);
    octx.globalAlpha = alpha;
    octx.fillStyle = grad;
    octx.fillRect(0, 0, off.width, off.height);
    octx.restore();
  }
  return off;
}

interface ThemedMascotRig {
  bgPatch: HTMLCanvasElement | HTMLImageElement;
  leftArm: HTMLCanvasElement | HTMLImageElement;
  rightArm: HTMLCanvasElement | HTMLImageElement;
  torso: HTMLCanvasElement | HTMLImageElement;
  head: HTMLCanvasElement | HTMLImageElement;
}

export function drawAnimatedMascot(
  ctx: CanvasRenderingContext2D,
  normPhase: number,
  rig: ThemedMascotRig,
  outputWidth: number,
  outputHeight: number
) {
  const TAU = Math.PI * 2;
  const { leftArm, rightArm, torso, head } = MASCOT_PARTS;

  // Exact periodic 6.00-second choreography (all frequencies are integers -> 100% seamless loop!)
  // 1. Gentle joyful bounce: 4 upbeat hops across the 6s loop with airy crest & cushioned landing
  const hopWave = Math.abs(Math.sin(normPhase * 2 * TAU)); // 0 -> 1 -> 0 four times per loop
  const bounceLift = Math.pow(hopWave, 0.85) * 14; // gentle natural upward lift in native 2688x1512 px
  const scaleY = 0.986 + hopWave * 0.036; // subtle joyful stretch at apex, squash at landing
  const scaleX = 1 / Math.sqrt(scaleY);

  // 2. Gentle living body sway (rocking happily side-to-side)
  const bodySwayDeg = Math.sin(normPhase * 2 * TAU) * 2.4;
  const bodySwayX = Math.sin(normPhase * 2 * TAU) * 4.5;

  // 3. Left arm (cheerful hand wave — distinct energetic double-wave flourish!)
  // Pivots around left shoulder tucked cleanly behind the jacket torso.
  const waveBase = Math.sin(normPhase * 4 * TAU - 0.35);
  const waveBurst = 0.65 + 0.35 * Math.sin(normPhase * TAU);
  const leftArmDeg = -2 + waveBase * (12 * waveBurst + 3);

  // 4. Right arm (joyful celebration fist pump synced to bounce!)
  const pumpWave = Math.sin(normPhase * 2 * TAU + 0.55);
  const rightArmDeg = -3 + pumpWave * 9.5;

  // 5. Subtle happy head nod & playful tilt (slightly delayed behind body for organic life)
  const headNodY = Math.sin((normPhase * 4 - 0.14) * TAU) * 4.2;
  const headTiltDeg = Math.sin((normPhase * 2 - 0.12) * TAU) * 5.0;

  // 6. Joyful New Year cheer peak intensity (aura & sparkle glints around raised hands)
  const cheerPulse = 0.35 + 0.65 * Math.pow(hopWave, 1.35);

  ctx.save();
  ctx.scale(outputWidth / MASTER_W, outputHeight / MASTER_H);

  // Hard clip inside bottom-right inner canvas area so outer gold border is NEVER touched
  ctx.beginPath();
  ctx.rect(MASCOT_CLIP.x, MASCOT_CLIP.y, MASCOT_CLIP.w, MASCOT_CLIP.h);
  ctx.clip();

  // Warm golden celebration halo softly glowing behind the mascot on cheer peaks
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const auraCx = 2384 + bodySwayX;
  const auraCy = 1230 - bounceLift * 0.6;
  const auraR = 230 + cheerPulse * 55;
  const auraGrad = ctx.createRadialGradient(auraCx, auraCy, 18, auraCx, auraCy, auraR);
  auraGrad.addColorStop(0, `rgba(255, 226, 128, ${(0.22 * cheerPulse).toFixed(3)})`);
  auraGrad.addColorStop(0.55, `rgba(255, 190, 68, ${(0.1 * cheerPulse).toFixed(3)})`);
  auraGrad.addColorStop(1, 'rgba(255, 174, 48, 0)');
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(auraCx, auraCy, auraR, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Root body transform anchored at bottom-center waist so bounce/sway feels natural & grounded
  ctx.save();
  ctx.translate(torso.anchorX + bodySwayX, torso.anchorY - bounceLift);
  ctx.rotate((bodySwayDeg * Math.PI) / 180);
  ctx.scale(scaleX, scaleY);
  ctx.translate(-torso.anchorX, -torso.anchorY);

  // Seamless lower-pants extension with matching cartoon black side outlines so hops NEVER show a cut edge
  ctx.fillStyle = '#1f2330';
  ctx.strokeStyle = '#070709';
  ctx.lineWidth = 6.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(2279, 1446);
  ctx.lineTo(2462, 1446);
  ctx.lineTo(2456, 1498);
  ctx.lineTo(2270, 1498);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2279, 1446);
  ctx.lineTo(2270, 1498);
  ctx.moveTo(2462, 1446);
  ctx.lineTo(2456, 1498);
  ctx.stroke();

  // Layer A: Left arm (drawn BEHIND torso so inner shoulder pivot tucks cleanly inside jacket)
  ctx.save();
  ctx.translate(leftArm.pivotX, leftArm.pivotY);
  ctx.rotate((leftArmDeg * Math.PI) / 180);
  ctx.translate(-leftArm.pivotX, -leftArm.pivotY);
  ctx.drawImage(rig.leftArm, leftArm.x, leftArm.y, leftArm.w, leftArm.h);
  ctx.restore();

  // Layer B: Right arm (drawn BEHIND torso so inner shoulder pivot tucks cleanly inside jacket)
  ctx.save();
  ctx.translate(rightArm.pivotX, rightArm.pivotY);
  ctx.rotate((rightArmDeg * Math.PI) / 180);
  ctx.translate(-rightArm.pivotX, -rightArm.pivotY);
  ctx.drawImage(rig.rightArm, rightArm.x, rightArm.y, rightArm.w, rightArm.h);
  ctx.restore();

  // Layer C: Torso (jacket, collar, shirt, pants)
  ctx.drawImage(rig.torso, torso.x, torso.y, torso.w, torso.h);

  // Layer D: Head (VR headset, infinity mark, smiling mouth) with delayed joyful tilt/nod
  ctx.save();
  ctx.translate(head.pivotX, head.pivotY + headNodY);
  ctx.rotate((headTiltDeg * Math.PI) / 180);
  ctx.translate(-head.pivotX, -head.pivotY);
  ctx.drawImage(rig.head, head.x, head.y, head.w, head.h);
  ctx.restore();

  // Subtle celebratory sparkle glints near both raised fists on peak cheer moments
  const leftSparkleAlpha = Math.max(0, Math.sin(normPhase * 4 * TAU - 0.1)) * 0.85;
  if (leftSparkleAlpha > 0.12) {
    drawFourPointStar(
      ctx,
      2212 + Math.sin(normPhase * 4 * TAU) * 14,
      1112 - bounceLift * 0.25,
      18 + leftSparkleAlpha * 14,
      '#fff5b8',
      leftSparkleAlpha
    );
    drawFourPointStar(
      ctx,
      2258,
      1088,
      10 + leftSparkleAlpha * 8,
      '#ffd35c',
      leftSparkleAlpha * 0.85
    );
  }

  const rightSparkleAlpha = Math.max(0, Math.sin(normPhase * 2 * TAU + 0.9)) * 0.9;
  if (rightSparkleAlpha > 0.12) {
    drawFourPointStar(
      ctx,
      2598,
      1136 - bounceLift * 0.2,
      16 + rightSparkleAlpha * 14,
      '#fff6c4',
      rightSparkleAlpha
    );
    drawFourPointStar(
      ctx,
      2554,
      1104,
      9 + rightSparkleAlpha * 7,
      '#ff9ebc',
      rightSparkleAlpha * 0.85
    );
  }

  ctx.restore(); // end root body transform
  ctx.restore(); // end clip + scale
}

export async function generateAnimatedCardGif(
  state: CardRenderState,
  assets: LoadedCardAssets,
  onProgress?: (progress: number) => void
): Promise<Blob> {
  await ensureFontsLoaded();

  const mascotRigRaw = await loadMascotRig();
  const themeStyle = getThemeOverlayStyle(state.theme.id);
  const mascotRig: ThemedMascotRig | null = mascotRigRaw
    ? {
        bgPatch: tintRigCanvas(mascotRigRaw.bgPatch, themeStyle.filter, themeStyle.wash),
        leftArm: tintRigCanvas(mascotRigRaw.leftArm, themeStyle.filter, themeStyle.wash),
        rightArm: tintRigCanvas(mascotRigRaw.rightArm, themeStyle.filter, themeStyle.wash),
        torso: tintRigCanvas(mascotRigRaw.torso, themeStyle.filter, themeStyle.wash),
        head: tintRigCanvas(mascotRigRaw.head, themeStyle.filter, themeStyle.wash),
      }
    : null;

  // Render the exact base card ONCE (preserves photo, name, role ribbon, theme, and approved design)
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = GIF_WIDTH;
  baseCanvas.height = GIF_HEIGHT;
  renderCardToCanvas(baseCanvas, state, assets, GIF_WIDTH, GIF_HEIGHT);

  // Replace ONLY the static bottom-right mascot region on baseCanvas with the clean
  // inpainted background patch so the articulated mascot can animate smoothly on top.
  if (mascotRig) {
    const bctx = baseCanvas.getContext('2d');
    if (bctx) {
      bctx.save();
      bctx.scale(GIF_WIDTH / MASTER_W, GIF_HEIGHT / MASTER_H);
      bctx.drawImage(
        mascotRig.bgPatch,
        MASCOT_CLIP.x,
        MASCOT_CLIP.y,
        MASCOT_CLIP.w,
        MASCOT_CLIP.h
      );
      bctx.restore();
    }
  }

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = GIF_WIDTH;
  frameCanvas.height = GIF_HEIGHT;
  const fctx = frameCanvas.getContext('2d', { willReadFrequently: true });
  if (!fctx) {
    throw new Error('Could not initialize canvas for GIF export.');
  }

  onProgress?.(0.04);

  // Build one consistent high-quality 256-color palette combining the base card,
  // animated mascot celebration peak, AND firework/light glow tones so static areas NEVER flicker.
  fctx.clearRect(0, 0, GIF_WIDTH, GIF_HEIGHT);
  fctx.drawImage(baseCanvas, 0, 0);
  if (mascotRig) {
    drawAnimatedMascot(fctx, 0.25, mascotRig, GIF_WIDTH, GIF_HEIGHT);
  }
  drawFestiveOverlay(fctx, 0.28, GIF_WIDTH, GIF_HEIGHT);
  const sampleData = fctx.getImageData(0, 0, GIF_WIDTH, GIF_HEIGHT).data;

  // Subsample evenly for blazing-fast quantization on mobile while preserving full color fidelity
  const stride = 2; // sample every 2nd pixel (259k samples instead of 518k)
  const sampleLen = Math.ceil(sampleData.length / 4 / stride);
  const sampleRgba = new Uint8Array(sampleLen * 4);
  for (let s = 0, dst = 0; s < sampleData.length && dst < sampleRgba.length; s += 4 * stride, dst += 4) {
    sampleRgba[dst] = sampleData[s];
    sampleRgba[dst + 1] = sampleData[s + 1];
    sampleRgba[dst + 2] = sampleData[s + 2];
    sampleRgba[dst + 3] = 255;
  }
  const sharedPalette = quantize(sampleRgba, 256, { format: 'rgb565' });

  const gif = GIFEncoder();

  for (let i = 0; i < GIF_FRAME_COUNT; i++) {
    const normPhase = i / GIF_FRAME_COUNT;
    fctx.clearRect(0, 0, GIF_WIDTH, GIF_HEIGHT);
    fctx.drawImage(baseCanvas, 0, 0);
    if (mascotRig) {
      drawAnimatedMascot(fctx, normPhase, mascotRig, GIF_WIDTH, GIF_HEIGHT);
    }
    drawFestiveOverlay(fctx, normPhase, GIF_WIDTH, GIF_HEIGHT);

    const frameRgba = fctx.getImageData(0, 0, GIF_WIDTH, GIF_HEIGHT).data;
    const indexed = applyPalette(frameRgba, sharedPalette, 'rgb565');

    gif.writeFrame(indexed, GIF_WIDTH, GIF_HEIGHT, {
      palette: i === 0 ? sharedPalette : undefined,
      delay: GIF_FRAME_DELAY_MS,
      repeat: i === 0 ? 0 : undefined, // 0 = loop infinitely (NETSCAPE2.0)
    });

    onProgress?.(0.08 + ((i + 1) / GIF_FRAME_COUNT) * 0.88);

    // Yield periodically so mobile & desktop UIs stay responsive and progress updates smoothly
    if (i % 2 === 1) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
  }

  gif.finish();
  onProgress?.(1);

  const bytes = gif.bytes();
  // Create a clean ArrayBuffer slice for universal iOS/Android/Desktop Blob compatibility
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'image/gif' });
}
