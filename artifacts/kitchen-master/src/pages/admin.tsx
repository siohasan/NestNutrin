import React, { useRef, useState } from 'react';
import { useGetAdminStats } from '@workspace/api-client-react';
import { Package, BookOpen, Users, ShieldOff, Download, Upload, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';

async function getAuthToken(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}

async function downloadCsvWithAuth(path: string, filename: string, toast: (opts: { title: string; variant?: 'destructive' }) => void) {
  const token = await getAuthToken();
  if (!token) return;

  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    toast({ title: 'Export failed — admin access required', variant: 'destructive' });
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function importCsvWithAuth(
  path: string,
  csv: string,
  toast: (opts: { title: string; description?: string; variant?: 'destructive' }) => void
): Promise<void> {
  const token = await getAuthToken();
  if (!token) return;

  const res = await fetch(path, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ csv }),
  });

  const data: unknown = await res.json();
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data) ? String((data as { error: unknown }).error) : 'Import failed';
    toast({ title: msg, variant: 'destructive' });
    return;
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
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setDone(false);
    const text = await file.text();
    await importCsvWithAuth(path, text, toast);
    setImporting(false);
    setDone(true);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <>
      <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
      <Button
        variant="outline"
        className="w-full justify-start gap-2 rounded-xl h-12 font-semibold border-border"
        onClick={() => inputRef.current?.click()}
        disabled={importing}
      >
        {done ? <CheckCircle2 size={16} className="text-green-600" /> : <Upload size={16} className="text-secondary" />}
        {importing ? 'Importing...' : label}
      </Button>
    </>
  );
}

export default function Admin() {
  const { data: stats, isLoading, isError, error } = useGetAdminStats();
  const { toast } = useToast();

  const isUnauthorized =
    isError &&
    error !== null &&
    typeof error === 'object' &&
    'status' in error &&
    (error as { status: number }).status === 403;

  if (!isLoading && isUnauthorized) {
    return (
      <div className="flex flex-col items-center justify-center min-h-full px-6 text-center">
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <ShieldOff size={32} className="text-destructive" />
        </div>
        <h2 className="text-xl font-bold text-foreground mb-2">Access Denied</h2>
        <p className="text-sm text-muted-foreground">
          This section is only available to admin users.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background p-6 pt-12">
      <h1 className="text-2xl font-bold mb-6 text-secondary">Admin Dashboard</h1>

      <div className="grid grid-cols-1 gap-4">
        <Card className="shadow-sm border-none bg-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Package size={16} /> Products Database
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {isLoading ? <Skeleton className="h-8 w-16" /> : stats?.total_products || 0}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Total ingredients available</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-none bg-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <BookOpen size={16} /> Recipe Database
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {isLoading ? <Skeleton className="h-8 w-16" /> : stats?.total_recipes || 0}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Total meals in system</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-none bg-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Users size={16} /> Active Users
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {isLoading ? <Skeleton className="h-8 w-16" /> : stats?.active_users || 0}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Registered households</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-8 space-y-3">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-bold text-foreground">Recipes</h2>
          <Badge variant="outline" className="text-[10px] text-muted-foreground">CSV: name,cuisine,course,diet_types,prep_time,servings</Badge>
        </div>
        <Button
          variant="outline"
          className="w-full justify-start gap-2 rounded-xl h-12 font-semibold border-border"
          onClick={() => downloadCsvWithAuth('/api/admin/recipes/export', 'recipes.csv', toast)}
        >
          <Download size={16} className="text-secondary" />
          Export Recipes as CSV
        </Button>
        <ImportButton
          label="Import Recipes from CSV"
          path="/api/admin/recipes/import"
          toast={toast}
        />
      </div>

      <div className="mt-6 space-y-3">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-bold text-foreground">Products</h2>
          <Badge variant="outline" className="text-[10px] text-muted-foreground">CSV: name,category,unit</Badge>
        </div>
        <Button
          variant="outline"
          className="w-full justify-start gap-2 rounded-xl h-12 font-semibold border-border"
          onClick={() => downloadCsvWithAuth('/api/admin/products/export', 'products.csv', toast)}
        >
          <Download size={16} className="text-secondary" />
          Export Products as CSV
        </Button>
        <ImportButton
          label="Import Products from CSV"
          path="/api/admin/products/import"
          toast={toast}
        />
      </div>
    </div>
  );
}
