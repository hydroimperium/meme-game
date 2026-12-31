import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeProps {
  value: string;
}

export function QrCode({ value }: QrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(value, {
      width: 320,
      margin: 1,
      color: {
        dark: '#0b0b0d',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [value]);

  return (
    <div className="qr-wrap" aria-label="QR-код для входа в комнату">
      {dataUrl && <img src={dataUrl} alt="QR-код комнаты" className="qr-canvas" draggable={false} />}
    </div>
  );
}
