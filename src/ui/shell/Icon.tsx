import type { CSSProperties } from "react";

import {
  ICON_ATLAS,
  ICON_ATLAS_DATA_URI,
  ICON_ATLAS_MANIFEST,
  type IconName,
} from "../../render/three/atlas/manifest";

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly label?: string;
  readonly className?: string;
  readonly title?: string;
}

export function Icon({ name, size = 16, label, className, title }: IconProps) {
  const entry = ICON_ATLAS_MANIFEST[name];
  const scale = size / entry.w;
  const style: CSSProperties = {
    width: size,
    height: size,
    backgroundImage: `url(${ICON_ATLAS_DATA_URI})`,
    backgroundPosition: `-${entry.x * scale}px -${entry.y * scale}px`,
    backgroundRepeat: "no-repeat",
    backgroundSize: `${ICON_ATLAS.width * scale}px ${ICON_ATLAS.height * scale}px`,
  };
  return (
    <span
      className={className ? `ui-icon ${className}` : "ui-icon"}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={title}
      data-atlas="ui-icons"
      data-icon={name}
      style={style}
    />
  );
}
