import { useEffect, useState, useMemo, useRef } from 'react';
import { useLocation } from 'wouter';
import * as XLSX from 'xlsx';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChevronLeft, Plus, Trash2, Loader2, Search, Save, Pencil, ScanLine, Download, Upload } from 'lucide-react';
import BarcodeScanner from '@/components/BarcodeScanner';
import IngredientPicker from '@/components/IngredientPicker';
import { lookupBarcode } from '@/lib/ingredientApi';
import { takePricebookPrefill } from '@/lib/ingredientPrefill';

const HIDDEN_SEEDS_KEY = 'pricebook.hiddenSeedIds';
function loadHiddenSeeds(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_SEEDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch { return new Set(); }
}
function saveHiddenSeeds(s: Set<string>) {
  try { localStorage.setItem(HIDDEN_SEEDS_KEY, JSON.stringify([...s])); } catch { /* ignore */ }
}

interface PriceRow {
  id: string;
  user_id: string | null;
  ingredient_name: string;
  ingredient_key: string;
  price: number;
  unit: string;
  currency: string;
}

const UNITS: string[] = ['kg', 'g', 'l', 'ml', 'piece', 'bunch', 'box', 'tray', 'packet', 'dozen', 'pack'];
const CUSTOM_OPT = '__custom__';
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED'];

// Static FX rates expressed as value of 1 currency unit in INR (₹).
// Used for on-the-fly conversion so the entire Price Book renders in the
// user's chosen currency even when individual rows were saved in another.
const FX_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 93,
  EUR: 89,
  GBP: 104,
  AED: 25.34,
};

function convertPrice(amount: number, from: string, to: string): number {
  if (from === to) return amount;
  const fromRate = FX_TO_INR[from] ?? 1;
  const toRate = FX_TO_INR[to] ?? 1;
  return (amount * fromRate) / toRate;
}

async function getToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}

function symbolFor(code: string): string {
  if (code === 'INR') return '₹';
  if (code === 'USD') return '$';
  if (code === 'EUR') return '€';
  if (code === 'GBP') return '£';
  return code + ' ';
}

export default function PriceBook() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { price: string; unit: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [defaultCurrency, setDefaultCurrency] = useState<string>('INR');
  const [hiddenSeeds, setHiddenSeeds] = useState<Set<string>>(() => loadHiddenSeeds());
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<Array<{ row: number; message: string }>>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add new
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newUnit, setNewUnit] = useState<string>('kg');

  // Barcode scanning → prefill the add form's name.
  const [scanOpen, setScanOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);

  // Hand-off from the Home barcode sheet ("Add to Price Book").
  useEffect(() => {
    const p = takePricebookPrefill();
    if (p?.name) {
      setNewName(p.name);
      if (p.defaultUnit && UNITS.includes(p.defaultUnit)) setNewUnit(p.defaultUnit);
    }
  }, []);

  const handleScanned = async (code: string) => {
    setScanOpen(false);
    setScanBusy(true);
    try {
      const res = await lookupBarcode(code);
      const name = res.ingredient?.name ?? res.name ?? '';
      if (name) {
        setNewName(name);
        toast({ title: `Found "${name}" — set its price below` });
      } else {
        toast({ title: 'Product not recognised — enter the name manually', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Lookup failed', variant: 'destructive' });
    } finally {
      setScanBusy(false);
    }
  };

  function handleUnitPick(current: string, next: string, apply: (u: string) => void) {
    if (next === CUSTOM_OPT) {
      const custom = window.prompt('Enter custom unit (e.g. "25 kg", "500g pack", "1L bottle")', current);
      if (custom && custom.trim()) apply(custom.trim().toLowerCase());
    } else {
      apply(next);
    }
  }

  const load = async (): Promise<PriceRow[]> => {
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/pricebook', { headers: { Authorization: `Bearer ${token}` } });
      const json = (await res.json()) as PriceRow[];
      const arr = Array.isArray(json) ? json : [];
      setRows(arr);
      const firstCur = arr[0]?.currency || 'INR';
      setDefaultCurrency(firstCur);
      return arr;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  // All rows the user actually sees (seeds they hid are excluded), ignoring the
  // search box. This is the set we export so Download captures the full list.
  const visibleAll = useMemo(
    () => rows.filter(r => !(r.user_id == null && hiddenSeeds.has(r.id))),
    [rows, hiddenSeeds],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return visibleAll;
    return visibleAll.filter(r => r.ingredient_name.toLowerCase().includes(q));
  }, [visibleAll, search]);

  // Download the full current price list as an .xlsx. Prices are converted into
  // the selected display currency so the file matches what's on screen, and the
  // file doubles as the re-upload template (columns: Ingredient, Price, Unit,
  // Currency). Unpriced rows export with a blank price to invite entry.
  const exportExcel = () => {
    const data = visibleAll.map(r => {
      const unpriced = !(Number(r.price) > 0);
      const converted = convertPrice(Number(r.price) || 0, r.currency, defaultCurrency);
      return {
        Ingredient: r.ingredient_name,
        Price: unpriced ? '' : Number(converted.toFixed(2)),
        Unit: r.unit,
        Currency: defaultCurrency,
      };
    });
    const ws = XLSX.utils.json_to_sheet(data, { header: ['Ingredient', 'Price', 'Unit', 'Currency'] });
    ws['!cols'] = [{ wch: 28 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Price Book');
    XLSX.writeFile(wb, `price-book-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Parse an uploaded .xlsx/.csv and replace the price book with its contents.
  // The most recent upload becomes the source of truth: uploaded items override
  // matching seeds, and seed rows NOT in the file are hidden locally so only the
  // uploaded list remains visible.
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;
    if (!window.confirm('Uploading replaces your current price list with the items in this file. Continue?')) return;
    setImporting(true);
    setImportErrors([]);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) { toast({ title: 'That file has no sheets', variant: 'destructive' }); return; }
      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      const pick = (row: Record<string, unknown>, keys: string[]): unknown => {
        for (const k of Object.keys(row)) {
          if (keys.includes(k.trim().toLowerCase())) return row[k];
        }
        return '';
      };
      // Keep every row that has ANY content (don't drop missing-name rows here —
      // the backend reports them as errors so the user sees what was skipped).
      // Only fully-blank rows are discarded to avoid noise.
      const items = raw
        .map(row => {
          const nameRaw = String(pick(row, ['ingredient', 'name', 'item'])).trim();
          const priceRaw = pick(row, ['price', 'cost', 'rate']);
          const unitRaw = String(pick(row, ['unit', 'per'])).trim();
          const currencyRaw = String(pick(row, ['currency', 'cur'])).trim().toUpperCase();
          const blank = nameRaw === '' && String(priceRaw).trim() === '' && unitRaw === '';
          return {
            blank,
            ingredient_name: nameRaw,
            price: priceRaw,
            unit: unitRaw || 'kg',
            currency: currencyRaw || defaultCurrency,
          };
        })
        .filter(it => !it.blank)
        .map(({ blank: _blank, ...it }) => it);
      if (items.length === 0) {
        toast({ title: 'No ingredients found — check the column headers', variant: 'destructive' });
        return;
      }
      const token = await getToken();
      const res = await fetch('/api/pricebook/import', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const j = (await res.json().catch(() => ({}))) as { imported?: number; errors?: Array<{ row: number; message: string }>; error?: string; rows?: PriceRow[] };
      // Surface row-level problems whether the import partly succeeded or was
      // fully rejected (a 400 still carries the per-row errors).
      setImportErrors(Array.isArray(j.errors) ? j.errors : []);
      if (!res.ok) {
        toast({ title: j.error ? String(j.error) : 'Import failed', variant: 'destructive' });
        return;
      }
      // Apply the refreshed list the import returned (deterministic — no extra
      // reload race); fall back to a fetch only if the response omitted rows.
      const fresh = Array.isArray(j.rows) ? j.rows : await load();
      if (Array.isArray(j.rows)) {
        setRows(fresh);
        setDefaultCurrency(fresh[0]?.currency || 'INR');
      }
      // Make the uploaded list the visible one: hide every remaining seed so only
      // the user's uploaded rows show (matching seeds are already overridden).
      const seedIds = fresh.filter(r => r.user_id == null).map(r => r.id);
      const hs = new Set(seedIds);
      setHiddenSeeds(hs);
      saveHiddenSeeds(hs);
      const imported = j.imported ?? 0;
      const skipped = Array.isArray(j.errors) ? j.errors.length : 0;
      toast({
        title: `Imported ${imported} item${imported === 1 ? '' : 's'}${skipped ? ` · ${skipped} row${skipped === 1 ? '' : 's'} skipped` : ''}`,
      });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Could not read that file', variant: 'destructive' });
    } finally {
      setImporting(false);
    }
  };

  const saveRow = async (row: PriceRow) => {
    const draft = drafts[row.id];
    if (!draft) return;
    const price = Number(draft.price);
    if (!Number.isFinite(price) || price < 0) {
      toast({ title: 'Enter a valid non-negative price', variant: 'destructive' });
      return;
    }
    setSavingId(row.id);
    try {
      const token = await getToken();
      const res = await fetch(`/api/pricebook/${row.id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ price, unit: draft.unit, currency: defaultCurrency }),
      });
      if (!res.ok) {
        const j: unknown = await res.json().catch(() => ({}));
        toast({ title: j && typeof j === 'object' && 'error' in j ? String((j as { error: unknown }).error) : 'Save failed', variant: 'destructive' });
        return;
      }
      toast({ title: 'Saved' });
      setDrafts(d => { const n = { ...d }; delete n[row.id]; return n; });
      void load();
    } finally {
      setSavingId(null);
    }
  };

  const addRow = async () => {
    const name = newName.trim();
    const price = Number(newPrice);
    if (!name) { toast({ title: 'Name required', variant: 'destructive' }); return; }
    if (!Number.isFinite(price) || price < 0) { toast({ title: 'Valid price required', variant: 'destructive' }); return; }
    const token = await getToken();
    const res = await fetch('/api/pricebook', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredient_name: name, price, unit: newUnit, currency: defaultCurrency }),
    });
    if (!res.ok) {
      const j: unknown = await res.json().catch(() => ({}));
      toast({ title: j && typeof j === 'object' && 'error' in j ? String((j as { error: unknown }).error) : 'Add failed', variant: 'destructive' });
      return;
    }
    setNewName(''); setNewPrice(''); setNewUnit('kg');
    toast({ title: 'Added' });
    void load();
  };

  const deleteRow = async (row: PriceRow) => {
    if (!window.confirm(`Delete "${row.ingredient_name}" from your price book?`)) return;
    // Seed rows are shared defaults — backend refuses to delete. Hide locally instead.
    if (row.user_id == null) {
      const next = new Set(hiddenSeeds); next.add(row.id);
      setHiddenSeeds(next); saveHiddenSeeds(next);
      toast({ title: 'Hidden from your list' });
      return;
    }
    const token = await getToken();
    const res = await fetch(`/api/pricebook/${row.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      const j: unknown = await res.json().catch(() => ({}));
      toast({ title: j && typeof j === 'object' && 'error' in j ? String((j as { error: unknown }).error) : 'Delete failed', variant: 'destructive' });
      return;
    }
    void load();
  };

  const renameRow = async (row: PriceRow) => {
    const next = window.prompt('Rename ingredient', row.ingredient_name);
    if (!next) return;
    const name = next.trim();
    if (!name || name.toLowerCase() === row.ingredient_name.toLowerCase()) return;
    const token = await getToken();
    // POST creates a new user-owned entry under the new name (price/unit preserved,
    // converted into the currently-displayed currency).
    const price = convertPrice(Number(row.price) || 0, row.currency, defaultCurrency);
    const res = await fetch('/api/pricebook', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredient_name: name, price, unit: row.unit, currency: defaultCurrency }),
    });
    if (!res.ok) {
      const j: unknown = await res.json().catch(() => ({}));
      toast({ title: j && typeof j === 'object' && 'error' in j ? String((j as { error: unknown }).error) : 'Rename failed', variant: 'destructive' });
      return;
    }
    // Remove the old row: delete if user-owned, hide locally if seed.
    if (row.user_id == null) {
      const hs = new Set(hiddenSeeds); hs.add(row.id);
      setHiddenSeeds(hs); saveHiddenSeeds(hs);
    } else {
      await fetch(`/api/pricebook/${row.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    }
    toast({ title: 'Renamed' });
    void load();
  };

  return (
    <div className="px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-4 space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => navigate('/app/import')} className="p-1.5 rounded-lg hover:bg-muted">
          <ChevronLeft size={18} />
        </button>
        <h1 className="text-lg font-bold flex-1">Price Book</h1>
        <select
          value={defaultCurrency}
          onChange={e => setDefaultCurrency(e.target.value)}
          className="text-xs font-semibold border border-border rounded-lg px-2 py-1.5 bg-card"
          aria-label="Currency"
        >
          {CURRENCIES.map(c => <option key={c} value={c}>{symbolFor(c).trim()} {c}</option>)}
        </select>
      </div>

      {/* Bulk Excel import / export */}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 h-9 text-xs gap-1.5"
          onClick={exportExcel}
          disabled={loading || importing || visibleAll.length === 0}
        >
          <Download size={14} /> Download Excel
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 h-9 text-xs gap-1.5"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
        >
          {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload Excel
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={e => void onFile(e)}
        />
      </div>

      {/* Row-level import problems — shown until the next upload or dismissal */}
      {importErrors.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/60 px-3 py-2.5 text-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="font-semibold text-amber-800">
              {importErrors.length} row{importErrors.length === 1 ? '' : 's'} skipped during import
            </span>
            <button
              onClick={() => setImportErrors([])}
              className="text-amber-700 hover:text-amber-900 text-[11px] font-medium"
            >
              Dismiss
            </button>
          </div>
          <ul className="space-y-0.5 max-h-32 overflow-y-auto pr-1">
            {importErrors.slice(0, 50).map((err, i) => (
              <li key={i} className="text-amber-800/90">
                <span className="font-medium">Row {err.row}:</span> {err.message}
              </li>
            ))}
            {importErrors.length > 50 && (
              <li className="text-amber-700 italic">…and {importErrors.length - 50} more</li>
            )}
          </ul>
        </div>
      )}

      {/* Add new */}
      <Card className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold">Add ingredient price</Label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={() => setScanOpen(true)}
            disabled={scanBusy}
          >
            {scanBusy ? <Loader2 size={13} className="animate-spin mr-1" /> : <ScanLine size={13} className="mr-1" />}
            Scan
          </Button>
        </div>
        <IngredientPicker
          placeholder="Search shared library…"
          onSelect={(ing) => setNewName(ing.name)}
        />
        <div className="grid grid-cols-12 gap-2">
          <Input className="col-span-5 h-9 text-sm" placeholder="Ingredient" value={newName} onChange={e => setNewName(e.target.value)} />
          <Input className="col-span-3 h-9 text-sm tabular-nums" type="number" min="0" step="0.01" placeholder="Price" value={newPrice} onChange={e => setNewPrice(e.target.value)} />
          <select
            className="col-span-2 h-9 text-xs border border-input rounded-md bg-card"
            value={UNITS.includes(newUnit) ? newUnit : CUSTOM_OPT}
            onChange={e => handleUnitPick(newUnit, e.target.value, setNewUnit)}
            aria-label="Unit"
          >
            {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
            {!UNITS.includes(newUnit) && <option value={newUnit}>{newUnit}</option>}
            <option value={CUSTOM_OPT}>Custom…</option>
          </select>
          <Button onClick={() => void addRow()} className="col-span-2 h-9 px-2 active:scale-[0.97] transition-transform"><Plus size={14} /></Button>
        </div>
      </Card>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search…" className="pl-9 h-10 rounded-xl text-sm" />
      </div>

      {/* List */}
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="animate-spin text-secondary" /></div>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-6">No matches.</p>
      ) : (
        <>
          {/* Column headers */}
          <div className="flex items-center gap-2 px-3 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <div className="flex-1">Ingredient</div>
            <div className="w-20 text-right">Price ({symbolFor(defaultCurrency).trim()})</div>
            <div className="w-16 text-center">Per</div>
            <div className="w-8 text-center">Save</div>
            <div className="w-6 text-center">Edit</div>
            <div className="w-6 text-center">Del</div>
          </div>
          <div className="space-y-1.5">
            {filtered.map(r => {
              const draft = drafts[r.id];
              // Convert the stored price into the user's chosen currency so
              // the whole list reads in one currency (e.g. AED). Editing in
              // draft uses the converted value as the baseline.
              const unpriced = !(Number(r.price) > 0); // price=0 sentinel = needs price
              const convertedPrice = convertPrice(Number(r.price) || 0, r.currency, defaultCurrency);
              const convertedStr = unpriced ? '' : convertedPrice.toFixed(2);
              const priceVal = draft?.price ?? convertedStr;
              const unitVal = draft?.unit ?? r.unit;
              const dirty = draft !== undefined
                ? (priceVal !== convertedStr || unitVal !== r.unit)
                : (!unpriced && r.currency !== defaultCurrency); // currency-mismatched rows need a one-time save to sync
              return (
                <div key={r.id} className="flex items-center gap-2 bg-muted/30 rounded-xl px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{r.ingredient_name}</div>
                    <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                      {unpriced ? (
                        <span className="text-amber-700">needs price — tap to set</span>
                      ) : r.currency !== defaultCurrency && (
                        <span className="text-amber-700">
                          was {symbolFor(r.currency).trim()}{Number(r.price).toFixed(2)} {r.currency}
                        </span>
                      )}
                      {r.user_id == null && <span className="text-[9px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-full">seed</span>}
                    </div>
                  </div>
                  <Input
                    type="number" min="0" step="0.01"
                    placeholder={unpriced ? '—' : ''}
                    className={`h-8 w-20 rounded-lg text-xs text-right tabular-nums ${unpriced ? 'border-amber-300 bg-amber-50/40' : ''}`}
                    value={priceVal}
                    onChange={e => setDrafts(d => ({ ...d, [r.id]: { price: e.target.value, unit: unitVal } }))}
                  />
                  <select
                    className="h-8 w-16 text-xs border border-input rounded-md bg-card px-1"
                    value={UNITS.includes(unitVal) ? unitVal : CUSTOM_OPT}
                    onChange={e => handleUnitPick(unitVal, e.target.value, (u) =>
                      setDrafts(d => ({ ...d, [r.id]: { price: priceVal, unit: u } }))
                    )}
                    aria-label="Unit"
                  >
                    {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                    {!UNITS.includes(unitVal) && <option value={unitVal}>{unitVal}</option>}
                    <option value={CUSTOM_OPT}>Custom…</option>
                  </select>
                  <Button
                    size="sm" variant={dirty ? 'default' : 'outline'}
                    disabled={!dirty || savingId === r.id}
                    onClick={() => void saveRow(r)}
                    className="h-8 w-8 px-0"
                    title={dirty ? `Save in ${defaultCurrency}` : 'No changes'}
                  >
                    {savingId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                  </Button>
                  <button
                    onClick={() => void renameRow(r)}
                    className="text-muted-foreground hover:text-foreground p-1"
                    aria-label="Edit name"
                    title="Rename"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => void deleteRow(r)}
                    className="text-muted-foreground hover:text-destructive p-1"
                    aria-label="Delete"
                    title={r.user_id == null ? 'Hide from your list' : 'Delete'}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      <BarcodeScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={(code) => void handleScanned(code)}
        title="Scan to add a price"
      />
    </div>
  );
}
