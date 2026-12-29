"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface CartItem {
  key: string; // `${productId}::${size}`
  productId: string;
  slug: string;
  name: string;
  name_ar?: string;
  size: string;
  qty: number;
  price: number | null; // effective final unit price (null = ask for price)
  basePrice: number | null;
  imageUrl: string;
}

const CART_KEY = "tam_cart_v1";

interface CartContextValue {
  items: CartItem[];
  count: number;
  subtotal: number;
  netSubtotal: number;
  savings: number;
  hasPendingPrice: boolean;
  isOpen: boolean;
  hydrated: boolean;
  toast: string | null;
  openDrawer: () => void;
  closeDrawer: () => void;
  addItem: (item: Omit<CartItem, "key" | "qty">, qty?: number, toastLabel?: string, openOnAdd?: boolean) => void;
  updateQty: (key: string, qty: number) => void;
  removeItem: (key: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue>({
  items: [],
  count: 0,
  subtotal: 0,
  netSubtotal: 0,
  savings: 0,
  hasPendingPrice: false,
  isOpen: false,
  hydrated: false,
  toast: null,
  openDrawer: () => {},
  closeDrawer: () => {},
  addItem: () => {},
  updateQty: () => {},
  removeItem: () => {},
  clearCart: () => {},
});

function readStored(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it) => it && typeof it.key === "string" && typeof it.productId === "string" && it.qty >= 1)
      .map((it) => ({
        key: String(it.key),
        productId: String(it.productId),
        slug: String(it.slug || ""),
        name: String(it.name || ""),
        name_ar: it.name_ar ? String(it.name_ar) : "",
        size: String(it.size || "Standard"),
        qty: Math.max(1, Math.min(20, Math.round(Number(it.qty) || 1))),
        price: it.price === null || it.price === undefined ? null : Number(it.price),
        basePrice: it.basePrice === null || it.basePrice === undefined ? null : Number(it.basePrice),
        imageUrl: String(it.imageUrl || ""),
      }));
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setItems(readStored());
    setHydrated(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === CART_KEY) setItems(readStored());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(t);
  }, [toast]);

  const persist = useCallback((next: CartItem[]) => {
    setItems(next);
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const addItem = useCallback(
    (item: Omit<CartItem, "key" | "qty">, qty = 1, toastLabel?: string, openOnAdd = true) => {
      const addQty = Math.max(1, Math.min(20, Math.round(qty) || 1));
      const key = `${item.productId}::${item.size}`;
      setItems((prev) => {
        const idx = prev.findIndex((p) => p.key === key);
        let next: CartItem[];
        if (idx >= 0) {
          next = prev.map((p, i) =>
            i === idx ? { ...p, ...item, key, qty: Math.min(20, p.qty + addQty) } : p
          );
        } else {
          next = [{ ...item, key, qty: addQty }, ...prev];
        }
        try {
          window.localStorage.setItem(CART_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (toastLabel) setToast(toastLabel);
      if (openOnAdd) setIsOpen(true);
    },
    []
  );

  const updateQty = useCallback(
    (key: string, qty: number) => {
      if (qty <= 0) {
        persist(items.filter((i) => i.key !== key));
        return;
      }
      const clamped = Math.max(1, Math.min(20, Math.round(qty)));
      persist(items.map((i) => (i.key === key ? { ...i, qty: clamped } : i)));
    },
    [items, persist]
  );

  const removeItem = useCallback(
    (key: string) => {
      persist(items.filter((i) => i.key !== key));
    },
    [items, persist]
  );

  const clearCart = useCallback(() => {
    persist([]);
  }, [persist]);

  const totals = useMemo(() => {
    let count = 0;
    let subtotal = 0;
    let netSubtotal = 0;
    let hasPendingPrice = false;
    for (const it of items) {
      count += it.qty;
      if (it.price === null || !Number.isFinite(it.price)) {
        hasPendingPrice = true;
      } else {
        const eff = it.price;
        const base = it.basePrice !== null && Number.isFinite(it.basePrice) && it.basePrice > eff ? it.basePrice : eff;
        subtotal += base * it.qty;
        netSubtotal += eff * it.qty;
      }
    }
    const savings = Math.max(0, subtotal - netSubtotal);
    return { count, subtotal, netSubtotal, savings, hasPendingPrice };
  }, [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        ...totals,
        isOpen,
        hydrated,
        toast,
        openDrawer: () => setIsOpen(true),
        closeDrawer: () => setIsOpen(false),
        addItem,
        updateQty,
        removeItem,
        clearCart,
      }}
    >
      {children}
      {toast ? (
        <div className="tam-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
