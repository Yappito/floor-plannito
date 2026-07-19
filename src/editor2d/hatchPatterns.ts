/** Generate SVG <pattern> elements for wall type hatch rendering. */
export function getHatchPatterns(): string {
  return `
    <pattern id="hatch-diagonal" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="10" stroke="#999" strokeWidth="0.5"/>
    </pattern>
    <pattern id="hatch-crosshatch" width="10" height="10" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="10" y2="10" stroke="#999" strokeWidth="0.5"/>
      <line x1="10" y1="0" x2="0" y2="10" stroke="#999" strokeWidth="0.5"/>
    </pattern>
    <pattern id="hatch-dots" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="1" fill="#999"/>
    </pattern>
    <pattern id="hatch-brick" width="16" height="8" patternUnits="userSpaceOnUse">
      <rect x="0" y="0" width="16" height="4" fill="none" stroke="#999" strokeWidth="0.5"/>
      <line x1="8" y1="0" x2="8" y2="4" stroke="#999" strokeWidth="0.5"/>
      <rect x="-8" y="4" width="16" height="4" fill="none" stroke="#999" strokeWidth="0.5"/>
      <line x1="0" y1="4" x2="0" y2="8" stroke="#999" strokeWidth="0.5"/>
    </pattern>
    <pattern id="hatch-solid" width="4" height="4" patternUnits="userSpaceOnUse">
      <rect x="0" y="0" width="4" height="4" fill="#ddd"/>
    </pattern>
  `;
}
