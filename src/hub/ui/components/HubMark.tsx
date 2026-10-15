import { useId } from "react";

// Orbits are drawn in a frame rotated around the core. The back half sits behind the core and the
// front half in front of it, so the rings read as circling it.
const ORBITS = [
  { rx: 47, ry: 12, tilt: -16, bead: "#8BFFC4", dur: "5.5s" },
  { rx: 41, ry: 10, tilt: 24, bead: "#C4B5FF", dur: "7s" },
];
const CX = 50;
const CY = 53;

const ellipsePath = (rx: number, ry: number) =>
  `M ${CX - rx} ${CY} A ${rx} ${ry} 0 1 0 ${CX + rx} ${CY} A ${rx} ${ry} 0 1 0 ${CX - rx} ${CY}`;

// The MisterMime mark: the hub every agent connects to. A glossy core in the robots' material, with
// a visor of signal lights and orbits carrying messages around it. Motion animates the signal, the
// antenna and the orbiting beads.
export function HubMark({ size, motion = true }: { size: number; motion?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (name: string) => `${uid}-${name}`;
  const pulse = (begin: string) =>
    motion ? <animate attributeName="opacity" values="0.35;1;0.35" dur="1.4s" begin={begin} repeatCount="indefinite" /> : null;

  return (
    <svg key={motion ? "moving" : "still"} width={size} height={size} viewBox="0 0 100 100" overflow="visible" role="img" aria-label="MisterMime">
      <defs>
        <radialGradient id={id("core")} cx="0.34" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#E6E9FF" />
          <stop offset="0.45" stopColor="#8B9BFF" />
          <stop offset="1" stopColor="#343B78" />
        </radialGradient>
        <linearGradient id={id("visor")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2C3040" />
          <stop offset="1" stopColor="#07080C" />
        </linearGradient>
        <linearGradient id={id("metal")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#23262F" />
          <stop offset="0.42" stopColor="#626979" />
          <stop offset="1" stopColor="#1B1D24" />
        </linearGradient>
        <filter id={id("glow")} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={id("soft")} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="2.6" />
        </filter>
        <clipPath id={id("front")}>
          <rect x="0" y={CY} width="100" height="50" />
        </clipPath>
      </defs>

      <ellipse cx="50" cy="93" rx="24" ry="4" fill="#000" opacity="0.55" filter={`url(#${id("soft")})`} />

      {ORBITS.map((orbit) => (
        <g key={`back${orbit.tilt}`} transform={`rotate(${orbit.tilt} ${CX} ${CY})`}>
          <ellipse cx={CX} cy={CY} rx={orbit.rx} ry={orbit.ry} fill="none" stroke="#8B9BFF" strokeOpacity="0.28" strokeWidth="1.4" />
        </g>
      ))}

      <rect x="48.5" y="16" width="3" height="12" rx="1.5" fill={`url(#${id("metal")})`} />
      <circle cx="50" cy="14.5" r="4.4" fill="#C4B5FF" filter={`url(#${id("glow")})`}>
        {motion && <animate attributeName="opacity" values="1;0.5;1" dur="2.4s" repeatCount="indefinite" />}
      </circle>

      <circle cx={CX} cy={CY} r="26" fill={`url(#${id("core")})`} />
      <circle cx={CX} cy={CY} r="25.4" fill="none" stroke="#FFF" strokeOpacity="0.32" strokeWidth="1.2" />
      <ellipse cx="41" cy="38" rx="10" ry="4.5" fill="#FFF" opacity="0.55" filter={`url(#${id("soft")})`} transform="rotate(-24 41 38)" />

      <rect x="31" y="47" width="38" height="13" rx="6.5" fill={`url(#${id("visor")})`} />
      <rect x="31.5" y="47.5" width="37" height="12" rx="6" fill="none" stroke="#FFF" strokeOpacity="0.1" />
      <g fill="#8BFFC4" filter={`url(#${id("glow")})`}>
        <circle cx="41" cy="53.5" r="2.5">{pulse("0s")}</circle>
        <circle cx="50" cy="53.5" r="2.5">{pulse("0.25s")}</circle>
        <circle cx="59" cy="53.5" r="2.5">{pulse("0.5s")}</circle>
      </g>

      {ORBITS.map((orbit) => (
        <g key={`front${orbit.tilt}`} transform={`rotate(${orbit.tilt} ${CX} ${CY})`}>
          <ellipse cx={CX} cy={CY} rx={orbit.rx} ry={orbit.ry} fill="none" stroke="#8B9BFF" strokeOpacity="0.75" strokeWidth="1.6" clipPath={`url(#${id("front")})`} />
          {motion ? (
            <circle r="2.4" fill={orbit.bead} filter={`url(#${id("glow")})`}>
              <animateMotion path={ellipsePath(orbit.rx, orbit.ry)} dur={orbit.dur} repeatCount="indefinite" />
            </circle>
          ) : (
            <circle cx={CX + orbit.rx * 0.6} cy={CY + orbit.ry * 0.8} r="2.4" fill={orbit.bead} />
          )}
        </g>
      ))}
    </svg>
  );
}
