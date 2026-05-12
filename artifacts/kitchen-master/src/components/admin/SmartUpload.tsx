import React, { useCallback, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload, FileSpreadsheet, CheckCircle2, X, Loader2, Table2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';

async function getToken(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}

type UploadType = 'recipes' | 'provision';

interface ColDef {
  field: string;
  label: string;
  alias?: string;
  skip?: boolean;
  transform?: (v: string) => unknown;
}

const dietTransform = (v: string) => v ? v.split(/[;,]/).map(s => s.trim()).filter(Boolean) : [];
const instrTransform = (v: string) => v ? v.split(/\n/).map(s => s.trim()).filter(Boolean) : [];
const ingrTransform  = (v: string) => v ? v.split(/\n|;/).map(s => s.trim()).filter(Boolean) : [];
const prepTransform  = (v: string) => { const n = v.match(/\d+/)?.[0]; return n ? parseInt(n) : null; };

const RECIPE_COLS: Record<string, ColDef> = {
  // Primary name aliases (including user's "Recipie" typo)
  name:           { field: 'name',         label: 'Name' },
  recipe:         { field: 'name',         label: 'Recipe → name', alias: 'name' },
  recipie:        { field: 'name',         label: 'Recipie → name', alias: 'name' },
  recipe_name:    { field: 'name',         label: 'Recipe Name → name', alias: 'name' },
  title:          { field: 'name',         label: 'Title → name', alias: 'name' },
  // Description — accepted but skipped (no DB field)
  description:    { field: '__skip__',     label: 'Description', skip: true },
  desc:           { field: '__skip__',     label: 'Desc', skip: true },
  // Cuisine / course / diet
  cuisine:        { field: 'cuisine',      label: 'Cuisine' },
  course:         { field: 'course',       label: 'Course' },
  diet:           { field: 'diet_types',   label: 'Diet → diet_types', alias: 'diet_types', transform: dietTransform },
  diet_types:     { field: 'diet_types',   label: 'Diet Types', transform: dietTransform },
  diet_type:      { field: 'diet_types',   label: 'Diet Type → diet_types', alias: 'diet_types', transform: dietTransform },
  // Prep time
  prep_time:      { field: 'prep_time',    label: 'Prep Time', transform: prepTransform },
  prep_time_mins: { field: 'prep_time',    label: 'Prep Time (mins) → prep_time', alias: 'prep_time', transform: prepTransform },
  time:           { field: 'prep_time',    label: 'Time → prep_time', alias: 'prep_time', transform: prepTransform },
  servings:       { field: 'servings',     label: 'Servings', transform: (v: string) => parseInt(v) || null },
  cost:           { field: 'cost',         label: 'Cost (per serving)', transform: (v: string) => { const n = Number(v); return v.trim() === '' || !Number.isFinite(n) ? null : n; } },
  cost_per_serving: { field: 'cost',       label: 'Cost / serving → cost', alias: 'cost', transform: (v: string) => { const n = Number(v); return v.trim() === '' || !Number.isFinite(n) ? null : n; } },
  price:          { field: 'cost',         label: 'Price → cost', alias: 'cost', transform: (v: string) => { const n = Number(v); return v.trim() === '' || !Number.isFinite(n) ? null : n; } },
  // Ingredients
  ingredients:    { field: 'ingredients',  label: 'Ingredients', transform: ingrTransform },
  ingredient:     { field: 'ingredients',  label: 'Ingredient → ingredients', alias: 'ingredients', transform: ingrTransform },
  // Instructions — both singular and plural
  instructions:   { field: 'instructions', label: 'Instructions', transform: instrTransform },
  instruction:    { field: 'instructions', label: 'Instruction → instructions', alias: 'instructions', transform: instrTransform },
  steps:          { field: 'instructions', label: 'Steps → instructions', alias: 'instructions', transform: instrTransform },
  method:         { field: 'instructions', label: 'Method → instructions', alias: 'instructions', transform: instrTransform },
  // Extras
  emoji:          { field: 'emoji',        label: 'Emoji' },
  youtube_link:   { field: 'youtube_link', label: 'YouTube' },
  channel:        { field: 'channel',      label: 'Channel' },
  subscribers:    { field: 'subscribers',  label: 'Subscribers' },
};

const PROVISION_COLS: Record<string, ColDef> = {
  name:     { field: 'name',     label: 'Name' },
  category: { field: 'category', label: 'Category' },
  unit:     { field: 'unit',     label: 'Unit' },
  brand:    { field: 'brand',    label: 'Brand' },
  qty:      { field: '__skip__', label: 'Qty', skip: true },
  quantity: { field: '__skip__', label: 'Quantity', skip: true },
};

function normalizeKey(k: string) {
  return k.toLowerCase().replace(/[\s_\-]+/g, '_').trim();
}

function parseFile(file: File): Promise<Record<string, string>[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, string>>(ws, { defval: '' });
        resolve(rows);
      } catch (err) { reject(err); }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

function transformRows(rawRows: Record<string, string>[], colMap: Record<string, ColDef>) {
  return rawRows.map(row => {
    const out: Record<string, unknown> = {};
    for (const [rawKey, rawVal] of Object.entries(row)) {
      const key = normalizeKey(rawKey);
      const def = colMap[key];
      if (!def || def.skip) continue;
      const val = String(rawVal ?? '').trim();
      out[def.field] = def.transform ? def.transform(val) : (val || null);
    }
    return out;
  });
}

interface ParsedState {
  rawRows: Record<string, string>[];
  detectedKeys: string[];
  fileName: string;
  totalRows: number;
}

function ColTag({ rawKey, type }: { rawKey: string; type: UploadType }) {
  const key = normalizeKey(rawKey);
  const colMap = type === 'recipes' ? RECIPE_COLS : PROVISION_COLS;
  const def = colMap[key];

  if (!def) {
    return (
      <Badge variant="outline" className="text-[10px] px-2 py-0.5 text-muted-foreground border-border/50 line-through">
        {rawKey}
      </Badge>
    );
  }
  if (def.skip) {
    return (
      <Badge variant="outline" className="text-[10px] px-2 py-0.5 text-muted-foreground border-border/50 line-through opacity-50">
        {rawKey}
      </Badge>
    );
  }
  if (def.alias) {
    return (
      <Badge className="text-[10px] px-2 py-0.5 bg-amber-100 text-amber-700 border-amber-200 border">
        {rawKey} → {def.alias}
      </Badge>
    );
  }
  return (
    <Badge className="text-[10px] px-2 py-0.5 bg-green-50 text-green-700 border-green-200 border">
      ✓ {rawKey}
    </Badge>
  );
}

interface SmartUploadProps {
  type: UploadType;
}

export default function SmartUpload({ type }: SmartUploadProps) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedState | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ imported: number; inserted: number; updated: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const colMap = type === 'recipes' ? RECIPE_COLS : PROVISION_COLS;
  const endpoint = type === 'recipes' ? '/api/admin/recipes/import-json' : '/api/admin/products/import-json';
  const previewCols = parsed
    ? parsed.detectedKeys.filter(k => {
        const def = colMap[normalizeKey(k)];
        return def && !def.skip;
      }).slice(0, 4)
    : [];

  const handleFile = useCallback(async (file: File) => {
    setResult(null);
    try {
      const rows = await parseFile(file);
      if (!rows.length) { toast({ title: 'No data rows found in file', variant: 'destructive' }); return; }
      const keys = Object.keys(rows[0]);
      setParsed({ rawRows: rows, detectedKeys: keys, fileName: file.name, totalRows: rows.length });
    } catch {
      toast({ title: 'Could not parse file — ensure it is CSV or Excel', variant: 'destructive' });
    }
  }, [toast]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) void handleFile(file);
  }, [handleFile]);

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
    if (inputRef.current) inputRef.current.value = '';
  };

  const BATCH_SIZE = 300;
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const handleImport = async () => {
    if (!parsed) return;
    setImporting(true);
    setProgress(null);
    try {
      const token = await getToken();
      const allRows = transformRows(parsed.rawRows, colMap);
      const batches: typeof allRows[] = [];
      for (let i = 0; i < allRows.length; i += BATCH_SIZE) {
        batches.push(allRows.slice(i, i + BATCH_SIZE));
      }

      let totalImported = 0, totalInserted = 0, totalUpdated = 0;

      for (let b = 0; b < batches.length; b++) {
        setProgress({ done: b * BATCH_SIZE, total: allRows.length });
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: batches[b] }),
        });
        const data = await res.json() as { imported?: number; inserted?: number; updated?: number; error?: string };
        if (!res.ok) {
          toast({ title: data.error ?? `Batch ${b + 1} failed`, variant: 'destructive' });
          setImporting(false);
          setProgress(null);
          return;
        }
        totalImported += data.imported ?? 0;
        totalInserted += data.inserted ?? 0;
        totalUpdated += data.updated ?? 0;
      }

      setProgress(null);
      const r = { imported: totalImported, inserted: totalInserted, updated: totalUpdated };
      setResult(r);
      toast({ title: `Imported ${r.imported} ${type === 'recipes' ? 'recipes' : 'products'} (${r.inserted} new, ${r.updated} updated)` });
      setParsed(null);
    } catch {
      toast({ title: 'Network error during import', variant: 'destructive' });
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  const reset = () => { setParsed(null); setResult(null); };

  return (
    <div className="space-y-3">
      {!parsed && !result && (
        <div
          onDrop={onDrop}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onClick={() => inputRef.current?.click()}
          className={`
            border-2 border-dashed rounded-2xl p-6 flex flex-col items-center gap-3 cursor-pointer transition-all
            ${dragOver
              ? 'border-secondary bg-secondary/5 scale-[1.01]'
              : 'border-border hover:border-secondary/50 hover:bg-muted/30'}
          `}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={onInputChange}
          />
          <div className="w-12 h-12 rounded-full bg-secondary/10 flex items-center justify-center">
            <FileSpreadsheet size={24} className="text-secondary" />
          </div>
          <div className="text-center">
            <p className="text-sm font-semibold text-foreground">Drop your file here</p>
            <p className="text-xs text-muted-foreground mt-0.5">Supports CSV and Excel (.xlsx)</p>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
            <span className="px-2 py-0.5 rounded-full bg-muted">CSV</span>
            <span className="px-2 py-0.5 rounded-full bg-muted">XLSX</span>
            <span className="px-2 py-0.5 rounded-full bg-muted">XLS</span>
          </div>
        </div>
      )}

      {result && (
        <div className="bg-green-50 border border-green-200 rounded-2xl p-4 flex items-start gap-3">
          <CheckCircle2 size={20} className="text-green-600 mt-0.5 shrink-0" />
          <div className="flex-1">
            <div className="text-sm font-semibold text-green-800">Import complete!</div>
            <div className="text-xs text-green-700 mt-0.5">
              {result.imported} rows — {result.inserted} new, {result.updated} updated
            </div>
          </div>
          <button onClick={reset} className="text-green-500 hover:text-green-700 transition-colors">
            <X size={16} />
          </button>
        </div>
      )}

      {parsed && (
        <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border/50 bg-muted/20">
            <div className="flex items-center gap-2">
              <FileSpreadsheet size={15} className="text-secondary" />
              <span className="text-xs font-semibold text-foreground truncate max-w-[140px]">{parsed.fileName}</span>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px] text-muted-foreground">{parsed.totalRows} rows</Badge>
              <button onClick={reset} className="text-muted-foreground hover:text-foreground transition-colors">
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="px-4 py-3 border-b border-border/50">
            <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              Detected Columns
            </div>
            <div className="flex flex-wrap gap-1.5">
              {parsed.detectedKeys.map(k => (
                <ColTag key={k} rawKey={k} type={type} />
              ))}
            </div>
          </div>

          {previewCols.length > 0 && (
            <div className="px-4 py-3 border-b border-border/50">
              <div className="flex items-center gap-1.5 mb-2">
                <Table2 size={12} className="text-muted-foreground" />
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Preview (first 3 rows)
                </span>
              </div>
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-[11px] border-separate border-spacing-0">
                  <thead>
                    <tr>
                      {previewCols.map(k => (
                        <th key={k} className="text-left px-2 py-1 text-muted-foreground font-medium bg-muted/30 first:rounded-l-lg last:rounded-r-lg whitespace-nowrap">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rawRows.slice(0, 3).map((row, i) => (
                      <tr key={i} className={i % 2 === 0 ? '' : 'bg-muted/10'}>
                        {previewCols.map(k => (
                          <td key={k} className="px-2 py-1.5 text-foreground/80 truncate max-w-[100px] border-b border-border/30">
                            {String(row[k] ?? '').slice(0, 40) || <span className="text-muted-foreground/50">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsed.totalRows > 3 && (
                <div className="text-[10px] text-muted-foreground mt-1.5 text-right">
                  + {parsed.totalRows - 3} more rows
                </div>
              )}
            </div>
          )}

          <div className="px-4 py-3 space-y-2">
            {progress && (
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>Uploading batch…</span>
                  <span>{Math.min(progress.done + BATCH_SIZE, progress.total)} / {progress.total}</span>
                </div>
                <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-secondary rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(((progress.done + BATCH_SIZE) / progress.total) * 100, 100)}%` }}
                  />
                </div>
              </div>
            )}
            <Button
              onClick={() => void handleImport()}
              disabled={importing}
              className="w-full bg-secondary hover:bg-secondary/90 text-white rounded-xl h-11 font-semibold gap-2"
            >
              {importing
                ? <><Loader2 size={16} className="animate-spin" /> Importing…</>
                : <><Upload size={16} /> Import {parsed.totalRows} {type === 'recipes' ? 'Recipes' : 'Products'}</>
              }
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
