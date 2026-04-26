import React, { useState } from 'react';
import { useGetKitchenItems, useDeleteKitchenItem } from '@workspace/api-client-react';
import { Search, Plus, Trash2, Edit2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const CATEGORIES = ['All', 'Fresh Vegetables', 'Fresh Fruits', 'Dairy Paneer', 'Grains Rice', 'Spices Masalas'];

export default function Kitchen() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  
  const { data: items, isLoading } = useGetKitchenItems({
    search: search || undefined,
    category: category !== 'All' ? category : undefined
  });

  const deleteItem = useDeleteKitchenItem();

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      <div className="bg-white px-6 pt-12 pb-4 shadow-sm sticky top-0 z-20">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-2xl font-bold">My Kitchen</h1>
          <Badge variant="secondary" className="bg-primary/20 text-secondary border-none">{items?.length || 0} Items</Badge>
        </div>
        
        <div className="relative mb-4 flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground h-5 w-5" />
            <Input 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search kitchen..." 
              className="w-full pl-12 h-12 rounded-full border-border bg-muted/50 focus-visible:ring-secondary"
            />
          </div>
          <Button className="h-12 w-12 rounded-full bg-secondary hover:bg-accent text-white p-0 flex-shrink-0 shadow-md">
            <Plus size={24} />
          </Button>
        </div>

        <ScrollArea className="w-full whitespace-nowrap mb-2">
          <div className="flex space-x-2 pb-2">
            {CATEGORIES.map(c => (
              <Badge 
                key={c}
                variant={category === c ? 'default' : 'secondary'}
                className={`px-4 py-1.5 rounded-full cursor-pointer text-sm font-medium ${category === c ? 'bg-secondary text-white hover:bg-secondary/90' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                onClick={() => setCategory(c)}
              >
                {c}
              </Badge>
            ))}
          </div>
          <ScrollBar orientation="horizontal" className="hidden" />
        </ScrollArea>
      </div>

      <div className="px-6 mt-6 grid grid-cols-1 gap-3">
        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-[16px]" />
          ))
        ) : items?.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <div className="text-4xl mb-4 opacity-50">🥬</div>
            <p>Your kitchen is empty.</p>
            <p className="text-sm">Add items to keep track of your stock.</p>
          </div>
        ) : (
          items?.map((item: any) => (
            <div key={item.id} className="bg-white rounded-[16px] p-4 shadow-sm border border-border flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center text-2xl flex-shrink-0">
                {item.cat_emoji || '📦'}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-foreground truncate">{item.name}</h4>
                {item.brand && <p className="text-xs text-muted-foreground truncate">{item.brand}</p>}
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <span className="font-bold text-secondary text-lg">{item.qty}</span>
                  <span className="text-xs text-muted-foreground ml-1">{item.unit}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <button className="text-muted-foreground hover:text-primary transition-colors p-1">
                    <Edit2 size={14} />
                  </button>
                  <button 
                    className="text-muted-foreground hover:text-destructive transition-colors p-1"
                    onClick={() => deleteItem.mutate({ id: item.id })}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
