import React from 'react';
import { useGetAdminStats } from '@workspace/api-client-react';
import { Package, BookOpen, Users, ShieldOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function Admin() {
  const { data: stats, isLoading, isError, error } = useGetAdminStats();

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

      <div className="mt-8 bg-muted/50 p-6 rounded-2xl border border-border text-center">
        <p className="text-muted-foreground text-sm font-medium mb-4">Database Management</p>
        <div className="space-y-3">
          <button className="w-full bg-white text-foreground font-semibold py-3 rounded-xl shadow-sm border border-border hover:bg-muted transition-colors">
            Manage Products
          </button>
          <button className="w-full bg-white text-foreground font-semibold py-3 rounded-xl shadow-sm border border-border hover:bg-muted transition-colors">
            Manage Recipes
          </button>
        </div>
      </div>
    </div>
  );
}
