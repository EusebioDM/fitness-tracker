import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, ScanBarcode, Search, X } from 'lucide-react';
import { getLocalDateStr, getLocalTimeStr } from '../../lib/leanBulk';
import type { NutritionEntry } from '../../types/fitness';

interface BarcodeScannerModalProps {
  onLog: (entry: NutritionEntry) => Promise<void>;
  onClose: () => void;
}

interface ScannedProduct {
  ean: string;
  name: string;
  brand: string;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  defaultGrams: number;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): {
    detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
  };
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({ onLog, onClose }) => {
  const [eanInput, setEanInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported] = useState<boolean>(
    () => typeof window !== 'undefined' && 'BarcodeDetector' in window && Boolean(navigator.mediaDevices?.getUserMedia),
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [product, setProduct] = useState<ScannedProduct | null>(null);
  const [grams, setGrams] = useState('100');
  const [saving, setSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const startTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const stopCamera = () => {
    if (startTimerRef.current) {
      window.clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
    if (scanLoopRef.current) {
      window.clearInterval(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (mountedRef.current) {
      setCameraActive(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('keydown', onKeyDown);
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const lookupBarcode = async (rawCode: string) => {
    const code = rawCode.replace(/\D/g, '').trim();
    if (code.length < 6) {
      setLookupError('Enter a valid 8–14 digit barcode (EAN/UPC).');
      return;
    }

    stopCamera();
    setEanInput(code);
    setLoading(true);
    setLookupError(null);
    setProduct(null);

    try {
      const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands,nutriments,serving_quantity,quantity`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Open Food Facts returned HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        status?: number;
        product?: {
          product_name?: string;
          brands?: string;
          serving_quantity?: number | string;
          nutriments?: Record<string, number | string>;
        };
      };

      if (!mountedRef.current) return;

      if (json.status !== 1 || !json.product) {
        setLookupError(`Product not found for barcode ${code}. Try manual entry instead.`);
        return;
      }

      const p = json.product;
      const n = p.nutriments || {};
      const kcal =
        Number(n['energy-kcal_100g']) ||
        (Number(n['energy-kj_100g']) ? Math.round(Number(n['energy-kj_100g']) / 4.184) : 0);
      const protein = Number(n.proteins_100g) || 0;
      const carbs = Number(n.carbohydrates_100g) || 0;
      const fat = Number(n.fat_100g) || 0;
      const servingQty = Number(p.serving_quantity);
      const defaultG = isFinite(servingQty) && servingQty > 0 && servingQty <= 1000 ? Math.round(servingQty) : 100;

      const found: ScannedProduct = {
        ean: code,
        name: p.product_name?.trim() || `Product ${code}`,
        brand: p.brands?.trim() || '',
        kcalPer100g: Math.round(kcal),
        proteinPer100g: Math.round(protein * 10) / 10,
        carbsPer100g: Math.round(carbs * 10) / 10,
        fatPer100g: Math.round(fat * 10) / 10,
        defaultGrams: defaultG,
      };
      setProduct(found);
      setGrams(String(defaultG));
    } catch (err) {
      if (mountedRef.current) {
        setLookupError(err instanceof Error ? err.message : 'Failed to reach Open Food Facts');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!cameraSupported) {
      setCameraError('Live barcode camera is not supported in this browser. Type the EAN below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);

      // Attach stream after render tick
      startTimerRef.current = window.setTimeout(async () => {
        if (!mountedRef.current || !videoRef.current || !streamRef.current) return;
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch {
          return;
        }
        if (!mountedRef.current) return;

        const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
          .BarcodeDetector;
        if (!Detector) return;

        const detector = new Detector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });

        scanLoopRef.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              void lookupBarcode(codes[0].rawValue);
            }
          } catch {
            // Frame detection hiccup — keep scanning
          }
        }, 350);
      }, 60);
    } catch (err) {
      stopCamera();
      if (mountedRef.current) {
        setCameraError(
          err instanceof Error ? err.message : 'Camera permission denied. Type the EAN manually.',
        );
      }
    }
  };

  const parsedGrams = Number(grams.replace(',', '.'));
  const gramsNum = Number.isFinite(parsedGrams) && parsedGrams > 0 ? Math.min(5000, parsedGrams) : 100;
  const scale = gramsNum / 100;

  const handleLogProduct = async () => {
    if (!product) return;
    setSaving(true);
    try {
      const entry: NutritionEntry = {
        id: `meal_${Date.now()}`,
        date: getLocalDateStr(),
        time: getLocalTimeStr(),
        meal_name: product.brand ? `${product.brand} ${product.name}` : product.name,
        calories: Math.round(product.kcalPer100g * scale),
        protein_g: Math.round(product.proteinPer100g * scale * 10) / 10,
        carbs_g: Math.round(product.carbsPer100g * scale * 10) / 10,
        fat_g: Math.round(product.fatPer100g * scale * 10) / 10,
        source: 'barcode',
        confidence: 'high',
        notes: `${gramsNum}g; EAN ${product.ean} (Open Food Facts)`,
      };
      await onLog(entry);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Barcode Lookup"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#12161C] p-4 pb-8 sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-bold text-slate-50">Barcode Lookup</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/8 text-slate-300"
            aria-label="Close barcode modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Camera preview (when active) */}
        {cameraActive ? (
          <div className="relative mt-3 overflow-hidden rounded-2xl border border-emerald-500/30 bg-black">
            <video ref={videoRef} playsInline muted className="h-52 w-full object-cover" />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-emerald-400/80 shadow-[0_0_12px_#10b981]" />
            <button
              type="button"
              onClick={stopCamera}
              className="absolute right-2.5 top-2.5 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-medium text-slate-200"
            >
              Stop Camera
            </button>
          </div>
        ) : (
          cameraSupported && (
            <button
              type="button"
              onClick={startCamera}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/12 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <Camera className="h-4 w-4" />
              Scan with Rear Camera
            </button>
          )
        )}

        {cameraError && (
          <p className="mt-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            {cameraError}
          </p>
        )}

        {/* Manual EAN search (universal fallback for iOS & desktop) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupBarcode(eanInput);
          }}
          className="mt-3 flex gap-2"
        >
          <input
            type="text"
            inputMode="numeric"
            value={eanInput}
            onChange={(e) => setEanInput(e.target.value)}
            placeholder="Enter EAN / UPC (e.g. 4260654141840)"
            className="h-11 flex-1 rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !eanInput.trim()}
            className="flex h-11 items-center gap-1.5 rounded-xl bg-white/10 px-4 text-xs font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-40"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            Lookup
          </button>
        </form>

        {lookupError && (
          <p className="mt-3 rounded-xl bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
            {lookupError}
          </p>
        )}

        {product && (
          <div className="surface-inset mt-4 space-y-3 rounded-2xl p-4">
            <div>
              {product.brand && (
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {product.brand}
                </div>
              )}
              <div className="text-sm font-bold text-slate-50">{product.name}</div>
              <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                Per 100g: {product.kcalPer100g} kcal · P {product.proteinPer100g}g · C{' '}
                {product.carbsPer100g}g · F {product.fatPer100g}g
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="barcode-portion-grams" className="text-xs font-medium text-slate-300">
                Portion (g / ml)
              </label>
              <input
                id="barcode-portion-grams"
                type="number"
                inputMode="decimal"
                min="1"
                max="3000"
                value={grams}
                onChange={(e) => setGrams(e.target.value)}
                className="h-10 w-24 rounded-xl border border-white/10 bg-[#0B0D10] px-3 text-center font-mono-num text-sm font-semibold text-slate-100"
              />
              <div className="flex gap-1">
                {[50, 100, 150].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setGrams(String(preset))}
                    className="rounded-lg bg-white/6 px-2 py-1 font-mono-num text-[11px] text-slate-300 hover:bg-white/12"
                  >
                    {preset}g
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 rounded-xl bg-white/[0.03] p-2.5 text-center font-mono-num">
              <div>
                <div className="text-[10px] text-slate-500">KCAL</div>
                <div className="text-sm font-bold text-emerald-400">
                  {Math.round(product.kcalPer100g * scale)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">PRO</div>
                <div className="text-sm font-bold text-sky-400">
                  {(product.proteinPer100g * scale).toFixed(1)}g
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">CARB</div>
                <div className="text-sm font-semibold text-slate-200">
                  {(product.carbsPer100g * scale).toFixed(1)}g
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">FAT</div>
                <div className="text-sm font-semibold text-slate-200">
                  {(product.fatPer100g * scale).toFixed(1)}g
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleLogProduct}
              className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-50"
            >
              <Check className="h-4 w-4 stroke-[2.5]" />
              {saving ? 'Logging…' : 'Log to Today'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
