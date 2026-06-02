import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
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
 * Barcode capture. On native (Capacitor) it uses the on-device ML Kit scanner
 * with permission handling; on web — or when the user prefers — it falls back
 * to manual entry. Returns the raw barcode string via onScan.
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
        onScan(code);
      } else {
        setPhase('idle');
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Scan failed');
      setPhase('error');
    }
  }, [onScan]);

  useEffect(() => {
    if (!open) {
      setPhase('idle');
      setManual('');
      setErrMsg('');
      return;
    }
    if (native) {
      void runNativeScan();
    } else {
      setPhase('manual');
    }
  }, [open, native, runNativeScan]);

  const submitManual = () => {
    const code = manual.trim();
    if (code) onScan(code);
  };

  const showManual = phase === 'manual' || !native;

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

          {native && phase === 'denied' && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-center space-y-2">
              <p className="text-xs font-semibold text-amber-800">
                Camera access is off
              </p>
              <p className="text-[11px] text-amber-700">
                Enable the camera for NestNutrin in your device Settings, then
                try again.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runNativeScan()}
              >
                Try again
              </Button>
            </div>
          )}

          {native && phase === 'error' && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-center space-y-2">
              <p className="text-xs font-semibold text-rose-800">
                Couldn't scan
              </p>
              <p className="text-[11px] text-rose-700">{errMsg}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runNativeScan()}
              >
                Try again
              </Button>
            </div>
          )}

          {native && !showManual && (
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => setPhase('manual')}
            >
              <Keyboard size={14} className="mr-1.5" /> Enter manually
            </Button>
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
              {native && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => void runNativeScan()}
                >
                  <Camera size={14} className="mr-1.5" /> Use camera instead
                </Button>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
