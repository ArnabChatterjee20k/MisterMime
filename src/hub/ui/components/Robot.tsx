import { memo, useId } from "react";

export type RobotStatus = "online" | "idle" | "working" | "offline";

const HEADS = ["#9AA8FF", "#FFAE80", "#7FDDB0", "#B892FF", "#FFD25E", "#7EC4FF", "#FF8FAD", "#C9CAD3"];
const EYES = ["#8CF5FF", "#FFC37A", "#8BFFC4", "#D8B4FF", "#FFF08A", "#9AD6FF", "#FFB3C8", "#F2F2F2"];

function hashSeed(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function mix(hex: string, to: string, t: number) {
  const a = parseInt(hex.slice(1), 16);
  const b = parseInt(to.slice(1), 16);
  const channel = (shift: number) => {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    return Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

// The same seed always draws the same robot: head colour, corner radius, eyes, mouth and antenna.
function features(seed: string) {
  const h0 = hashSeed(seed);
  let x = h0;
  const next = (n: number) => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x % n;
  };
  const color = next(HEADS.length);
  return {
    h0,
    head: HEADS[color]!,
    eye: EYES[color]!,
    rx: [11, 16, 22][next(3)]!,
    eyes: (["round", "bar", "square", "happy"] as const)[next(4)]!,
    mouth: (["line", "smile", "dots", "none"] as const)[next(4)]!,
    antenna: (["ball", "twin", "bolt", "none"] as const)[next(4)]!,
  };
}

const EASE = { keyTimes: "0;0.5;1", calcMode: "spline", keySplines: "0.45 0 0.55 1;0.45 0 0.55 1" } as const;

type Props = { seed: string; size: number; status?: RobotStatus; motion?: boolean };

// A glossy robot head drawn in SVG. Its eyes glow while online, dim when idle, scan while working,
// and switch off when offline. Motion makes it float and blink; without it the robot holds still.
export const Robot = memo(function Robot({ seed, size, status = "online", motion = true }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const f = features(seed);
  const id = (name: string) => `${uid}-${name}`;
  const awake = status !== "offline";
  const eyeOpacity = status === "idle" ? 0.55 : 1;
  const eyeFill = awake ? f.eye : "#3A3E4A";
  const glow = awake ? `url(#${id("glow")})` : "none";
  const moving = motion && awake;
  const phase = `-${((f.h0 % 36) / 10).toFixed(1)}s`;
  const floatDur = status === "working" ? "1.6s" : "3.6s";
  const still3 = (v: number) => `${v};${v};${v}`;
  const ballPulse = moving && status !== "idle" ? `${eyeOpacity};0.45;${eyeOpacity}` : still3(eyeOpacity);
  const vrx = Math.max(7, f.rx - 6);
  const shown = (on: boolean) => (on ? "inline" : "none");

  return (
    // Remount when motion flips, so SMIL animations restart from the new values.
    <svg key={motion ? "moving" : "still"} width={size} height={size} viewBox="0 0 100 100" overflow="visible" role="img" aria-label={`${seed}, ${status}`}>
      <defs>
        <radialGradient id={id("head")} cx="0.32" cy="0.24" r="0.9">
          <stop offset="0" stopColor={mix(f.head, "#FFFFFF", 0.55)} />
          <stop offset="0.5" stopColor={f.head} />
          <stop offset="1" stopColor={mix(f.head, "#000000", 0.38)} />
        </radialGradient>
        <linearGradient id={id("visor")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2C3040" />
          <stop offset="1" stopColor="#090A0E" />
        </linearGradient>
        <linearGradient id={id("metal")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#23262F" />
          <stop offset="0.42" stopColor="#626979" />
          <stop offset="1" stopColor="#1B1D24" />
        </linearGradient>
        <radialGradient id={id("ball")} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.35" stopColor={f.eye} />
          <stop offset="1" stopColor={mix(f.eye, "#000000", 0.4)} />
        </radialGradient>
        <filter id={id("glow")} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="2.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={id("soft")} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="2.6" />
        </filter>
      </defs>

      <ellipse cx="50" cy="92" rx="27" ry="4.5" fill="#000" opacity="0.6" filter={`url(#${id("soft")})`}>
        <animate attributeName="rx" values={moving ? "27;24;27" : "27;27;27"} dur={floatDur} begin={phase} repeatCount="indefinite" {...EASE} />
      </ellipse>

      <g opacity={awake ? 1 : 0.5}>
        <g>
          <animateTransform
            attributeName="transform"
            type="translate"
            values={moving ? (status === "working" ? "0 0;0 -3;0 0" : "0 0;0 -2.2;0 0") : "0 0;0 0;0 0"}
            dur={floatDur}
            begin={phase}
            repeatCount="indefinite"
            {...EASE}
          />
          <rect x="41" y="74" width="18" height="12" rx="3.5" fill={`url(#${id("metal")})`} />

          <g display={shown(f.antenna === "ball")}>
            <rect x="48.5" y="7" width="3" height="13" rx="1.5" fill={`url(#${id("metal")})`} />
            <circle cx="50" cy="6.5" r="4.6" fill={`url(#${id("ball")})`} filter={glow} opacity={eyeOpacity}>
              <animate attributeName="opacity" values={ballPulse} dur="2.4s" begin={phase} repeatCount="indefinite" />
            </circle>
          </g>
          <g display={shown(f.antenna === "twin")}>
            <rect x="34" y="8" width="3" height="12" rx="1.5" fill={`url(#${id("metal")})`} transform="rotate(-18 35.5 20)" />
            <rect x="63" y="8" width="3" height="12" rx="1.5" fill={`url(#${id("metal")})`} transform="rotate(18 64.5 20)" />
            <circle cx="31.8" cy="8.6" r="3.3" fill={`url(#${id("ball")})`} filter={glow} opacity={eyeOpacity} />
            <circle cx="68.2" cy="8.6" r="3.3" fill={`url(#${id("ball")})`} filter={glow} opacity={eyeOpacity} />
          </g>
          <g display={shown(f.antenna === "bolt")}>
            <path d="M53 2 L46.5 10.5 L53.5 10.5 L47.5 18.5" fill="none" stroke={eyeFill} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" filter={glow} opacity={eyeOpacity} />
          </g>

          <rect x="8" y="37" width="11" height="25" rx="5.5" fill={`url(#${id("metal")})`} />
          <rect x="81" y="37" width="11" height="25" rx="5.5" fill={`url(#${id("metal")})`} />
          <rect x="10.5" y="40" width="2.6" height="19" rx="1.3" fill="#FFF" opacity="0.2" />
          <rect x="83.5" y="40" width="2.6" height="19" rx="1.3" fill="#FFF" opacity="0.2" />
          <rect x="17" y="23" width="66" height="57" rx={f.rx} fill={mix(f.head, "#000000", 0.55)} />
          <rect x="17" y="18" width="66" height="57" rx={f.rx} fill={`url(#${id("head")})`} />
          <rect x="17.6" y="18.6" width="64.8" height="55.8" rx={f.rx} fill="none" stroke="#FFF" strokeOpacity="0.35" strokeWidth="1.2" />
          <ellipse cx="37" cy="25.5" rx="14" ry="3.8" fill="#FFF" opacity="0.5" filter={`url(#${id("soft")})`} />
          <rect x="25" y="31" width="50" height="33" rx={vrx} fill={`url(#${id("visor")})`} />
          <rect x="25.5" y="31.5" width="49" height="32" rx={vrx} fill="none" stroke="#FFF" strokeOpacity="0.1" strokeWidth="1" />

          <g transform="translate(50 45)">
            <g>
              <animateTransform
                attributeName="transform"
                type="scale"
                values={motion && (status === "online" || status === "idle") ? "1 1;1 1;1 0.1;1 1;1 1" : "1 1;1 1;1 1;1 1;1 1"}
                keyTimes="0;0.9;0.93;0.96;1"
                dur={`${(3.4 + (f.h0 % 20) / 10).toFixed(1)}s`}
                begin={phase}
                repeatCount="indefinite"
              />
              <g transform="translate(-50 -45)">
                <g>
                  <animateTransform
                    attributeName="transform"
                    type="translate"
                    values={motion && status === "working" ? "-3.5 0;3.5 0;-3.5 0" : "0 0;0 0;0 0"}
                    dur="1.3s"
                    repeatCount="indefinite"
                    {...EASE}
                  />
                  <g fill={eyeFill} opacity={eyeOpacity} filter={glow}>
                    <g display={shown(f.eyes === "round")}>
                      <circle cx="38" cy="45" r="4.6" />
                      <circle cx="62" cy="45" r="4.6" />
                    </g>
                    <g display={shown(f.eyes === "bar")}>
                      <rect x="31" y="42" width="38" height="6.5" rx="3.25" />
                    </g>
                    <g display={shown(f.eyes === "square")}>
                      <rect x="33.5" y="41" width="8.5" height="8.5" rx="2" />
                      <rect x="58" y="41" width="8.5" height="8.5" rx="2" />
                    </g>
                    <g display={shown(f.eyes === "happy")}>
                      <path d="M33 47.5 Q38 40.5 43 47.5" fill="none" stroke={eyeFill} strokeWidth="3.2" strokeLinecap="round" />
                      <path d="M57 47.5 Q62 40.5 67 47.5" fill="none" stroke={eyeFill} strokeWidth="3.2" strokeLinecap="round" />
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>

          <g opacity={awake ? 0.7 : 0.35}>
            <path display={shown(f.mouth === "line")} d="M44 56.5 H56" fill="none" stroke={eyeFill} strokeWidth="2.4" strokeLinecap="round" />
            <path display={shown(f.mouth === "smile")} d="M43 54.5 Q50 60 57 54.5" fill="none" stroke={eyeFill} strokeWidth="2.4" strokeLinecap="round" />
            <g display={shown(f.mouth === "dots")} fill={eyeFill}>
              <circle cx="44.5" cy="56.5" r="1.4" />
              <circle cx="50" cy="56.5" r="1.4" />
              <circle cx="55.5" cy="56.5" r="1.4" />
            </g>
          </g>
          <path d="M28 33.5 L43 33.5 L32.5 61.5 L27 61.5 Z" fill="#FFF" opacity="0.06" />
        </g>
      </g>
    </svg>
  );
});
