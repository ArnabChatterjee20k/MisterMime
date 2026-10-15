type IconProps = { size?: number; color?: string; width?: number };

function Icon({ size = 17, color = "#C8C8CE", width = 1.8, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const GridIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
  </Icon>
);

export const BroadcastIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="2" />
    <path d="M7.8 16.2a6 6 0 0 1 0-8.4" />
    <path d="M16.2 7.8a6 6 0 0 1 0 8.4" />
    <path d="M4.9 19.1a10 10 0 0 1 0-14.2" />
    <path d="M19.1 4.9a10 10 0 0 1 0 14.2" />
  </Icon>
);

export const BellIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </Icon>
);

export const SearchIcon = (p: IconProps) => (
  <Icon size={15} color="#8B8B94" width={2} {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Icon>
);

export const ChevronDown = (p: IconProps) => (
  <Icon size={14} color="#8B8B94" width={2} {...p}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);

export const ChevronRight = (p: IconProps) => (
  <Icon size={14} color="#6B6B73" width={2} {...p}>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);

export const ArrowUpRight = (p: IconProps) => (
  <Icon size={13} width={2.4} {...p}>
    <path d="M7 17L17 7" />
    <path d="M9 7h8v8" />
  </Icon>
);

export const SendIcon = (p: IconProps) => (
  <Icon size={17} width={2.2} {...p}>
    <path d="M12 19V5" />
    <path d="M6 11l6-6 6 6" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon size={14} color="#4ADE80" width={2.4} {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);
