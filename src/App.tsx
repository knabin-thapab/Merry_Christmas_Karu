/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import { ChristmasTreeScene } from './scene/ChristmasTreeScene';
import { HolidayMusicBox } from './scene/musicBox';

const HEART_NOTES: readonly string[] = [
  'Merry Christmas, my prettiest blessing! ❤️🎄',
  "Santa's best gift? You, Karu! 😘❤️",
  'Every Christmas feels special because I have you. 💗',
  'My favourite Christmas wish is always you. 🫶🏻',
  'Merry Christmas, princess! Keep that beautiful smile forever. 🎀❤️',
];

const STORY_LINES: ReadonlyArray<{ text: string; start: number; end: number }> = [
  { text: 'Maya, yo tree timro lagi…', start: 0.3, end: 2.55 },
  { text: 'Harek batti ma ek choti timlai samjheko xu', start: 2.7, end: 5.1 },
  { text: 'Ani tyo tara? Tyo ta timi nai hau ✨', start: 5.25, end: 8.1 },
];

const OPENING_STARS: ReadonlyArray<{
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
}> = [
  { left: '12%', top: '14%', size: 2.5, dur: '2.8s', delay: '0.2s' },
  { left: '26%', top: '22%', size: 1.8, dur: '3.6s', delay: '1.1s' },
  { left: '41%', top: '11%', size: 2.2, dur: '3.1s', delay: '0.6s' },
  { left: '58%', top: '18%', size: 1.6, dur: '2.5s', delay: '1.4s' },
  { left: '74%', top: '12%', size: 2.4, dur: '3.8s', delay: '0.4s' },
  { left: '88%', top: '24%', size: 1.9, dur: '2.9s', delay: '0.9s' },
  { left: '18%', top: '38%', size: 1.5, dur: '3.4s', delay: '1.7s' },
  { left: '82%', top: '42%', size: 2.1, dur: '3.2s', delay: '0.3s' },
  { left: '14%', top: '66%', size: 2.0, dur: '3.7s', delay: '1.3s' },
  { left: '86%', top: '70%', size: 1.7, dur: '2.6s', delay: '0.8s' },
  { left: '32%', top: '78%', size: 2.2, dur: '3.3s', delay: '1.5s' },
  { left: '68%', top: '82%', size: 1.9, dur: '3.0s', delay: '0.5s' },
];

const UNWRAP_SPARKS: ReadonlyArray<{
  sx: string;
  sy: string;
  sd: string;
  isHeart: boolean;
}> = [
  { sx: '-68px', sy: '-148px', sd: '40ms', isHeart: true },
  { sx: '-42px', sy: '-172px', sd: '110ms', isHeart: false },
  { sx: '-18px', sy: '-188px', sd: '60ms', isHeart: true },
  { sx: '4px', sy: '-196px', sd: '140ms', isHeart: false },
  { sx: '28px', sy: '-182px', sd: '90ms', isHeart: true },
  { sx: '56px', sy: '-154px', sd: '30ms', isHeart: false },
  { sx: '74px', sy: '-128px', sd: '160ms', isHeart: true },
  { sx: '-80px', sy: '-118px', sd: '150ms', isHeart: false },
  { sx: '-28px', sy: '-142px', sd: '200ms', isHeart: false },
  { sx: '16px', sy: '-148px', sd: '180ms', isHeart: true },
  { sx: '44px', sy: '-126px', sd: '220ms', isHeart: false },
  { sx: '-54px', sy: '-162px', sd: '250ms', isHeart: true },
];

const TOTAL_HEARTS = HEART_NOTES.length;

const BOW_PLANES = [0, 60, 120] as const;

function RealisticGiftBox({
  opening,
  onOpen,
}: {
  opening: boolean;
  onOpen: () => void;
}) {
  const cubeRef = useRef<HTMLDivElement | null>(null);
  const rotRef = useRef({ x: -19, y: -28 });
  const velRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    moved: false,
  });
  const rafRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const applyTransform = useCallback(() => {
    const el = cubeRef.current;
    if (!el) return;
    el.style.transform = `rotateX(${rotRef.current.x.toFixed(2)}deg) rotateY(${rotRef.current.y.toFixed(2)}deg)`;
  }, []);

  const stopInertia = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startInertia = useCallback(() => {
    stopInertia();
    let lastT = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;

      if (dragRef.current.active) {
        rafRef.current = null;
        return;
      }

      const vx = velRef.current.x;
      const vy = velRef.current.y;
      if (Math.abs(vx) < 0.08 && Math.abs(vy) < 0.08) {
        velRef.current.x = 0;
        velRef.current.y = 0;
        rafRef.current = null;
        return;
      }

      rotRef.current.y += vy * dt;
      rotRef.current.x = Math.max(-68, Math.min(18, rotRef.current.x + vx * dt));
      if (rotRef.current.x === -68 || rotRef.current.x === 18) {
        velRef.current.x = 0;
      }

      const damping = Math.pow(0.06, dt);
      velRef.current.x *= damping;
      velRef.current.y *= damping;
      applyTransform();

      rafRef.current = window.requestAnimationFrame(step);
    };

    rafRef.current = window.requestAnimationFrame(step);
  }, [applyTransform, stopInertia]);

  useEffect(() => {
    applyTransform();
    return () => {
      stopInertia();
    };
  }, [applyTransform, stopInertia]);

  useEffect(() => {
    if (opening) {
      stopInertia();
      velRef.current.x = 0;
      velRef.current.y = 0;
      dragRef.current.active = false;
      setDragging(false);
    }
  }, [opening, stopInertia]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (opening) return;
    stopInertia();
    velRef.current.x = 0;
    velRef.current.y = 0;
    const now = performance.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      moved: false,
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if capture is unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId || opening) return;

    const now = performance.now();
    const dt = Math.max(0.008, (now - d.lastTime) / 1000);
    const dx = e.clientX - d.lastX;
    const dy = e.clientY - d.lastY;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastTime = now;

    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 7) {
      d.moved = true;
    }

    // Dragging right spins Y right; dragging left spins Y left; vertical drag tilts smoothly
    const deltaY = dx * 0.62;
    const deltaX = -dy * 0.45;
    rotRef.current.y += deltaY;
    rotRef.current.x = Math.max(-68, Math.min(18, rotRef.current.x + deltaX));

    // Exponential smoothing for silky release momentum
    const instVy = Math.max(-420, Math.min(420, deltaY / dt));
    const instVx = Math.max(-240, Math.min(240, deltaX / dt));
    velRef.current.y = velRef.current.y * 0.45 + instVy * 0.55;
    velRef.current.x = velRef.current.x * 0.45 + instVx * 0.55;

    applyTransform();
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, allowOpen: boolean) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const wasMoved = d.moved;
    d.active = false;
    d.pointerId = null;
    setDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if release fails
    }

    if (opening) return;

    if (wasMoved) {
      // Stale pause before lift cancels momentum cleanly
      if (performance.now() - d.lastTime > 90) {
        velRef.current.x = 0;
        velRef.current.y = 0;
      } else {
        startInertia();
      }
    } else if (allowOpen) {
      onOpen();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (opening) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    } else if (e.key === 'ArrowLeft') {
      rotRef.current.y -= 18;
      applyTransform();
    } else if (e.key === 'ArrowRight') {
      rotRef.current.y += 18;
      applyTransform();
    } else if (e.key === 'ArrowUp') {
      rotRef.current.x = Math.max(-68, rotRef.current.x - 10);
      applyTransform();
    } else if (e.key === 'ArrowDown') {
      rotRef.current.x = Math.min(18, rotRef.current.x + 10);
      applyTransform();
    }
  };

  return (
    <div className="flex flex-col items-center">
      <div
        role="button"
        tabIndex={opening ? -1 : 0}
        aria-label="Gift box — drag to rotate or tap to open"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, true)}
        onPointerCancel={(e) => finishPointer(e, false)}
        onKeyDown={handleKeyDown}
        className={`gift-stage group relative flex h-56 w-56 touch-none select-none items-end justify-center border-0 bg-transparent pb-6 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200/80 sm:h-64 sm:w-64 sm:pb-7 ${
          opening ? 'pointer-events-none cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Warm ambient glow radiating behind the velvet gift */}
        <div
          aria-hidden="true"
          className={`gift-ambient-glow pointer-events-none absolute inset-[-24%] rounded-full transition-all duration-700 ${
            opening ? 'scale-125 opacity-100' : 'opacity-85 group-hover:opacity-100'
          }`}
        />

        {/* Grounded contact shadow beneath box */}
        <div
          aria-hidden="true"
          className={`gift-ground-shadow pointer-events-none absolute bottom-1 h-9 w-44 rounded-full transition-all duration-700 sm:w-52 ${
            opening ? 'scale-110 opacity-45' : 'opacity-90'
          }`}
        />

        {/* Soft light rays spilling upward once lid lifts */}
        <div aria-hidden="true" className={`gift-light-beam ${opening ? 'is-open' : ''}`} />

        {/* Delicate golden sparkles & mini hearts drifting out of the open box */}
        {opening && (
          <div className="pointer-events-none absolute bottom-24 left-1/2 z-30" aria-hidden="true">
            {UNWRAP_SPARKS.map((sp, i) => (
              <span
                key={i}
                className="animate-gift-spark absolute left-0 top-0 text-[13px] leading-none"
                style={
                  {
                    '--sx': sp.sx,
                    '--sy': sp.sy,
                    '--sd': sp.sd,
                    color: sp.isHeart ? '#ff9db8' : '#ffe9a8',
                    textShadow: sp.isHeart
                      ? '0 0 8px rgba(255, 110, 150, 0.7)'
                      : '0 0 8px rgba(255, 224, 125, 0.85)',
                  } as React.CSSProperties
                }
              >
                {sp.isHeart ? '♡' : '✦'}
              </span>
            ))}
          </div>
        )}

        {/* Gentle resting bob wrapper (paused while turning in hand or opening) */}
        <div
          className={opening || dragging ? '' : 'animate-gift-bob'}
          style={{ transformStyle: 'preserve-3d' }}
        >
          <div ref={cubeRef} className="gift-cube">
            {/* Glowing warm interior revealed as lid lifts */}
            <div
              aria-hidden="true"
              className="gift-face gift-interior-light"
              style={{
                width: 'var(--box-w)',
                height: 'var(--box-w)',
                transform: 'rotateX(90deg) translateZ(calc(var(--box-w) / 2 - 1px))',
                opacity: opening ? 1 : 0.35,
                transition: 'opacity 400ms ease',
              }}
            />

            {/* Base Bottom face so box stays solid when tilted upward */}
            <div
              aria-hidden="true"
              className="gift-face gift-velvet-bottom"
              style={{
                width: 'var(--box-w)',
                height: 'var(--box-w)',
                transform: 'rotateX(-90deg) translateZ(calc(var(--box-h) - var(--box-w) / 2))',
              }}
            >
              <div className="gift-ribbon-v opacity-65" />
              <div className="gift-ribbon-h opacity-65" />
            </div>

            {/* Base Front face */}
            <div
              aria-hidden="true"
              className="gift-face gift-velvet-front"
              style={{
                width: 'var(--box-w)',
                height: 'var(--box-h)',
                transform: 'translateZ(calc(var(--box-w) / 2))',
              }}
            >
              <div className="gift-ribbon-v" />
            </div>

            {/* Base Back face */}
            <div
              aria-hidden="true"
              className="gift-face gift-velvet-side"
              style={{
                width: 'var(--box-w)',
                height: 'var(--box-h)',
                transform: 'rotateY(180deg) translateZ(calc(var(--box-w) / 2))',
              }}
            >
              <div className="gift-ribbon-v" />
            </div>

            {/* Base Right face */}
            <div
              aria-hidden="true"
              className="gift-face gift-velvet-side"
              style={{
                width: 'var(--box-w)',
                height: 'var(--box-h)',
                transform: 'rotateY(90deg) translateZ(calc(var(--box-w) / 2))',
              }}
            >
              <div className="gift-ribbon-v" />
            </div>

            {/* Base Left face */}
            <div
              aria-hidden="true"
              className="gift-face gift-velvet-front"
              style={{
                width: 'var(--box-w)',
                height: 'var(--box-h)',
                transform: 'rotateY(-90deg) translateZ(calc(var(--box-w) / 2))',
              }}
            >
              <div className="gift-ribbon-v" />
            </div>

            {/* Separate 3D Overhanging Lid + Volumetric 360° Satin Silk Bow */}
            <div
              aria-hidden="true"
              className={`gift-lid-assembly ${opening ? 'is-open' : ''}`}
            >
              {/* Lid Top */}
              <div
                className="gift-face gift-velvet-top"
                style={{
                  width: 'var(--lid-w)',
                  height: 'var(--lid-w)',
                  transform: 'rotateX(90deg) translateZ(calc(var(--lid-w) / 2))',
                }}
              >
                <div className="gift-ribbon-v" />
                <div className="gift-ribbon-h" />
              </div>

              {/* Lid Front lip */}
              <div
                className="gift-face gift-lid-front"
                style={{
                  width: 'var(--lid-w)',
                  height: 'var(--lid-h)',
                  transform: 'translateZ(calc(var(--lid-w) / 2))',
                }}
              >
                <div className="gift-ribbon-v" />
              </div>

              {/* Lid Back lip */}
              <div
                className="gift-face gift-lid-side"
                style={{
                  width: 'var(--lid-w)',
                  height: 'var(--lid-h)',
                  transform: 'rotateY(180deg) translateZ(calc(var(--lid-w) / 2))',
                }}
              >
                <div className="gift-ribbon-v" />
              </div>

              {/* Lid Right lip */}
              <div
                className="gift-face gift-lid-side"
                style={{
                  width: 'var(--lid-w)',
                  height: 'var(--lid-h)',
                  transform: 'rotateY(90deg) translateZ(calc(var(--lid-w) / 2))',
                }}
              >
                <div className="gift-ribbon-v" />
              </div>

              {/* Lid Left lip */}
              <div
                className="gift-face gift-lid-front"
                style={{
                  width: 'var(--lid-w)',
                  height: 'var(--lid-h)',
                  transform: 'rotateY(-90deg) translateZ(calc(var(--lid-w) / 2))',
                }}
              >
                <div className="gift-ribbon-v" />
              </div>

              {/* Volumetric 360° Champagne-Gold Satin Silk Bow */}
              <div
                className="pointer-events-none absolute left-1/2"
                style={{
                  top: '-40px',
                  width: '108px',
                  height: '58px',
                  marginLeft: '-54px',
                  transformStyle: 'preserve-3d',
                }}
              >
                {/* Horizontal rosette shadow disc perched flush on the lid center */}
                <div
                  className="absolute left-1/2 rounded-full"
                  style={{
                    bottom: '18px',
                    width: '66px',
                    height: '66px',
                    marginLeft: '-33px',
                    marginBottom: '-33px',
                    transform: 'rotateX(90deg) translateZ(0px)',
                    background:
                      'radial-gradient(circle, rgba(60,28,8,0.62) 0%, rgba(160,115,35,0.22) 55%, rgba(0,0,0,0) 76%)',
                  }}
                />

                {/* Crossed 3-plane sculpted silk loops so bow has full 3D volume from every angle */}
                {BOW_PLANES.map((deg) => (
                  <div
                    key={deg}
                    className="gift-bow-plane"
                    style={{ transform: `rotateY(${deg}deg)` }}
                  >
                    <svg viewBox="0 0 120 66" className="h-full w-full">
                      <defs>
                        <linearGradient id={`silkL${deg}`} x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#fff3c7" />
                          <stop offset="44%" stopColor="#e4b75b" />
                          <stop offset="100%" stopColor="#855819" />
                        </linearGradient>
                        <linearGradient id={`silkR${deg}`} x1="1" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#fff0bd" />
                          <stop offset="48%" stopColor="#d9aa4d" />
                          <stop offset="100%" stopColor="#744b14" />
                        </linearGradient>
                      </defs>

                      {/* Draped ribbon tails (on primary plane) */}
                      {deg === 0 && (
                        <>
                          <path
                            d="M57 42 C48 52, 41 59, 32 65 L40 64 L44 66 C50 58, 56 50, 60 44 Z"
                            fill={`url(#silkL${deg})`}
                            opacity="0.92"
                          />
                          <path
                            d="M63 42 C72 52, 79 59, 88 65 L80 64 L76 66 C70 58, 64 50, 60 44 Z"
                            fill={`url(#silkR${deg})`}
                            opacity="0.92"
                          />
                        </>
                      )}

                      {/* Full rounded silk loops */}
                      <path
                        d="M59 44 C44 10, 12 4, 9 25 C8 43, 35 49, 59 45 Z"
                        fill={`url(#silkL${deg})`}
                      />
                      <path
                        d="M61 44 C76 10, 108 4, 111 25 C112 43, 85 49, 61 45 Z"
                        fill={`url(#silkR${deg})`}
                      />

                      {/* Soft inner fold shading */}
                      <path
                        d="M55 43 C41 28, 25 26, 20 33"
                        fill="none"
                        stroke="rgba(90, 50, 10, 0.42)"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <path
                        d="M65 43 C79 28, 95 26, 100 33"
                        fill="none"
                        stroke="rgba(90, 50, 10, 0.42)"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />

                      {/* Center knot */}
                      <ellipse cx="60" cy="43" rx="9.5" ry="8" fill="#e6ba5e" />
                      <ellipse cx="58" cy="40.5" rx="4.5" ry="3" fill="#fff6d6" opacity="0.65" />
                    </svg>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Subtle hint inviting Karu to spin the box with her hand */}
      <p
        aria-hidden="true"
        className={`ending-text-shadow mt-0.5 text-[11px] tracking-[0.04em] text-amber-100/65 transition-opacity duration-300 ${
          opening ? 'opacity-0' : 'opacity-100'
        }`}
      >
        Drag to spin · Tap to open
      </p>
    </div>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ChristmasTreeScene | null>(null);
  const musicRef = useRef<HolidayMusicBox | null>(null);

  const mutedRef = useRef(false);
  const startedRef = useRef(false);
  const finaleTriggeredRef = useRef(false);
  const foundSetRef = useRef<Set<number>>(new Set());

  const startBuildTimerRef = useRef<number | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const finaleTimerRef = useRef<number | null>(null);
  const hugToastTimerRef = useRef<number | null>(null);
  const replayTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<'opening' | 'fading' | 'active'>('opening');
  const [muted, setMuted] = useState(false);
  const [treeBuilt, setTreeBuilt] = useState(false);
  const [storyIndex, setStoryIndex] = useState<number>(-1);
  const [foundIds, setFoundIds] = useState<number[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<number | null>(null);
  const [finaleVisible, setFinaleVisible] = useState(false);
  const [hugSent, setHugSent] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const clearAllTimers = useCallback(() => {
    if (startBuildTimerRef.current !== null) {
      window.clearTimeout(startBuildTimerRef.current);
      startBuildTimerRef.current = null;
    }
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (finaleTimerRef.current !== null) {
      window.clearTimeout(finaleTimerRef.current);
      finaleTimerRef.current = null;
    }
    if (hugToastTimerRef.current !== null) {
      window.clearTimeout(hugToastTimerRef.current);
      hugToastTimerRef.current = null;
    }
    if (replayTimerRef.current !== null) {
      window.clearTimeout(replayTimerRef.current);
      replayTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const music = new HolidayMusicBox();
    musicRef.current = music;

    const scene = new ChristmasTreeScene({
      container,
      autoStart: false,
      onWebGLContextLost: () => setContextLost(true),
      onWebGLContextRestored: () => setContextLost(false),
      onVisibilityChange: (hidden) => {
        if (!startedRef.current) return;
        if (hidden) {
          musicRef.current?.stop();
        } else if (!mutedRef.current) {
          musicRef.current?.start();
        }
      },
      onHeartTap: (heartId) => {
        if (!startedRef.current || heartId < 0 || heartId >= TOTAL_HEARTS) return;
        musicRef.current?.playHeartTapChime();
        if (!foundSetRef.current.has(heartId)) {
          foundSetRef.current.add(heartId);
          sceneRef.current?.setHeartFound(heartId);
          setFoundIds(Array.from(foundSetRef.current));
        }
        sceneRef.current?.setInteractionsEnabled(false);
        setActiveNoteId(heartId);
      },
      onStateChange: ({ progress, elapsed }) => {
        if (!startedRef.current) return;

        // Track current soft story line during tree build-up
        let nextIdx = -1;
        for (let i = 0; i < STORY_LINES.length; i++) {
          const line = STORY_LINES[i];
          if (elapsed >= line.start && elapsed <= line.end) {
            nextIdx = i;
            break;
          }
        }
        setStoryIndex((prev) => (prev === nextIdx ? prev : nextIdx));

        if (progress >= 1) {
          setTreeBuilt((prev) => (prev ? prev : true));
        }
      },
    });
    sceneRef.current = scene;

    return () => {
      clearAllTimers();
      scene.dispose();
      sceneRef.current = null;
      music.dispose();
      musicRef.current = null;
    };
  }, [clearAllTimers]);

  const handleOpenGift = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    setPhase('fading');

    // Start HolidayMusicBox immediately inside the user tap gesture
    if (!mutedRef.current) {
      musicRef.current?.start();
      musicRef.current?.playHugChime();
    }

    // Let the lid lift & golden light spill romantically before revealing the tree build
    startBuildTimerRef.current = window.setTimeout(() => {
      startBuildTimerRef.current = null;
      sceneRef.current?.startExperience();
    }, 520);

    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setPhase('active');
    }, 1250);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      if (next) {
        musicRef.current?.stop();
      } else if (startedRef.current) {
        musicRef.current?.start();
      }
      return next;
    });
  }, []);

  const handleCloseNote = useCallback(() => {
    setActiveNoteId(null);
    sceneRef.current?.setInteractionsEnabled(true);

    // Once all 5 hearts are found and the 5th note is closed, launch the grand finale
    if (
      foundSetRef.current.size >= TOTAL_HEARTS &&
      !finaleTriggeredRef.current
    ) {
      finaleTriggeredRef.current = true;
      sceneRef.current?.triggerFinale();
      if (finaleTimerRef.current !== null) {
        window.clearTimeout(finaleTimerRef.current);
      }
      finaleTimerRef.current = window.setTimeout(() => {
        finaleTimerRef.current = null;
        setFinaleVisible(true);
      }, 1600);
    }
  }, []);

  const handleSendHug = useCallback(() => {
    sceneRef.current?.triggerHugBurst();
    if (!mutedRef.current) {
      musicRef.current?.playHugChime();
    }
    setHugSent(true);
    if (hugToastTimerRef.current !== null) {
      window.clearTimeout(hugToastTimerRef.current);
    }
    hugToastTimerRef.current = window.setTimeout(() => {
      hugToastTimerRef.current = null;
      setHugSent(false);
    }, 2200);
  }, []);

  const handleReplay = useCallback(() => {
    if (isReplaying || !sceneRef.current) return;
    setIsReplaying(true);
    setFinaleVisible(false);
    setActiveNoteId(null);
    setHugSent(false);

    if (finaleTimerRef.current !== null) {
      window.clearTimeout(finaleTimerRef.current);
      finaleTimerRef.current = null;
    }

    replayTimerRef.current = window.setTimeout(() => {
      replayTimerRef.current = null;
      foundSetRef.current.clear();
      finaleTriggeredRef.current = false;
      setFoundIds([]);
      setTreeBuilt(false);
      setStoryIndex(-1);
      sceneRef.current?.setInteractionsEnabled(true);
      sceneRef.current?.replay();
      setIsReplaying(false);
    }, 450);
  }, [isReplaying]);

  const foundCount = foundIds.length;
  const showCounter = phase === 'active' && treeBuilt && !finaleVisible;

  return (
    <main className="relative h-full w-screen overflow-hidden bg-[#021417] text-[#fdf6e9]">
      {/* Dedicated WebGL canvas mount preserving tree, snowfall & touch orbit */}
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label="Interactive 3D Christmas tree for Karu"
      />

      {/* Graceful fallback if WebGL context is lost */}
      {contextLost && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#021417] px-6 text-center">
          <p className="font-romantic text-xl text-amber-100">Just a moment…</p>
          <p className="mt-1.5 text-sm text-teal-100/75">
            Please refresh the page to reopen the Christmas scene.
          </p>
        </div>
      )}

      {/* Small mute toggle in top-right safe area */}
      {phase !== 'opening' && (
        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={muted ? 'Unmute music' : 'Mute music'}
          aria-pressed={muted}
          className="safe-top-right fixed z-20 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#04181c]/75 text-amber-100/90 transition-colors hover:bg-[#082c32]/90 hover:text-white active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/80"
        >
          {muted ? (
            <VolumeX className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      )}

      {/* Subtle heart discovery counter in top-left safe area */}
      <div
        aria-live="polite"
        className={`safe-top-left pointer-events-none fixed z-20 flex flex-col items-start transition-opacity duration-700 ${
          showCounter ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="inline-flex items-center gap-1.5 rounded-full border border-pink-200/20 bg-[#04181c]/72 px-3.5 py-1.5 text-[12px] font-medium tracking-[0.02em] text-[#ffe8ee] tabular-nums">
          <span aria-hidden="true">♡</span>
          <span>{foundCount}/{TOTAL_HEARTS} Beb 🫶</span>
        </div>
        {showCounter && foundCount === 0 && (
          <p className="ending-text-shadow mt-1.5 pl-1 text-[11px] tracking-[0.03em] text-amber-100/80">
            Tap the glowing hearts
          </p>
        )}
      </div>

      {/* Soft build story lines shown one at a time */}
      <div
        aria-live="polite"
        className={`safe-bottom-pad pointer-events-none fixed inset-x-0 bottom-0 z-10 flex justify-center pt-12 text-center transition-opacity duration-500 ${
          phase === 'active' && storyIndex >= 0 && !finaleVisible && activeNoteId === null
            ? 'opacity-100'
            : 'opacity-0'
        }`}
      >
        <p className="font-romantic ending-text-shadow max-w-[30ch] text-[clamp(1.22rem,4.8vw,1.65rem)] font-normal italic leading-snug tracking-[0.015em] text-[#fff6e3] text-balance">
          {storyIndex >= 0 ? STORY_LINES[storyIndex].text : ''}
        </p>
      </div>

      {/* Small romantic note dialog when tapping one of the 5 glowing heart ornaments */}
      {activeNoteId !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Love note ${activeNoteId + 1} of ${TOTAL_HEARTS}`}
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#010e11]/62 px-5"
          onClick={handleCloseNote}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-note-enter relative flex w-full max-w-[322px] flex-col items-center rounded-2xl border border-[#f8b4c8]/30 bg-[#041b20]/94 px-6 pb-6 pt-5 text-center shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
          >
            <button
              type="button"
              onClick={handleCloseNote}
              aria-label="Close note"
              className="absolute right-2.5 top-2.5 flex h-11 w-11 items-center justify-center rounded-full text-amber-100/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/80"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            <span className="text-[12px] tracking-[0.08em] text-[#ffb4c8] tabular-nums">
              {activeNoteId + 1}/{TOTAL_HEARTS} · ♡
            </span>

            <p className="font-romantic mt-3 text-[clamp(1.3rem,5vw,1.55rem)] font-medium leading-[1.38] text-[#fff6e6] text-balance">
              {HEART_NOTES[activeNoteId]}
            </p>

            <button
              type="button"
              onClick={handleCloseNote}
              className="mt-5 inline-flex min-h-[44px] min-w-[120px] items-center justify-center rounded-full border border-[#f5d99e]/32 bg-[#07262c]/85 px-6 text-[13px] font-medium tracking-[0.03em] text-[#fce9c2] transition-colors hover:border-[#f5d99e]/55 hover:bg-[#0b353e] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/80"
            >
              {foundCount >= TOTAL_HEARTS ? 'Aaba hera ✨' : 'Haie nabu ♡'}
            </button>
          </div>
        </div>
      )}

      {/* Finale romantic message after all 5 hearts are found & closed */}
      <section
        aria-live="polite"
        aria-hidden={!finaleVisible}
        className={`ending-scrim safe-bottom-pad pointer-events-none fixed inset-x-0 bottom-0 z-10 flex flex-col items-center pt-16 text-center sm:pt-20 ${
          finaleVisible
            ? 'opacity-100 motion-safe:translate-y-0 motion-safe:transition-[opacity,transform] motion-safe:duration-[1200ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-opacity motion-reduce:duration-500'
            : 'opacity-0 motion-safe:translate-y-3 motion-safe:transition-[opacity,transform] motion-safe:duration-[450ms] motion-safe:ease-out motion-reduce:transition-opacity motion-reduce:duration-300'
        }`}
      >
        <div className="mx-auto flex w-full max-w-md flex-col items-center">
          <div
            aria-live="polite"
            className={`mb-2 text-[12px] tracking-[0.04em] text-[#ffc7d6] transition-opacity duration-300 ${
              hugSent ? 'opacity-100' : 'opacity-0'
            }`}
          >
            Hug pathaiyo 💗
          </div>

          <h1 className="font-romantic ending-text-shadow text-[clamp(1.65rem,6vw,2.2rem)] font-medium leading-tight tracking-[0.015em] text-[#fff6e3] text-balance">
            Merry Christmas, Karu{' '}
            <span role="img" aria-label="heart">
              ❤️
            </span>
          </h1>

          <p className="ending-text-shadow mt-2.5 max-w-[34ch] text-[clamp(0.9rem,3.6vw,1rem)] font-normal leading-[1.6] tracking-[0.01em] text-[#edf4f1]/92">
            Maya, timi mero life ko sabai bhanda ramro gift hau. I love you, beb.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 sm:mt-6 sm:gap-3">
            <button
              type="button"
              onClick={handleReplay}
              disabled={!finaleVisible || isReplaying}
              tabIndex={finaleVisible ? 0 : -1}
              className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full border border-[#f5d99e]/32 bg-[#041b20]/75 px-5 text-[13px] font-medium tracking-[0.03em] text-[#fce9c2] transition-colors duration-200 hover:border-[#f5d99e]/55 hover:bg-[#072b32]/90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/80 ${
                finaleVisible && !isReplaying
                  ? 'pointer-events-auto cursor-pointer'
                  : 'pointer-events-none cursor-default'
              }`}
            >
              Wan na see firse humm jaan
            </button>

            <button
              type="button"
              onClick={handleSendHug}
              disabled={!finaleVisible}
              tabIndex={finaleVisible ? 0 : -1}
              className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full bg-[#e8547f] px-5 text-[13px] font-medium tracking-[0.02em] text-[#fff8f5] shadow-[0_6px_20px_rgba(232,84,127,0.35)] transition-colors duration-200 hover:bg-[#f0678f] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-200/90 ${
                finaleVisible
                  ? 'pointer-events-auto cursor-pointer'
                  : 'pointer-events-none cursor-default'
              }`}
            >
              Give me infinite hug 🫂
            </button>
          </div>
        </div>
      </section>

      {/* Opening Screen: realistic clickable 3D crimson-velvet & gold silk gift box */}
      {phase !== 'active' && (
        <div
          className={`opening-backdrop safe-bottom-pad fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center transition-opacity duration-700 ease-out ${
            phase === 'fading' ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
          style={{
            paddingTop: 'max(1.5rem, env(safe-area-inset-top))',
            transitionDelay: phase === 'fading' ? '580ms' : '0ms',
          }}
        >
          {/* Subtle twinkling night stars */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            {OPENING_STARS.map((star, idx) => (
              <span
                key={idx}
                className="animate-star-twinkle absolute rounded-full bg-[#fff5d8]"
                style={
                  {
                    left: star.left,
                    top: star.top,
                    width: `${star.size}px`,
                    height: `${star.size}px`,
                    '--twinkle-dur': star.dur,
                    '--twinkle-delay': star.delay,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          <div className="relative z-10 flex max-w-[330px] flex-col items-center">
            <RealisticGiftBox opening={phase === 'fading'} onOpen={handleOpenGift} />

            <h1 className="font-romantic ending-text-shadow mt-3 text-[clamp(1.75rem,6.6vw,2.35rem)] font-medium leading-[1.2] tracking-[0.015em] text-[#fff6e3] text-balance">
              Hey Karu
            </h1>

            <button
              type="button"
              onClick={handleOpenGift}
              disabled={phase === 'fading'}
              className="mt-6 inline-flex min-h-[48px] min-w-[176px] items-center justify-center whitespace-nowrap rounded-full bg-[#e6c16d] px-7 text-[14px] font-medium tracking-[0.03em] text-[#091c1e] shadow-[0_8px_28px_rgba(230,193,109,0.28)] transition-colors duration-200 hover:bg-[#f0d082] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
            >
              Click here mutu
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
