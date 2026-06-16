// Shared "add one item to the grocery cart" logic, extracted so pages other
// than Smart Shopping (e.g. Nutrition Pulse) can drop a food onto the user's
// provision list. Mirrors the Smart Shopping behaviour: merge into the current
// list if one exists, otherwise create a manual list on the fly (serialized so
// rapid taps can't spawn duplicates), then merge.
import { useRef } from 'react';
import {
  useGetProvisionLists,
  useUpdateProvisionList,
  type ProvisionList,
  type ProvisionListItem,
} from '@workspace/api-client-react';
import { supabase } from '@/lib/supabase';

async function authedFetch(path: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  return fetch(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
}

// Same name-keyed merge Smart Shopping uses: a second add of the same product
// sums the to-buy quantity instead of creating a duplicate row. We preserve the
// existing row's source tag (don't let a later plain add strip a "pulse" badge).
function mergeItem(existing: ProvisionListItem[], newItem: ProvisionListItem): ProvisionListItem[] {
  const lcName = newItem.name.toLowerCase().trim();
  const hit = existing.find(i => i.name.toLowerCase().trim() === lcName);
  return hit
    ? existing.map(i =>
        i === hit
          ? { ...i, qty_to_buy: i.qty_to_buy + newItem.qty_to_buy, purchased: false }
          : i,
      )
    : [...existing, newItem];
}

export function useAddToCart() {
  const { data: provisionLists, refetch } = useGetProvisionLists();
  const updateProvisionList = useUpdateProvisionList();
  const createLockRef = useRef<Promise<void> | null>(null);
  const newListRef = useRef<{ id: string; items: ProvisionListItem[] } | null>(null);

  const currentList = provisionLists?.[0];

  const addItem = async (newItem: ProvisionListItem): Promise<void> => {
    if (currentList?.id) {
      const next = mergeItem(currentList.items ?? [], newItem);
      await updateProvisionList.mutateAsync({ id: currentList.id, data: { items: next } });
      await refetch();
      return;
    }

    if (!newListRef.current && !createLockRef.current) {
      createLockRef.current = (async () => {
        const res = await authedFetch('/api/provision-lists', {
          method: 'POST',
          body: JSON.stringify({
            manual: true,
            week_start: new Date().toISOString().split('T')[0],
            items: [],
          }),
        });
        if (!res.ok) throw new Error('Could not create cart');
        const created = (await res.json()) as ProvisionList;
        newListRef.current = { id: created.id, items: created.items ?? [] };
      })();
    }
    if (createLockRef.current) {
      try {
        await createLockRef.current;
      } finally {
        createLockRef.current = null;
      }
    }

    const ref = newListRef.current;
    if (!ref) throw new Error('Could not create cart');
    ref.items = mergeItem(ref.items, newItem);
    await updateProvisionList.mutateAsync({ id: ref.id, data: { items: ref.items } });
    await refetch();
  };

  return { addItem };
}
