"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Search as SearchIcon,
  X,
  Clock,
  TrendingUp,
  Store,
  Package,
} from "lucide-react";
import { useRouter } from "next/navigation";

interface Suggestion {
  id: string;
  title?: string;
  username?: string;
  full_name?: string;
  price?: number;
  images?: string[];
  score?: number;
}

interface TrendingCategory {
  id: string;
  name: string;
  emoji: string;
}

const RECENT_KEY = "recent_searches_v1";

export default function SearchAutocomplete({
  initial = "",
  className = "",
  inputClassName = "",
  placeholder = "Search",
  size = "default",
  trendingCategories = [],
  onQueryChange,
}: {
  initial?: string;
  className?: string;
  inputClassName?: string;
  placeholder?: string;
  size?: "default" | "lg";
  trendingCategories?: TrendingCategory[];
  onQueryChange?: (query: string) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initial);
  const [suggestions, setSuggestions] = useState<{
    products: Suggestion[];
    sellers: Suggestion[];
  }>({ products: [], sellers: [] });
  const [correction, setCorrection] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const abortRef = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, any>());
  const debouncedRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxIdRef = useRef<string>(
    `search-autocomplete-${Math.random().toString(36).slice(2)}`,
  );
  const lastShortQueryTimeRef = useRef<number>(0);
  const [isFocused, setIsFocused] = useState(false);

  // Sync with external initial prop changes
  useEffect(() => {
    setQuery(initial);
  }, [initial]);

  // Close on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const target = e.target as Node | null;
      if (target && !containerRef.current.contains(target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (debouncedRef.current) window.clearTimeout(debouncedRef.current);
    };
  }, []);

  useEffect(() => {
    if (!query) {
      setSuggestions({ products: [], sellers: [] });
      setCorrection(null);
      return;
    }

    const q = query.trim();
    if (!q) return;

    const now = Date.now();
    if (q.length === 1) {
      if (now - lastShortQueryTimeRef.current < 400) {
        setLoading(false);
        return;
      }
      lastShortQueryTimeRef.current = now;
    }

    if (cache.current.has(q)) {
      const cached = cache.current.get(q);
      setSuggestions({
        products: cached.products ?? [],
        sellers: cached.sellers ?? [],
      });
      setCorrection(cached.correction ?? null);
      return;
    }

    setLoading(true);
    if (debouncedRef.current) window.clearTimeout(debouncedRef.current);
    const debounceDelay = q.length <= 1 ? 75 : 150;
    debouncedRef.current = window.setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      abortRef.current = new AbortController();
      try {
        const res = await fetch(
          `/api/autocomplete?q=${encodeURIComponent(q)}`,
          { signal: abortRef.current.signal },
        );
        if (!res.ok) throw new Error("fetch failed");
        const data = await res.json();
        cache.current.set(q, data);
        setSuggestions({
          products: data.products ?? [],
          sellers: data.sellers ?? [],
        });
        setCorrection(data.correction ?? null);
      } catch (err) {
        // ignore aborts
      } finally {
        setLoading(false);
      }
    }, debounceDelay);
  }, [query]);

  const saveRecent = (term: string) => {
    try {
      const next = [term, ...recent.filter((r) => r !== term)].slice(0, 8);
      setRecent(next);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleSubmit = (term?: string) => {
    const q = term ?? query;
    if (!q) return;
    saveRecent(q);
    setOpen(false);
    setActiveIndex(-1);
    onQueryChange?.(q);
    router.push(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleClearRecent = (term: string) => {
    const next = recent.filter((r) => r !== term);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  };

  const handleClearAllRecent = () => {
    setRecent([]);
    localStorage.removeItem(RECENT_KEY);
  };

  const items = useMemo(() => {
    const productItems = suggestions.products.map((p) => ({
      type: "product",
      id: p.id,
      label: p.title || "",
    }));
    const sellerItems = suggestions.sellers.map((s) => ({
      type: "seller",
      id: s.id,
      label: s.username || s.full_name || "",
    }));
    const recentItems = recent.map((r) => ({
      type: "recent",
      id: r,
      label: r,
    }));
    return [...recentItems, ...productItems, ...sellerItems];
  }, [suggestions, recent]);

  const startsWith = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q)
      return { products: [] as Suggestion[], sellers: [] as Suggestion[] };
    const p = suggestions.products.filter((pr) =>
      (pr.title || "").toLowerCase().startsWith(q),
    );
    const s = suggestions.sellers.filter((sr) =>
      (sr.username || sr.full_name || "").toLowerCase().startsWith(q),
    );
    return { products: p, sellers: s };
  }, [suggestions, query]);

  const otherItems = useMemo(() => {
    const startProductIds = new Set(startsWith.products.map((p) => p.id));
    const startSellerIds = new Set(startsWith.sellers.map((s) => s.id));
    return items.filter((it) => {
      if (it.type === "product" && startProductIds.has(it.id)) return false;
      if (it.type === "seller" && startSellerIds.has(it.id)) return false;
      return true;
    });
  }, [items, startsWith]);

  const startsWithItems = useMemo(() => {
    const p = startsWith.products.map((pr) => ({
      type: "product",
      id: pr.id,
      label: pr.title || "",
    }));
    const s = startsWith.sellers.map((sr) => ({
      type: "seller",
      id: sr.id,
      label: sr.username || sr.full_name || "",
    }));
    return [...p, ...s];
  }, [startsWith]);

  const visibleItems = useMemo(() => {
    return [...startsWithItems, ...otherItems];
  }, [startsWithItems, otherItems]);
  const startsWithCount = startsWithItems.length;

  const hasQuery = query.trim().length > 0;
  const showIdleOverlay =
    open && !hasQuery && (recent.length > 0 || trendingCategories.length > 0);
  const showResultsOverlay = open && hasQuery && visibleItems.length > 0;

  const isLarge = size === "lg";

  return (
    <div className={`relative w-full ${className}`} ref={containerRef}>
      <div className="w-full relative group">
        <SearchIcon
          className={`absolute top-1/2 -translate-y-1/2 text-zinc-400 group-focus-within:text-zinc-600 transition-colors ${
            isLarge ? "left-5 w-5 h-5" : "left-4 w-4 h-4"
          }`}
        />
        <input
          type="text"
          aria-label="Search"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxIdRef.current}
          aria-activedescendant={
            activeIndex >= 0
              ? `${listboxIdRef.current}-item-${activeIndex}`
              : undefined
          }
          placeholder={placeholder}
          className={`w-full bg-zinc-100 border-none rounded-full font-medium focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:bg-white focus:shadow-lg transition-all ${
            isLarge
              ? "py-4 pl-14 pr-12 text-base"
              : "py-3 pl-12 pr-10 text-sm"
          } ${inputClassName}`}
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setOpen(true);
          }}
          onFocus={() => {
            setIsFocused(true);
            setOpen(true);
          }}
          onBlur={() => setIsFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (activeIndex >= 0 && visibleItems[activeIndex]) {
                handleSubmit(visibleItems[activeIndex].label);
              } else {
                handleSubmit();
              }
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((i) => Math.min(i + 1, visibleItems.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Escape") {
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
        />
        {hasQuery && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              onQueryChange?.("");
              setSuggestions({ products: [], sellers: [] });
              setCorrection(null);
            }}
            className={`absolute top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-600 hover:bg-zinc-200 transition-colors ${
              isLarge ? "right-4" : "right-3"
            }`}
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Idle overlay: recent searches + trending categories */}
      {showIdleOverlay && (
        <div className="absolute z-50 left-0 right-0 mt-2 bg-white rounded-2xl shadow-xl border border-zinc-100 overflow-hidden">
          {recent.length > 0 && (
            <div className="p-3">
              <div className="flex items-center justify-between px-2 mb-2">
                <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">
                  Recent
                </span>
                <button
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleClearAllRecent();
                  }}
                  className="text-xs text-zinc-400 hover:text-zinc-600 transition-colors"
                >
                  Clear all
                </button>
              </div>
              <div className="space-y-0.5">
                {recent.map((term) => (
                  <div
                    key={term}
                    className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-zinc-50 cursor-pointer group"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSubmit(term);
                    }}
                  >
                    <Clock className="w-4 h-4 text-zinc-300 flex-shrink-0" />
                    <span className="text-sm text-zinc-700 flex-grow truncate">
                      {term}
                    </span>
                    <button
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        handleClearRecent(term);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 text-zinc-400 hover:text-zinc-600 transition-opacity"
                      aria-label={`Remove ${term}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {trendingCategories.length > 0 && (
            <div className={`p-3 ${recent.length > 0 ? "border-t border-zinc-100" : ""}`}>
              <div className="flex items-center gap-1.5 px-2 mb-3">
                <TrendingUp className="w-3.5 h-3.5 text-zinc-400" />
                <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">
                  Popular Categories
                </span>
              </div>
              <div className="flex flex-wrap gap-2 px-1">
                {trendingCategories.map((cat) => (
                  <button
                    key={cat.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSubmit(cat.name);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-100 hover:bg-zinc-200 rounded-full text-sm text-zinc-700 transition-colors"
                  >
                    <span>{cat.emoji}</span>
                    <span>{cat.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Results overlay: autocomplete suggestions */}
      {showResultsOverlay && (
        <div className="absolute z-50 left-0 right-0 mt-2 bg-white rounded-2xl shadow-xl border border-zinc-100 overflow-hidden">
          {loading && (
            <div className="px-4 py-2 flex items-center gap-2 border-b border-zinc-50">
              <span className="animate-spin inline-block w-3 h-3 border-2 border-zinc-300 border-t-transparent rounded-full" />
              <span className="text-xs text-zinc-400">Searching...</span>
            </div>
          )}

          {correction && correction.toLowerCase() !== query.toLowerCase() && (
            <div className="px-4 py-2.5 bg-zinc-50 border-b border-zinc-100">
              <span className="text-sm text-zinc-500">Did you mean </span>
              <button
                className="text-sm font-semibold text-zinc-900 hover:underline"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setQuery(correction || "");
                  handleSubmit(correction || undefined);
                }}
              >
                {correction}
              </button>
              <span className="text-sm text-zinc-500">?</span>
            </div>
          )}

          <ul
            id={listboxIdRef.current}
            role="listbox"
            className="max-h-80 overflow-auto py-1"
          >
            {startsWithCount > 0 && (
              <li className="px-4 py-1.5 text-xs font-semibold text-zinc-400 uppercase tracking-wide">
                Best matches
              </li>
            )}

            {startsWithItems.map((it, idx) => {
              const label = it.label || "";
              const parts = query
                ? label.split(new RegExp(`(${escapeRegExp(query)})`, "gi"))
                : [label];
              const isActive = activeIndex === idx;
              return (
                <li
                  id={`${listboxIdRef.current}-item-${idx}`}
                  key={`${it.type}-${it.id}-${idx}`}
                  role="option"
                  aria-selected={isActive}
                  className={`px-4 py-2.5 cursor-pointer flex items-center gap-3 transition-colors ${
                    isActive ? "bg-zinc-100" : "hover:bg-zinc-50"
                  }`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSubmit(it.label);
                  }}
                >
                  {it.type === "product" ? (
                    <Package className="w-4 h-4 text-zinc-300 flex-shrink-0" />
                  ) : (
                    <Store className="w-4 h-4 text-zinc-300 flex-shrink-0" />
                  )}
                  <span className="text-sm truncate">
                    {parts.map((part, i) =>
                      part.toLowerCase() === (query || "").toLowerCase() ? (
                        <span key={i} className="font-semibold text-zinc-900">
                          {part}
                        </span>
                      ) : (
                        <span key={i} className="text-zinc-500">
                          {part}
                        </span>
                      ),
                    )}
                  </span>
                </li>
              );
            })}

            {otherItems.length > 0 && startsWithCount > 0 && (
              <li className="px-4 py-1.5 text-xs font-semibold text-zinc-400 uppercase tracking-wide mt-1">
                More suggestions
              </li>
            )}

            {otherItems.map((it, oIdx) => {
              const idx = startsWithCount + oIdx;
              const label = it.label || "";
              const parts = query
                ? label.split(new RegExp(`(${escapeRegExp(query)})`, "gi"))
                : [label];
              const isActive = activeIndex === idx;
              return (
                <li
                  id={`${listboxIdRef.current}-item-${idx}`}
                  key={`${it.type}-${it.id}-${idx}`}
                  role="option"
                  aria-selected={isActive}
                  className={`px-4 py-2.5 cursor-pointer flex items-center gap-3 transition-colors ${
                    isActive ? "bg-zinc-100" : "hover:bg-zinc-50"
                  }`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSubmit(it.label);
                  }}
                >
                  {it.type === "product" ? (
                    <Package className="w-4 h-4 text-zinc-300 flex-shrink-0" />
                  ) : it.type === "seller" ? (
                    <Store className="w-4 h-4 text-zinc-300 flex-shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-zinc-300 flex-shrink-0" />
                  )}
                  <span className="text-sm truncate flex-grow">
                    {parts.map((part, i) =>
                      part.toLowerCase() === (query || "").toLowerCase() ? (
                        <span key={i} className="font-semibold text-zinc-900">
                          {part}
                        </span>
                      ) : (
                        <span key={i} className="text-zinc-500">
                          {part}
                        </span>
                      ),
                    )}
                  </span>
                  {it.type === "recent" && (
                    <button
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        handleClearRecent(it.label);
                      }}
                      className="p-1 text-zinc-300 hover:text-zinc-500 transition-colors"
                      aria-label={`Clear recent ${it.label}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </li>
              );
            })}

            {visibleItems.length === 0 && !loading && (
              <li className="px-4 py-3 text-sm text-zinc-400 text-center">
                No results found
              </li>
            )}

            <li className="border-t border-zinc-100 mt-1">
              <button
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSubmit();
                }}
                className="w-full px-4 py-2.5 text-sm font-medium text-zinc-600 hover:bg-zinc-50 text-left flex items-center gap-2 transition-colors"
              >
                <SearchIcon className="w-4 h-4 text-zinc-400" />
                See all results for &ldquo;{query}&rdquo;
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

function escapeRegExp(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
