import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { useGetAdminStats, useGetRecipes } from '@workspace/api-client-react';
import { Input } from '@/components/ui/input';
import {
  Package, BookOpen, Users, ShieldOff, Download, Upload, CheckCircle2,
  ChevronDown, ChevronUp, Flame, UtensilsCrossed, Loader2, RefreshCw,
  FileSpreadsheet, Quote, Plus, Trash2, Power, ScanLine, Key, ShoppingBag,
  Search, IndianRupee, Save,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import SmartUpload from '@/components/admin/SmartUpload';

async function getAuthToken(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}

async function downloadCsvWithAuth(path: string, filename: string, toast: (opts: { title: string; variant?: 'destructive' }) => void) {
  const token = await getAuthToken();
  if (!token) return;
  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) { toast({ title: 'Export failed — admin access required', variant: 'destructive' }); return; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

async function importCsvWithAuth(path: string, csv: string, toast: (opts: { title: string; description?: string; variant?: 'destructive' }) => void): Promise<void> {
  const token = await getAuthToken();
  if (!token) return;
  const res = await fetch(path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ csv }),
  });
  const data: unknown = await res.json();
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data) ? String((data as { error: unknown }).error) : 'Import failed';
    toast({ title: msg, variant: 'destructive' }); return;
  }
  const count = (data && typeof data === 'object' && 'imported' in data) ? (data as { imported: number }).imported : 0;
  toast({ title: `Imported ${count} rows successfully` });
}

interface ImportButtonProps {
  label: string;
  path: string;
  toast: (opts: { title: string; description?: string; variant?: 'destructive' }) => void;
}
function ImportButton({ label, path, toast }: ImportButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState(false);
  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setImporting(true); setDone(false);
    await importCsvWithAuth(path, await file.text(), toast);
    setImporting(false); setDone(true);
    if (inputRef.current) inputRef.current.value = '';
  };
  return (
    <>
      <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
      <Button variant="outline" className="w-full justify-start gap-2 rounded-xl h-12 font-semibold border-border"
        onClick={() => inputRef.current?.click()} disabled={importing}>
        {done ? <CheckCircle2 size={16} className="text-green-600" /> : <Upload size={16} className="text-secondary" />}
        {importing ? 'Importing...' : label}
      </Button>
    </>
  );
}

interface HealthQuoteRow {
  id: string;
  quote: string;
  author: string | null;
  category: string | null;
  is_active: boolean;
}

function NutritionCompute() {
  const { toast } = useToast();
  const [stats, setStats] = useState<{ total: number; withNutrition: number; missing: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string>('');

  const loadStats = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/recipes/nutrition-stats', {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.ok) setStats(await res.json());
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => { void loadStats(); }, []);

  const runBatch = async (full: boolean, recomputeAll = false) => {
    setRunning(true);
    setProgress('Starting…');
    // Quick batch ("Compute 15") stays small so a single click finishes fast.
    // The full runs use the server's max so 2-3k recipe backlogs don't take
    // hundreds of HTTP round-trips. Refresh stats after every batch so the
    // progress bar climbs visibly even if the loop later errors.
    // Smaller batches now that unmatched recipes fall back to a Gemini estimate
    // (one AI call each) — keeps each request within the serverless time limit.
    const batchLimit = full ? 30 : 15;
    let totalProcessed = 0;
    let totalUpdated = 0;
    let totalFailed = 0;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      while (true) {
        const res = await fetch('/api/admin/recipes/compute-nutrition', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({
            onlyMissing: !recomputeAll,
            limit: batchLimit,
            offset: recomputeAll ? totalProcessed : undefined,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        const r = await res.json() as { processed: number; updated: number; failed: number };
        totalProcessed += r.processed;
        totalUpdated += r.updated;
        totalFailed += r.failed;
        setProgress(`Processed ${totalProcessed} • Updated ${totalUpdated} • Failed ${totalFailed}`);
        // Refresh the % bar between batches so progress is visible.
        await loadStats();
        // Stop when done, on a single batch, OR when a batch made NO forward
        // progress (processed some but updated none) — otherwise recipes that
        // can't be computed/estimated would be re-fetched forever (infinite loop).
        if (r.processed === 0 || !full || (r.processed > 0 && r.updated === 0)) break;
      }
      toast({ title: 'Nutrition computed', description: `${totalUpdated} recipes updated, ${totalFailed} failed.` });
    } catch (err) {
      // Preserve whatever progress we made before the failure.
      toast({
        title: 'Stopped early',
        description: `${totalUpdated} updated, ${totalFailed} failed before: ${err instanceof Error ? err.message : 'Failed'}. Click Compute All again to resume.`,
        variant: 'destructive',
      });
      await loadStats();
    } finally {
      setRunning(false);
    }
  };

  const pct = stats && stats.total > 0 ? Math.round((stats.withNutrition / stats.total) * 100) : 0;

  return (
    <div className="space-y-3">
      <h2 className="text-base font-bold text-foreground flex items-center gap-2">
        🔬 Nutrition Data
      </h2>
      <Card className="shadow-sm border-none bg-card">
        <CardContent className="p-4 space-y-3">
          {stats ? (
            <>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Recipes with nutrition</span>
                <span className="font-bold text-secondary">{stats.withNutrition.toLocaleString()} / {stats.total.toLocaleString()} ({pct}%)</span>
              </div>
              <div className="h-2 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-emerald-400 to-teal-500" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-muted-foreground">
                Computes calories, protein, fiber, sodium, carbs, fat per serving by parsing each recipe's ingredients and looking up nutrition values in USDA FoodData Central. Results are cached so subsequent runs are fast.
              </p>
            </>
          ) : (
            <Skeleton className="h-12 w-full rounded" />
          )}
          {progress && (
            <p className="text-xs font-mono text-secondary">{progress}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              onClick={() => runBatch(false)}
              disabled={running || !stats || stats.missing === 0}
              variant="outline"
              className="rounded-lg h-10 font-semibold border-border"
            >
              {running ? '…' : 'Compute 15'}
            </Button>
            <Button
              onClick={() => runBatch(true, false)}
              disabled={running || !stats || stats.missing === 0}
              className="rounded-lg h-10 bg-secondary hover:bg-secondary/90 text-white font-semibold"
            >
              {running ? 'Running…' : `Compute All (${stats?.missing ?? 0})`}
            </Button>
          </div>
          <Button
            onClick={() => runBatch(true, true)}
            disabled={running || !stats || stats.total === 0}
            variant="outline"
            className="w-full rounded-lg h-10 font-semibold border-amber-300 text-amber-800 hover:bg-amber-50"
          >
            {running ? 'Running…' : `🔄 Recompute All (${stats?.total ?? 0}) — refresh kcal/100g`}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function GlBackfill() {
  const { toast } = useToast();
  const [running, setRunning] = useState<null | 'community' | 'imports'>(null);
  const [progress, setProgress] = useState<string>('');

  const run = async (which: 'community' | 'imports') => {
    setRunning(which);
    setProgress('Starting…');
    const path = which === 'community'
      ? '/api/admin/community/recompute-nutrition'
      : '/api/admin/imports/recompute-gl';
    let offset = 0;
    let totalProcessed = 0;
    let totalUpdated = 0;
    let totalFailed = 0;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      while (true) {
        const res = await fetch(path, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ offset }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        const r = await res.json() as { scanned: number; processed: number; updated: number; failed: number; remaining: number };
        totalProcessed += r.processed;
        totalUpdated += r.updated;
        totalFailed += r.failed;
        setProgress(`Processed ${totalProcessed} • Updated ${totalUpdated} • Failed ${totalFailed}`);
        // Advance by rows scanned (not processed) so recipes without ingredients
        // don't misalign the offset or short-circuit the loop early.
        if (r.scanned === 0 || r.remaining === 0) break;
        offset += r.scanned;
      }
      toast({ title: 'Glycemic load backfilled', description: `${totalUpdated} updated, ${totalFailed} failed.` });
    } catch (err) {
      toast({
        title: 'Stopped early',
        description: `${totalUpdated} updated, ${totalFailed} failed before: ${err instanceof Error ? err.message : 'Failed'}. Run again to resume.`,
        variant: 'destructive',
      });
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="text-base font-bold text-foreground flex items-center gap-2">
        🩸 Glycemic Load Backfill
      </h2>
      <Card className="shadow-sm border-none bg-card">
        <CardContent className="p-4 space-y-3">
          <p className="text-xs text-muted-foreground">
            Recomputes accurate glycemic load (and corrected protein/calories for community recipes) for recipes shared or imported before the new GI-based scoring. Run once after applying glycemic_load_migration.sql. Safe to re-run.
          </p>
          {progress && <p className="text-xs font-mono text-secondary">{progress}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button
              onClick={() => run('community')}
              disabled={running !== null}
              variant="outline"
              className="rounded-lg h-10 font-semibold border-border"
            >
              {running === 'community' ? 'Running…' : 'Community recipes'}
            </Button>
            <Button
              onClick={() => run('imports')}
              disabled={running !== null}
              variant="outline"
              className="rounded-lg h-10 font-semibold border-border"
            >
              {running === 'imports' ? 'Running…' : 'Imported recipes'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function GoogleVisionKeyPanel() {
  const { toast } = useToast();
  const [status, setStatus] = useState<{ google_vision_key: boolean; gemini_key: boolean } | null>(null);
  const [loading, setLoading] = useState(false);

  const check = useCallback(async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const res = await fetch('/api/admin/config-status', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) setStatus(await res.json());
      else toast({ title: 'Failed to fetch config status', variant: 'destructive' });
    } catch {
      toast({ title: 'Error fetching config status', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { check(); }, [check]);

  return (
    <div className="space-y-3">
      <h2 className="text-base font-bold text-foreground flex items-center gap-2">
        <ScanLine size={15} className="text-secondary" /> Receipt Scanner Config
      </h2>
      <Card className="rounded-2xl border-border">
        <CardContent className="pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Key size={14} className="text-muted-foreground" />
              <span>Google Vision OCR Key</span>
            </div>
            {loading ? (
              <Skeleton className="h-5 w-20 rounded-full" />
            ) : status ? (
              <Badge className={status.google_vision_key ? 'bg-green-100 text-green-700 border-0' : 'bg-red-100 text-red-700 border-0'}>
                {status.google_vision_key ? '✓ Configured' : '✗ Missing'}
              </Badge>
            ) : null}
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Key size={14} className="text-muted-foreground" />
              <span>Gemini AI Key</span>
            </div>
            {loading ? (
              <Skeleton className="h-5 w-20 rounded-full" />
            ) : status ? (
              <Badge className={status.gemini_key ? 'bg-green-100 text-green-700 border-0' : 'bg-red-100 text-red-700 border-0'}>
                {status.gemini_key ? '✓ Configured' : '✗ Missing'}
              </Badge>
            ) : null}
          </div>
          {status && (!status.google_vision_key || !status.gemini_key) && (
            <p className="text-[11px] text-muted-foreground bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              Missing keys will prevent receipt scanning. Add them as Replit Secrets: <span className="font-mono font-bold">GOOGLE_API_KEY</span> (Vision OCR) and the Gemini integration key is provisioned automatically.
            </p>
          )}
          <Button variant="outline" size="sm" onClick={check} disabled={loading} className="w-full rounded-xl h-9 font-semibold border-border">
            {loading ? <Loader2 size={14} className="animate-spin mr-2" /> : <RefreshCw size={14} className="mr-2" />}
            Recheck
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function HealthQuotesManager() {
  const { toast } = useToast();
  const [quotes, setQuotes] = useState<HealthQuoteRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [newQuote, setNewQuote] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newCategory, setNewCategory] = useState('wellness');

  const load = async () => {
    setLoading(true);
    const token = await getAuthToken();
    if (!token) { setLoading(false); return; }
    const res = await fetch('/api/admin/health-quotes', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) setQuotes(await res.json());
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const add = async () => {
    if (!newQuote.trim()) return;
    const token = await getAuthToken();
    if (!token) return;
    const res = await fetch('/api/admin/health-quotes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ quote: newQuote.trim(), author: newAuthor.trim() || null, category: newCategory }),
    });
    if (res.ok) {
      setNewQuote(''); setNewAuthor('');
      toast({ title: 'Quote added' });
      void load();
    } else {
      toast({ title: 'Failed to add quote', variant: 'destructive' });
    }
  };

  const toggle = async (q: HealthQuoteRow) => {
    const token = await getAuthToken();
    if (!token) return;
    await fetch(`/api/admin/health-quotes/${q.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !q.is_active }),
    });
    void load();
  };

  const remove = async (id: string) => {
    const token = await getAuthToken();
    if (!token) return;
    await fetch(`/api/admin/health-quotes/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    toast({ title: 'Quote deleted' });
    void load();
  };

  return (
    <div className="space-y-3 mb-6">
      <h2 className="text-base font-bold text-foreground flex items-center gap-2">
        <Quote size={15} className="text-secondary" /> Health Quotes
        <Badge variant="secondary" className="ml-auto">{quotes.length}</Badge>
      </h2>

      <div className="bg-muted/30 rounded-xl p-3 space-y-2">
        <textarea
          value={newQuote}
          onChange={e => setNewQuote(e.target.value)}
          placeholder="Enter a health/food quote..."
          rows={2}
          className="w-full text-sm rounded-lg border border-border px-3 py-2 bg-card resize-none"
        />
        <div className="flex gap-2">
          <input
            value={newAuthor}
            onChange={e => setNewAuthor(e.target.value)}
            placeholder="Author (optional)"
            className="flex-1 text-sm rounded-lg border border-border px-3 py-2 bg-card"
          />
          <select
            value={newCategory}
            onChange={e => setNewCategory(e.target.value)}
            className="text-sm rounded-lg border border-border px-2 py-2 bg-card"
          >
            <option value="food">Food</option>
            <option value="wellness">Wellness</option>
            <option value="family">Family</option>
            <option value="sustainability">Sustainability</option>
          </select>
        </div>
        <Button onClick={add} disabled={!newQuote.trim()} className="w-full h-10 rounded-lg gap-2 bg-secondary hover:bg-secondary/90 text-white font-semibold">
          <Plus size={16} /> Add Quote
        </Button>
      </div>

      <div className="space-y-2 max-h-[320px] overflow-y-auto">
        {loading && <div className="text-xs text-muted-foreground text-center py-2">Loading...</div>}
        {!loading && quotes.length === 0 && (
          <div className="text-xs text-muted-foreground text-center py-3">No quotes yet</div>
        )}
        {quotes.map(q => (
          <div key={q.id} className={`rounded-xl p-3 border ${q.is_active ? 'bg-card border-border' : 'bg-muted/40 border-muted opacity-60'}`}>
            <div className="text-sm text-foreground italic leading-snug">"{q.quote}"</div>
            <div className="flex items-center justify-between mt-2">
              <div className="text-[11px] text-muted-foreground">
                {q.author ? `— ${q.author}` : '—'}
                {q.category && <span className="ml-2 px-1.5 py-0.5 rounded bg-secondary/10 text-secondary font-semibold uppercase tracking-wide text-[9px]">{q.category}</span>}
              </div>
              <div className="flex gap-1">
                <button onClick={() => toggle(q)} className={`p-1.5 rounded-lg ${q.is_active ? 'text-green-600 hover:bg-green-50' : 'text-muted-foreground hover:bg-muted'}`} title={q.is_active ? 'Deactivate' : 'Activate'}>
                  <Power size={14} />
                </button>
                <button onClick={() => remove(q.id)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50" title="Delete">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface HouseholdMemberRow {
  name: string;
  age: number | null;
  gender: string | null;
  weight_kg: number | null;
  height_cm: number | null;
  health_goal: string | null;
  daily_calories: number | null;
}
interface AdminUser {
  id: string;
  name: string | null;
  email: string | null;
  food_culture: string | null;
  created_at: string | null;
  kitchen_items_count: number;
  kitchen_categories: string[];
  household_members: HouseholdMemberRow[];
  total_household_calories: number;
}

function UserCard({ user }: { user: AdminUser }) {
  const [expanded, setExpanded] = useState(false);
  const initials = (user.name ?? user.email ?? '?').charAt(0).toUpperCase();
  const joinDate = user.created_at ? new Date(user.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

  return (
    <Card className="shadow-sm border-none bg-card overflow-hidden">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-secondary/10 flex items-center justify-center shrink-0">
            <span className="text-secondary font-bold text-sm">{initials}</span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-sm text-foreground truncate">{user.name ?? 'Unnamed'}</div>
            <div className="text-[11px] text-muted-foreground truncate">{user.email ?? '—'}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">Joined {joinDate}</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="bg-primary/5 rounded-xl p-2.5 text-center">
            <div className="font-bold text-secondary text-base">{user.household_members.length}</div>
            <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">Members</div>
          </div>
          <div className="bg-primary/5 rounded-xl p-2.5 text-center">
            <div className="font-bold text-secondary text-base">{user.kitchen_items_count}</div>
            <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">Pantry Items</div>
          </div>
          <div className="bg-primary/5 rounded-xl p-2.5 text-center">
            <div className="font-bold text-secondary text-base">
              {user.total_household_calories > 0 ? `${(user.total_household_calories / 1000).toFixed(1)}k` : '—'}
            </div>
            <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">kcal/day</div>
          </div>
        </div>

        {(user.kitchen_categories.length > 0 || user.household_members.length > 0) && (
          <button
            onClick={() => setExpanded(e => !e)}
            className="w-full mt-3 flex items-center justify-between text-[11px] text-muted-foreground font-medium py-1"
          >
            <span>View details</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}

        {expanded && (
          <div className="mt-2 space-y-3 border-t border-border/50 pt-3">
            {user.household_members.length > 0 && (
              <div>
                <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                  <Flame size={10} className="text-secondary" /> Calorie Requirements
                </div>
                <div className="space-y-1.5">
                  {user.household_members.map((m, i) => (
                    <div key={i} className="flex items-center justify-between bg-primary/5 rounded-lg px-3 py-2">
                      <div>
                        <span className="text-xs font-semibold text-foreground">{m.name}</span>
                        <span className="text-[10px] text-muted-foreground ml-2">
                          {m.age ? `${m.age}y` : ''} {m.gender ?? ''} · {m.health_goal ?? 'Maintenance'}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-secondary">
                        {m.daily_calories ? `${m.daily_calories} kcal` : '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {user.kitchen_categories.length > 0 && (
              <div>
                <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                  <UtensilsCrossed size={10} className="text-secondary" /> Pantry Categories
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {user.kitchen_categories.map(cat => (
                    <Badge key={cat} variant="outline" className="text-[10px] py-0.5 px-2 border-secondary/20 text-secondary font-medium">
                      {cat}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {user.food_culture && (
              <div className="text-[11px] text-muted-foreground">
                Food culture: <span className="font-semibold text-foreground">{user.food_culture}</span>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function useAdminUsers() {
  const [data, setData] = useState<AdminUser[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { setError('Failed to load users'); setLoading(false); return; }
      setData(await res.json() as AdminUser[]);
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  return { data, loading, error, reload: load };
}

interface PartnerPriceStatus {
  total_items: number;
  total_rows: number;
  last_refreshed_at: string | null;
  by_source: { curated: number; live: number; receipt: number };
  table_missing: boolean;
}
// Display labels for every partner the affiliate_clicks.store column can hold
// (India + UAE preferred providers). Unknown ids fall back to their raw value.
const STORE_LABELS: Record<string, string> = {
  instamart: 'Instamart',
  blinkit: 'Blinkit',
  noon: 'Noon Minutes',
  instashop: 'InstaShop',
  talabat: 'Talabat',
  amazonae: 'Amazon.ae',
  carrefour: 'Carrefour',
  careem: 'Careem Quik',
  kibsons: 'Kibsons',
  lulu: 'Lulu',
  nrtc: 'NRTC Fresh',
  elgrocer: 'elGrocer',
};
// Render the core partners (always shown, even at 0) first in a stable order,
// then any other store that has recorded clicks — sorted by clicks desc.
function storeRows(byStore: Record<string, number>): Array<[string, number]> {
  const core = ['instamart', 'blinkit', 'noon', 'instashop', 'talabat'];
  const coreRows: Array<[string, number]> = core.map(s => [s, byStore[s] ?? 0]);
  const extraRows = Object.entries(byStore)
    .filter(([s, c]) => !core.includes(s) && c > 0)
    .sort((a, b) => b[1] - a[1]);
  return [...coreRows, ...extraRows];
}
interface AffiliateStats {
  lifetime: number;
  last_30_days: number;
  last_7_days: number;
  by_store: Record<string, number>;
  by_source: Record<string, number>;
  top_items: Array<{ name: string; clicks: number; instamart: number; blinkit: number }>;
  table_missing?: boolean;
  catalog_size?: number;
  catalog_updated_at?: string;
  partner_prices?: PartnerPriceStatus;
}

function formatRelative(iso: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0 || !Number.isFinite(ms)) return "just now";
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function AffiliateMonetizationPanel() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<AffiliateStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/admin/affiliate-stats', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) { setErr('Failed to load stats'); return; }
      setStats(await res.json() as AffiliateStats);
    } catch {
      setErr('Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshPrices = useCallback(async () => {
    setRefreshing(true);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/admin/partner-prices/refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        total_rows?: number;
        live_updated?: number;
        receipt_grown?: number;
        table_missing?: boolean;
      };
      if (!res.ok) {
        toast({ title: body.error ?? 'Refresh failed', variant: 'destructive' });
        return;
      }
      if (body.table_missing) {
        toast({
          title: 'partner_prices table missing',
          description: 'Run supabase/partner_prices_migration.sql in your Supabase SQL editor.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Partner prices refreshed',
        description: `${body.total_rows ?? 0} rows · ${body.live_updated ?? 0} live · +${body.receipt_grown ?? 0} from receipts`,
      });
      void load();
    } catch {
      toast({ title: 'Network error during refresh', variant: 'destructive' });
    } finally {
      setRefreshing(false);
    }
  }, [load, toast]);

  useEffect(() => { if (open && !stats) void load(); }, [open, stats, load]);

  return (
    <div>
      <div className="w-full flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="flex-1 flex items-center justify-between group text-left"
        >
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <ShoppingBag size={16} className="text-orange-500" /> Monetization (Affiliate Clicks)
          </h2>
          {open ? <ChevronUp size={16} className="text-muted-foreground ml-2" /> : <ChevronDown size={16} className="text-muted-foreground ml-2" />}
        </button>
        {open && (
          <button
            type="button"
            onClick={() => void load()}
            className="ml-2 text-muted-foreground hover:text-secondary p-1"
            aria-label="Refresh affiliate stats"
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-3">
          {loading && <Skeleton className="h-32 w-full rounded-2xl" />}
          {err && <div className="text-sm text-destructive">{err}</div>}
          {!loading && !err && stats && (
            <>
              {stats.table_missing && (
                <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  The <code>affiliate_clicks</code> table is missing. Run
                  <code className="mx-1">supabase/affiliate_clicks_migration.sql</code>
                  in your Supabase SQL editor to start tracking.
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-card rounded-2xl p-4 text-center shadow-sm">
                  <div className="text-2xl font-bold text-orange-500">{stats.lifetime}</div>
                  <div className="text-[10px] text-muted-foreground mt-1">Lifetime clicks</div>
                </div>
                <div className="bg-card rounded-2xl p-4 text-center shadow-sm">
                  <div className="text-2xl font-bold text-orange-500">{stats.last_30_days}</div>
                  <div className="text-[10px] text-muted-foreground mt-1">Last 30 days</div>
                </div>
                <div className="bg-card rounded-2xl p-4 text-center shadow-sm">
                  <div className="text-2xl font-bold text-orange-500">{stats.last_7_days}</div>
                  <div className="text-[10px] text-muted-foreground mt-1">Last 7 days</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-card rounded-2xl p-3 shadow-sm">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">By Store</div>
                  {storeRows(stats.by_store).map(([store, count]) => (
                    <div key={store} className="flex justify-between text-sm">
                      <span>{STORE_LABELS[store] ?? store}</span>
                      <span className="font-bold">{count}</span>
                    </div>
                  ))}
                </div>
                <div className="bg-card rounded-2xl p-3 shadow-sm">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">By Source</div>
                  <div className="flex justify-between text-sm"><span>Smart Shopping</span><span className="font-bold">{stats.by_source.shopping ?? 0}</span></div>
                  <div className="flex justify-between text-sm"><span>Grocery list</span><span className="font-bold">{stats.by_source.grocery_list ?? 0}</span></div>
                  <div className="flex justify-between text-sm"><span>Bulk basket</span><span className="font-bold">{stats.by_source.bulk_basket ?? 0}</span></div>
                </div>
              </div>
              {(stats.catalog_size ?? 0) > 0 && (
                <div className="bg-card rounded-2xl px-3 py-3 shadow-sm space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-foreground flex items-center gap-1.5">
                      <Package size={12} className="text-secondary" /> Pack catalog
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshPrices()}
                      disabled={refreshing}
                      className="text-[10px] font-semibold text-secondary hover:underline flex items-center gap-1 disabled:opacity-50"
                    >
                      {refreshing
                        ? <Loader2 size={11} className="animate-spin" />
                        : <RefreshCw size={11} />}
                      {refreshing ? 'Refreshing…' : 'Refresh prices'}
                    </button>
                  </div>
                  {stats.partner_prices && !stats.partner_prices.table_missing ? (
                    <>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground">Partner prices</span>
                        <span className="font-semibold text-foreground">
                          {stats.partner_prices.total_items} items · last refreshed {formatRelative(stats.partner_prices.last_refreshed_at)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>Curated {stats.partner_prices.by_source.curated}</span>
                        <span>Live {stats.partner_prices.by_source.live}</span>
                        <span>From receipts {stats.partner_prices.by_source.receipt}</span>
                      </div>
                    </>
                  ) : (
                    <div className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                      partner_prices table missing — run <code>supabase/partner_prices_migration.sql</code>, then click Refresh prices to seed it.
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground border-t border-border/40 pt-2">
                    <span>Curated fallback</span>
                    <span>{stats.catalog_size} items · {stats.catalog_updated_at}</span>
                  </div>
                </div>
              )}
              {stats.top_items.length > 0 && (
                <div className="bg-card rounded-2xl p-3 shadow-sm">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Top items</div>
                  <div className="space-y-1.5">
                    {stats.top_items.map(it => (
                      <div key={it.name} className="flex items-center justify-between text-xs">
                        <span className="truncate flex-1">{it.name}</span>
                        <span className="text-muted-foreground ml-2">
                          <span className="font-bold text-foreground">{it.clicks}</span>
                          <span className="text-[10px]"> · IM {it.instamart} · BL {it.blinkit}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

type UploadTab = 'recipes' | 'provision';

function RecipeCostEditor() {
  const { toast } = useToast();
  const { data: recipes, refetch, isLoading } = useGetRecipes({});
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (recipes ?? []).filter(r => r?.name);
    if (!q) {
      // Surface "missing cost" first so admin can fill them in.
      return [...list]
        .sort((a, b) => {
          const ac = (a as unknown as { cost?: number | null }).cost;
          const bc = (b as unknown as { cost?: number | null }).cost;
          const aMissing = ac == null ? 0 : 1;
          const bMissing = bc == null ? 0 : 1;
          if (aMissing !== bMissing) return aMissing - bMissing;
          return (a.name ?? '').localeCompare(b.name ?? '');
        })
        .slice(0, 12);
    }
    return list.filter(r => r.name!.toLowerCase().includes(q)).slice(0, 25);
  }, [recipes, search]);

  const save = async (id: string) => {
    const raw = drafts[id]?.trim() ?? '';
    const num = raw === '' ? null : Number(raw);
    if (raw !== '' && (!Number.isFinite(num) || (num as number) < 0)) {
      toast({ title: 'Enter a valid non-negative number, or leave blank to clear', variant: 'destructive' });
      return;
    }
    const token = await getAuthToken();
    if (!token) { toast({ title: 'Not signed in', variant: 'destructive' }); return; }
    setSavingId(id);
    try {
      const res = await fetch(`/api/admin/recipes/${id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cost: num }),
      });
      if (!res.ok) {
        const err: unknown = await res.json().catch(() => ({}));
        const msg = err && typeof err === 'object' && 'error' in err ? String((err as { error: unknown }).error) : 'Save failed';
        toast({ title: msg, variant: 'destructive' });
        return;
      }
      toast({ title: 'Cost saved' });
      setDrafts(d => { const next = { ...d }; delete next[id]; return next; });
      void refetch();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="text-base font-bold text-foreground flex items-center gap-2">
        <IndianRupee size={15} className="text-secondary" /> Recipe Cost (per serving)
      </h2>
      <p className="text-[11px] text-muted-foreground -mt-2">
        Set the per-serving cost in your primary currency. The planner uses this directly instead of estimating from receipts.
      </p>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search a recipe by name…"
          className="pl-9 h-10 rounded-xl text-sm"
        />
      </div>
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-muted-foreground py-3 text-center">No recipes match.</p>
      ) : (
        <div className="space-y-1.5">
          {filtered.map(r => {
            const currentCost = (r as unknown as { cost?: number | null }).cost;
            const draft = drafts[r.id];
            const dirty = draft !== undefined && draft !== (currentCost == null ? '' : String(currentCost));
            return (
              <div key={r.id} className="flex items-center gap-2 bg-muted/30 rounded-xl px-3 py-2">
                <span className="text-sm font-medium flex-1 truncate" title={r.name}>{r.name}</span>
                {currentCost != null && draft === undefined && (
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full">
                    saved {Number(currentCost).toFixed(2)}
                  </span>
                )}
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  placeholder="—"
                  className="h-8 w-20 rounded-lg text-xs text-right tabular-nums"
                  value={draft ?? (currentCost == null ? '' : String(currentCost))}
                  onChange={e => setDrafts(d => ({ ...d, [r.id]: e.target.value }))}
                />
                <Button
                  size="sm"
                  variant={dirty ? 'default' : 'outline'}
                  disabled={!dirty || savingId === r.id}
                  onClick={() => void save(r.id)}
                  className="h-8 px-2 rounded-lg"
                >
                  {savingId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Admin() {
  const { data: stats, isLoading: statsLoading, isError, error } = useGetAdminStats();
  const { data: users, loading: usersLoading, error: usersError, reload } = useAdminUsers();
  const { toast } = useToast();
  const [uploadTab, setUploadTab] = useState<UploadTab>('recipes');
  const [showUserList, setShowUserList] = useState(false);

  const totalCalories = users ? users.reduce((s, u) => s + u.total_household_calories, 0) : 0;

  const isUnauthorized =
    isError && error !== null && typeof error === 'object' &&
    'status' in error && (error as { status: number }).status === 403;

  if (!statsLoading && isUnauthorized) {
    return (
      <div className="flex flex-col items-center justify-center min-h-full px-6 text-center">
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <ShieldOff size={32} className="text-destructive" />
        </div>
        <h2 className="text-xl font-bold text-foreground mb-2">Access Denied</h2>
        <p className="text-sm text-muted-foreground">This section is only available to admin users.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background p-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] space-y-8">
      <h1 className="text-2xl font-bold text-secondary">Admin Dashboard</h1>

      {/* ── Summary stats ── */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="shadow-sm border-none bg-card">
          <CardHeader className="pb-1 pt-4 px-4">
            <CardTitle className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
              <Package size={12} /> Products
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">{statsLoading ? <Skeleton className="h-7 w-10" /> : stats?.total_products || 0}</div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-none bg-card">
          <CardHeader className="pb-1 pt-4 px-4">
            <CardTitle className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
              <BookOpen size={12} /> Recipes
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">{statsLoading ? <Skeleton className="h-7 w-10" /> : stats?.total_recipes || 0}</div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-none bg-card">
          <CardHeader className="pb-1 pt-4 px-4">
            <CardTitle className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
              <Users size={12} /> Users
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">{statsLoading ? <Skeleton className="h-7 w-10" /> : stats?.active_users || 0}</div>
          </CardContent>
        </Card>
      </div>

      {/* ── User Overview ── */}
      <div>
        {/* Clickable header row — always visible */}
        <button
          onClick={() => setShowUserList(v => !v)}
          className="w-full flex items-center justify-between mb-3 group"
        >
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <Users size={16} className="text-secondary" /> Registered Users
          </h2>
          <div className="flex items-center gap-2">
            <button
              onClick={e => { e.stopPropagation(); reload(); }}
              className="text-muted-foreground hover:text-secondary transition-colors p-1"
            >
              <RefreshCw size={14} />
            </button>
            {showUserList
              ? <ChevronUp size={16} className="text-muted-foreground" />
              : <ChevronDown size={16} className="text-muted-foreground" />}
          </div>
        </button>

        {/* Summary stats — always visible */}
        <div className="grid grid-cols-2 gap-3 mb-3">
          <button
            onClick={() => setShowUserList(v => !v)}
            className="bg-card rounded-2xl p-4 text-center shadow-sm hover:shadow-md transition-shadow"
          >
            {usersLoading
              ? <Skeleton className="h-8 w-12 mx-auto" />
              : <div className="text-2xl font-bold text-secondary">{users?.length ?? 0}</div>}
            <div className="text-[10px] text-muted-foreground mt-1 flex items-center justify-center gap-1">
              <Users size={9} /> Total Users
              <span className="ml-1 text-secondary/60 text-[9px]">({showUserList ? 'hide' : 'view'})</span>
            </div>
          </button>
          <div className="bg-card rounded-2xl p-4 text-center shadow-sm">
            {usersLoading
              ? <Skeleton className="h-8 w-16 mx-auto" />
              : <div className="text-2xl font-bold text-secondary">
                  {totalCalories > 0 ? `${(totalCalories / 1000).toFixed(1)}k` : '—'}
                </div>}
            <div className="text-[10px] text-muted-foreground mt-1 flex items-center justify-center gap-1">
              <Flame size={9} className="text-orange-400" /> Total kcal/day
            </div>
          </div>
        </div>

        {/* User detail list — only when expanded */}
        {showUserList && (
          <div className="space-y-3">
            {usersLoading && (
              [1, 2].map(i => <Skeleton key={i} className="h-32 w-full rounded-2xl" />)
            )}

            {!usersLoading && usersError && (
              <div className="text-sm text-destructive text-center py-4">{usersError}</div>
            )}

            {!usersLoading && !usersError && users && (
              <>
                {users.length === 0 && (
                  <div className="text-sm text-muted-foreground text-center py-8">No registered users yet.</div>
                )}
                {users.map(user => <UserCard key={user.id} user={user} />)}
              </>
            )}
          </div>
        )}
      </div>

      {/* ── Smart Upload ── */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <FileSpreadsheet size={16} className="text-secondary" />
          <h2 className="text-base font-bold text-foreground">Upload Data</h2>
        </div>

        {/* Tab selector */}
        <div className="flex gap-2 mb-4 bg-muted/40 p-1 rounded-xl">
          {(['recipes', 'provision'] as UploadTab[]).map(tab => (
            <button
              key={tab}
              onClick={() => setUploadTab(tab)}
              className={`flex-1 text-xs font-semibold py-2 rounded-lg transition-all ${
                uploadTab === tab
                  ? 'bg-card text-secondary shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab === 'recipes' ? '📖 Recipes' : '🛒 Provision Items'}
            </button>
          ))}
        </div>

        {/* Column guide + template download */}
        <div className="mb-4 bg-muted/30 rounded-xl px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Exact Column Names
            </div>
            <button
              onClick={() => {
                if (uploadTab === 'recipes') {
                  const csv = 'Recipie,description,cuisine,course,diet,prep_time,servings,cost,ingredients,instruction\n';
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                  a.download = 'recipes_template.csv'; a.click();
                } else {
                  const csv = 'name,category,unit,brand\n';
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                  a.download = 'provision_template.csv'; a.click();
                }
              }}
              className="text-[10px] text-secondary font-semibold flex items-center gap-1 hover:underline"
            >
              <Download size={11} /> Template
            </button>
          </div>

          {uploadTab === 'recipes' ? (
            <div className="flex flex-wrap gap-1">
              {[
                { col: 'Recipie', note: '= name', req: true },
                { col: 'description', note: 'skipped' },
                { col: 'cuisine', note: '' },
                { col: 'course', note: '' },
                { col: 'diet', note: '' },
                { col: 'prep_time', note: '' },
                { col: 'servings', note: '' },
                { col: 'cost', note: '₹/serving' },
                { col: 'ingredients', note: '' },
                { col: 'instruction', note: '' },
              ].map(({ col, note, req }) => (
                <div key={col} className="flex items-center gap-0.5">
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    req ? 'bg-secondary/10 text-secondary' :
                    note === 'skipped' ? 'bg-muted text-muted-foreground line-through' :
                    'bg-card text-foreground border border-border/50'
                  }`}>
                    {col}
                  </span>
                  {note && note !== 'skipped' && (
                    <span className="text-[9px] text-muted-foreground">{note}</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1">
              {[
                { col: 'name', req: true },
                { col: 'category' },
                { col: 'unit' },
                { col: 'brand' },
              ].map(({ col, req }) => (
                <span key={col} className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${req ? 'bg-secondary/10 text-secondary' : 'bg-card text-foreground border border-border/50'}`}>
                  {col}
                </span>
              ))}
            </div>
          )}
          <div className="text-[9px] text-muted-foreground">
            Green = required · Also accepts: <span className="font-medium">recipe, name, title</span> for the recipe name column
          </div>
        </div>

        <SmartUpload key={uploadTab} type={uploadTab} />
      </div>

      <RecipeCostEditor />

      <HealthQuotesManager />

      <NutritionCompute />

      <GlBackfill />

      <GoogleVisionKeyPanel />

      <AffiliateMonetizationPanel />

      {/* ── Export tools ── */}
      <div className="space-y-3">
        <h2 className="text-base font-bold text-foreground flex items-center gap-2">
          <Download size={15} className="text-secondary" /> Export
        </h2>
        <Button variant="outline" className="w-full justify-start gap-2 rounded-xl h-12 font-semibold border-border"
          onClick={() => downloadCsvWithAuth('/api/admin/recipes/export', 'recipes.csv', toast)}>
          <Download size={16} className="text-secondary" /> Recipes as CSV
        </Button>
        <Button variant="outline" className="w-full justify-start gap-2 rounded-xl h-12 font-semibold border-border"
          onClick={() => downloadCsvWithAuth('/api/admin/products/export', 'products.csv', toast)}>
          <Download size={16} className="text-secondary" /> Products as CSV
        </Button>
      </div>
    </div>
  );
}
