import React from 'react';

interface VehicleMarkerSvgProps {
  size?: 'sm' | 'md';
  inTunnel?: boolean;
  isHero?: boolean;
  bodyColor?: string;
}

/**
 * High-craft shaded top-down automotive marker (VW Virtus GT silhouette) with
 * panoramic glass reflection, LED DRL light blades, tail-light bar, and V2X halo.
 */
export const VehicleMarkerSvg: React.FC<VehicleMarkerSvgProps> = ({
  size = 'md',
  inTunnel = false,
  isHero = true,
  bodyColor = '#0b0f17',
}) => {
  const dim = size === 'sm' ? 28 : 38;
  const glowColor = inTunnel ? '#f59e0b' : '#22d3ee';

  return (
    <div
      className="relative flex items-center justify-center select-none pointer-events-none"
      style={{ width: dim, height: dim }}
    >
      {isHero && (
        <span
          className="absolute inset-0 rounded-full animate-ping opacity-35"
          style={{ backgroundColor: glowColor }}
        />
      )}
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 36 48"
        fill="none"
        style={{ filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.75))' }}
      >
        <defs>
          <linearGradient id={`carShell-${size}`} x1="6" y1="4" x2="30" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isHero ? '#1e293b' : bodyColor} />
            <stop offset="50%" stopColor={bodyColor} />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>
          <linearGradient id={`glass-${size}`} x1="10" y1="14" x2="26" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
            <stop offset="45%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
        </defs>

        {/* Wing mirrors */}
        <rect x="4" y="16" width="3" height="2.4" rx="1" fill="#0f172a" stroke="#475569" strokeWidth="0.6" />
        <rect x="29" y="16" width="3" height="2.4" rx="1" fill="#0f172a" stroke="#475569" strokeWidth="0.6" />

        {/* Sculpted sedan hull */}
        <rect
          x="7"
          y="3"
          width="22"
          height="42"
          rx="7.5"
          fill={`url(#carShell-${size})`}
          stroke={isHero ? glowColor : '#cbd5e1'}
          strokeWidth={isHero ? '1.2' : '0.9'}
        />

        {/* Hood creases */}
        <path d="M12 6.5L13 13.5M24 6.5L23 13.5" stroke="#475569" strokeWidth="0.8" strokeOpacity="0.6" />

        {/* Windshield + Roof + Rear fastback glass */}
        <path d="M10 14.5C10 13.4 11 12.6 18 12.6C25 12.6 26 13.4 26 14.5L24.5 20.5H11.5L10 14.5Z" fill={`url(#glass-${size})`} />
        <rect x="11.5" y="20.5" width="13" height="10" rx="2" fill="#090d16" stroke="#334155" strokeWidth="0.6" />
        <path d="M11.5 30.5H24.5L25.5 36C25.5 37 24 37.5 18 37.5C12 37.5 10.5 37 10.5 36L11.5 30.5Z" fill={`url(#glass-${size})`} />

        {/* LED DRLs & Headlight Beams */}
        <rect x="9" y="3.8" width="5.5" height="2" rx="1" fill="#e0f2fe" />
        <rect x="21.5" y="3.8" width="5.5" height="2" rx="1" fill="#e0f2fe" />

        {/* Connected LED Tail-Light Bar */}
        <rect x="9" y="42.2" width="18" height="2" rx="1" fill="#ef4444" />

        {/* OBU Active Enclave Dot */}
        {isHero && <circle cx="18" cy="17.5" r="2" fill={glowColor} />}
      </svg>
    </div>
  );
};
