//QR-код во весь экран для проектора (#/qr), строго по макету docs/design/screens/moves/12-qr.html.
//Код всегда темный на белом в обеих темах, адрес крупно моноширинным под ним
import { useMemo } from 'react';
import { Icon } from '../components/ui.tsx';
import { qrPath } from '../lib/qr.ts';
import { href } from '../lib/router.ts';

export function QrFull() {
  const origin = window.location.origin;
  const displayUrl = origin.replace(/^https?:\/\//, '');
  const qr = useMemo(() => {
    try {
      return qrPath(origin);
    } catch {
      return null;
    }
  }, [origin]);

  return (
    <main className="qr-full">
      <div className="qr-full-top">
        <span className="pill">
          <span className="demo-tag">Демо</span>Панель демо
        </span>
        <a className="btn btn-secondary" href={href({ name: 'demo' })}>
          <Icon id="close" />
          Закрыть
        </a>
      </div>
      <h1 className="qr-full-title">Откройте Демобанк с Верой на своем телефоне</h1>
      {qr && (
        <div className="qr-plate">
          <svg
            className="qr"
            viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
            role="img"
            aria-label={`QR-код адреса ${displayUrl}`}
            shapeRendering="crispEdges"
          >
            <rect x="-4" y="-4" width={qr.size + 8} height={qr.size + 8} fill="#FFFFFF" />
            <path fill="#17161C" d={qr.d} />
          </svg>
        </div>
      )}
      <p className="qr-full-url">{displayUrl}</p>
      <p className="qr-full-note">
        Наведите камеру телефона на код. У каждого телефона своя копия данных, пробуйте что угодно:
        показ это не сломает
      </p>
    </main>
  );
}
