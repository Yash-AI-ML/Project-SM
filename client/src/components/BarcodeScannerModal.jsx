import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X, Camera, Keyboard } from 'lucide-react';

export default function BarcodeScannerModal({ isOpen, onClose, onDetected }) {
  const [error, setError] = useState('');
  const [manualCode, setManualCode] = useState('');
  const scannerRef = useRef(null);
  const regionId = 'barcode-reader-region';

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setError('');
    const html5Qr = new Html5Qrcode(regionId);
    scannerRef.current = html5Qr;

    html5Qr
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 150 } },
        (decodedText) => {
          if (!active) return;
          active = false;
          html5Qr.stop().catch(() => {}).finally(() => {
            onDetected(decodedText);
            onClose();
          });
        },
        () => {}
      )
      .catch((err) => {
        if (active) setError(`Camera unavailable (${err?.message || 'grant camera permission or enter code manually'}).`);
      });

    return () => {
      active = false;
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold">
            <Camera className="w-5 h-5 text-emerald-400" />
            Barcode / QR Scanner
          </div>
          <button onClick={onClose} className="p-1 hover:bg-white/10 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div id={regionId} className="w-full min-h-[220px] rounded-xl overflow-hidden bg-slate-100 border border-slate-200" />
          {error && <p className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">{error}</p>}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                onDetected(manualCode.trim());
                setManualCode('');
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Keyboard className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                autoFocus
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Or type / USB-scan barcode (e.g. 8901725123451)"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="px-4 py-2 bg-emerald-600 text-white text-sm font-semibold rounded-lg">
              Use
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
