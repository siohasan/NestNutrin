import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { IScannerControls } from '@zxing/browser';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, ScanLine, Keyboard, Camera } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
  title?: string;
}

type Phase = 'idle' | 'scanning' | 'denied' | 'error' | 'manual';

/**
 * Barcode capture. On native (Capacitor) it uses the on-device ML Kit scanner;
 * on the web it uses the device camera via ZXing (getUserMedia). When the
 * camera is unavailable, blocked, or the user prefers, it falls back to manual
 * entry. Returns the raw barcode string via onScan.
 */
export default function BarcodeScanner({
  open,
  onClose,
  onScan,
  title = 'Scan barcode',
}: Props) {
  const native = Capacitor.isNativePlatform();
  const [phase, setPhase] = useState<Phase>('idle');
  const [manual, setManual] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const handledRef = useRef(false);

  const runNativeScan = useCallback(async () => {
    setErrMsg('');
    try {
      const { BarcodeScanner } = await import(
        '@capacitor-mlkit/barcode-scanning'
      );
      const { supported } = await BarcodeScanner.isSupported();
      if (!supported) {
        setPhase('manual');
        return;
      }

      let status = (await BarcodeScanner.checkPermissions()).camera;
      if (status === 'prompt' || status === 'prompt-with-rationale') {
        status = (await BarcodeScanner.requestPermissions()).camera;
      }
      if (status !== 'granted') {
        setPhase('denied');
        return;
      }

      // Android downloads the ML Kit scanner module on first use.
      if (Capacitor.getPlatform() === 'android') {
        const { available } =
          await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
        if (!available) {
          setPhase('scanning');
          setErrMsg('Preparing scanner… this can take a moment the first time.');
          try {
            await BarcodeScanner.installGoogleBarcodeScannerModule();
          } catch {
            /* scan() will surface a clearer error if it truly failed */
          }
        }
      }

      setPhase('scanning');
      setErrMsg('');
      const { barcodes } = await BarcodeScanner.scan();
      const code = barcodes?.[0]?.rawValue?.trim();
      if (code) {
        if (handledRef.current) return;
        handledRef.current = true;
        onScan(code);
      } else {
        setPhase('idle');
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Scan failed');
      setPhase('error');
    }
  }, [onScan]);

  const stopWebScan = useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {
      /* already stopped */
    }
    controlsRef.current = null;
  }, []);

  // Decide what to do whenever the sheet opens or closes.
  useEffect(() => {
    if (!open) {
      stopWebScan();
      setPhase('idle');
      setManual('');
      setErrMsg('');
      return;
    }
    handledRef.current = false;
    if (native) {
      void runNativeScan();
      return;
    }
    // Web: camera streaming needs a secure context + getUserMedia.
    const hasCamera =
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      (window.isSecureContext ?? true);
    setPhase(hasCamera ? 'scanning' : 'manual');
  }, [open, native, runNativeScan, stopWebScan]);

  // Start the web camera scan once the <video> element is rendered.
  useEffect(() => {
    if (native || !open || phase !== 'scanning') return;
    let cancelled = false;

    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const { DecodeHintType, BarcodeFormat } = await import('@zxing/library');
        // Constrain to the 1D retail symbologies printed on groceries and add
        // TRY_HARDER — this is far more reliable than the default all-format
        // scan, especially for EAN-13 on curved/glossy packaging in Safari.
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 120,
          delayBetweenScanSuccess: 500,
        });
        const el = videoRef.current;
        if (!el) return;
        const controls = await reader.decodeFromConstraints(
          {
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
          },
          el,
          (result) => {
            if (!result || handledRef.current) return;
            const code = result.getText().trim();
            if (code) {
              handledRef.current = true;
              stopWebScan();
              onScan(code);
            }
          },
        );
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
      } catch (e) {
        if (cancelled) return;
        const name = e instanceof Error ? e.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setPhase('denied');
        } else if (
          name === 'NotFoundError' ||
          name === 'OverconstrainedError' ||
          name === 'NotReadableError'
        ) {
          setErrMsg('No usable camera — enter the barcode number instead.');
          setPhase('manual');
        } else {
          setErrMsg(e instanceof Error ? e.message : 'Camera failed');
          setPhase('error');
        }
      }
    })();

    return () => {
      cancelled = true;
      stopWebScan();
    };
  }, [native, open, phase, onScan, stopWebScan]);

  const submitManual = () => {
    const code = manual.trim();
    if (code) onScan(code);
  };

  const goManual = () => {
    stopWebScan();
    setPhase('manual');
  };

  const retryScan = () => {
    setErrMsg('');
    setPhase('scanning');
  };

  const showManual = phase === 'manual';

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="bottom" className="rounded-t-3xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <ScanLine size={18} /> {title}
          </SheetTitle>
          <SheetDescription>
            Point your camera at a product barcode, or type the number by hand.
          </SheetDescription>
        </SheetHeader>

        <div className="py-4 space-y-4">
          {native && phase === 'scanning' && (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <Loader2 className="animate-spin text-emerald-600" size={28} />
              <p className="text-xs text-muted-foreground">
                {errMsg || 'Opening camera…'}
              </p>
            </div>
          )}

          {!native && phase === 'scanning' && (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3]">
                <video
                  ref={videoRef}
                  className="h-full w-full object-cover"
                  muted
                  playsInline
                  autoPlay
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-24 w-3/4 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
                </div>
              </div>
              <p className="text-center text-xs text-muted-foreground">
                Hold the barcode steady inside the frame.
              </p>
              <Button variant="ghost" className="w-full" onClick={goManual}>
                <Keyboard size={14} className="mr-1.5" /> Enter manually
              </Button>
            </div>
          )}

          {phase === 'denied' && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-center space-y-2">
              <p className="text-xs font-semibold text-amber-800">
                Camera access is off
              </p>
              <p className="text-[11px] text-amber-700">
                {native
                  ? 'Enable the camera for NestNutrin in your device Settings, then try again.'
                  : 'Allow camera access for this site in your browser settings, then try again.'}
              </p>
              <div className="flex justify-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => (native ? void runNativeScan() : retryScan())}
                >
                  Try again
                </Button>
                <Button size="sm" variant="ghost" onClick={goManual}>
                  Enter manually
                </Button>
              </div>
            </div>
          )}

          {phase === 'error' && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-center space-y-2">
              <p className="text-xs font-semibold text-rose-800">
                Couldn't scan
              </p>
              <p className="text-[11px] text-rose-700">{errMsg}</p>
              <div className="flex justify-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => (native ? void runNativeScan() : retryScan())}
                >
                  Try again
                </Button>
                <Button size="sm" variant="ghost" onClick={goManual}>
                  Enter manually
                </Button>
              </div>
            </div>
          )}

          {showManual && (
            <div className="space-y-2">
              <label className="text-xs font-semibold">Barcode number</label>
              <div className="flex gap-2">
                <Input
                  value={manual}
                  inputMode="numeric"
                  autoFocus
                  placeholder="e.g. 8901234567890"
                  onChange={(e) => setManual(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitManual();
                  }}
                  className="h-10 rounded-xl text-sm"
                />
                <Button
                  onClick={submitManual}
                  disabled={!manual.trim()}
                  className="h-10"
                >
                  Go
                </Button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => (native ? void runNativeScan() : retryScan())}
              >
                <Camera size={14} className="mr-1.5" /> Use camera instead
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
