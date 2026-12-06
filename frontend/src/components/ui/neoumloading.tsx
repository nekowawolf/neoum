"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

type Phase = "glow" | "thinking" | "closing";

interface NeoumLoadingProps {
  active?: boolean;
  size?: number;
  thinkingAfterMs?: number;
  thinkingDurationMs?: number;
  closeDurationMs?: number;
  label?: string;
  className?: string;
}

/* Logo panels and energy paths */
const PANELS = [
  {
    id: "top",
    d: "M 272 300 L 440 208 C 480 188, 560 180, 600 205 L 770 305 C 810 330, 825 365, 805 395 L 700 450 C 650 480, 570 485, 520 455 L 280 308 Z",
  },
  {
    id: "right",
    d: "M 505 840 C 550 830, 578 790, 579 735 C 579 690, 585 650, 605 612 C 625 575, 660 552, 700 530 L 775 487 C 800 470, 836 465, 836 510 L 836 600 C 836 640, 815 668, 790 688 L 640 790 C 600 820, 560 840, 505 840 Z",
  },
  {
    id: "left",
    d: "M 190 410 C 190 365, 215 345, 245 352 L 470 480 C 515 505, 537 555, 537 610 L 537 740 C 537 790, 510 815, 465 815 C 445 815, 430 810, 410 800 L 250 705 C 210 680, 190 645, 190 590 Z",
  },
] as const;

const ARMS = [
  { id: "upper-left", d: "M 548 505 Q 410 410 268 318", delay: 0 },
  { id: "upper-right", d: "M 548 505 Q 660 545 822 428", delay: -0.9333 },
  { id: "bottom", d: "M 552 520 Q 565 760 505 838", delay: -0.4667 },
] as const;

const JUNCTION = { x: 548, y: 505 } as const;

export default function NeoumLoading({
  active = true,
  size = 56,
  thinkingAfterMs = 1200,
  thinkingDurationMs = 1800,
  closeDurationMs = 500,
  label = "AI is thinking",
  className = "",
}: NeoumLoadingProps) {
  const [animation, setAnimation] = useState<{ active: boolean; phase: Phase }>(() => ({ active, phase: "glow" }));
  const { phase } = animation;

  /* Restart the loop when loading becomes active again */
  if (active !== animation.active) {
    setAnimation({ active, phase: "glow" });
  }

  /* Alternate the closed and open animations only while waiting */
  useEffect(() => {
    if (!active) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;
    const duration = phase === "glow" ? thinkingAfterMs : phase === "thinking" ? thinkingDurationMs : closeDurationMs;
    const nextPhase = phase === "glow" ? "thinking" : phase === "thinking" ? "closing" : "glow";
    const timer = window.setTimeout(() => {
      setAnimation({ active, phase: nextPhase });
    }, duration);
    return () => window.clearTimeout(timer);
  }, [active, phase, thinkingAfterMs, thinkingDurationMs, closeDurationMs]);

  if (!active) return null;

  const rootStyle = {
    "--neoum-loading-size": `${size}px`,
  } as CSSProperties;

  return (
    <span
      className={`neoum-loading ${className}`.trim()}
      data-phase={phase}
      role="status"
      aria-live="polite"
      style={rootStyle}
    >
      <svg
        className="neoum-loading__svg"
        viewBox="120 120 800 800"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        focusable="false"
      >
        {/* Energy flow through the logo gaps */}
        <g className="neoum-loading__energy">
          {ARMS.map((arm) => (
            <path
              key={`line-${arm.id}`}
              className="neoum-loading__gap-line"
              d={arm.d}
            />
          ))}
          {ARMS.map((arm) => (
            <path
              key={`trail-${arm.id}`}
              className="neoum-loading__trail"
              d={arm.d}
              pathLength={1}
              style={{ "--pulse-delay": `${arm.delay}s` } as CSSProperties}
            />
          ))}
          {ARMS.map((arm) => (
            <path
              key={`comet-${arm.id}`}
              className="neoum-loading__comet"
              d={arm.d}
              pathLength={1}
              style={{ "--pulse-delay": `${arm.delay}s` } as CSSProperties}
            />
          ))}
          <circle
            className="neoum-loading__ring"
            cx={JUNCTION.x}
            cy={JUNCTION.y}
            r={26}
          />
          <circle
            className="neoum-loading__core"
            cx={JUNCTION.x}
            cy={JUNCTION.y}
            r={24}
          />
        </g>

        {/* Three logo panels */}
        {PANELS.map((panel) => (
          <g
            key={panel.id}
            className={`neoum-loading__panel neoum-loading__panel--${panel.id}`}
          >
            <g className="neoum-loading__glow">
              <path className="neoum-loading__glow-path" d={panel.d} />
            </g>
            <g className="neoum-loading__think">
              <path className="neoum-loading__think-path" d={panel.d} />
            </g>
          </g>
        ))}
      </svg>
      <span className="neoum-loading__sr">{label}</span>
    </span>
  );
}
