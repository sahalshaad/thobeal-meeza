"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface WishlistItem {
  key: string;
  id: string;
  slug: string;
  name: string;
  name_ar?: string;
  category: string;
  price: number | null;
  image_url: string;
  sizes: string[];
  sold_out: boolean;
}

const WISH_KEY = "tam_wishlist";

interface WishlistContextValue {
  items: WishlistItem[];
  count: number;
  has: (key: string) => boolean;
  toggle: (item: WishlistItem) => void;
  remove: (key: string) => void;
  hydrated: boolean;
}

const WishlistContext = createContext<WishlistContextValue>({
  items: [],
  count: 0,
  has: () => false,
  toggle: () => {},
  remove: () => {},
  hydrated: false,
});

function readStored(): WishlistItem[] {
  try {
    const raw = window.localStorage.getItem(WISH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((w) => w && w.key) : [];
  } catch {
    return [];
  }
}

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setItems(readStored());
    setHydrated(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === WISH_KEY) setItems(readStored());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const persist = useCallback((next: WishlistItem[]) => {
    setItems(next);
    try {
      window.localStorage.setItem(WISH_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors (private mode / quota)
    }
  }, []);

  const has = useCallback((key: string) => items.some((w) => w.key === key), [items]);

  const toggle = useCallback(
    (item: WishlistItem) => {
      const exists = items.some((w) => w.key === item.key);
      const next = exists ? items.filter((w) => w.key !== item.key) : [item, ...items];
      persist(next);
    },
    [items, persist]
  );

  const remove = useCallback(
    (key: string) => {
      persist(items.filter((w) => w.key !== key));
    },
    [items, persist]
  );

  return (
    <WishlistContext.Provider value={{ items, count: items.length, has, toggle, remove, hydrated }}>
      {children}
    </WishlistContext.Provider>
  );
}

export function useWishlist() {
  return useContext(WishlistContext);
}
