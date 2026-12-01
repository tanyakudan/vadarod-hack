//SVG-компонент QR-кода на белой подложке для обеих тем (docs/design/screens/moves/README.md)
import { useMemo } from 'react';
import { qrMatrix } from '../lib/qr.ts';

export function QrCode({
  value,
  className = 'qr',
  label,
}: {
  value: string;
  className?: string;
  label?: string;
}) {
  const { size, path } = useMemo(() => {
    const matrix = qrMatrix(value || 'http://localhost:5173');
    const n = matrix.length;
    const cmds: string[] = [];
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (matrix[r]?.[c]) cmds.push(`M${c} ${r}h1v1h-1z`);
      }
    }
    return { size: n, path: cmds.join('') };
  }, [value]);

  return (
    <div className="qr-plate">
      <svg
        className={className}
        viewBox={`-4 -4 ${size + 8} ${size + 8}`}
        role="img"
        aria-label={label ?? `QR-код адреса ${value}`}
        shapeRendering="crispEdges"
      >
        <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#FFFFFF" />
        <path fill="#17161C" d={path} />
      </svg>
    </div>
  );
}
