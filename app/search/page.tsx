"use client";

import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useLayoutEffect,
  useMemo,
} from "react";
import { Store, Compass } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ProductCard } from "@/components/ui/ProductCard";
import SearchAutocomplete from "@/components/ui/SearchAutocomplete";
import { ProductModal } from "@/components/ui/ProductModalLazy";
import { SellerCard } from "@/components/ui/SellerCard";
import { CategoryFilter } from "@/components/ui/CategoryFilter";
import { NotifyMeSheet } from "@/components/ui/NotifyMeSheet";
import {
  ProductCardSkeleton,
  SellerCardSkeleton,
} from "@/components/ui/Skeleton";
import { applyLikeChange } from "@/lib/handle-like-change";
import { useProductModalStack } from "@/lib/use-product-modal-stack";
import { getViewerUserId } from "@/lib/viewer-session";
import { useDebounce } from "@/lib/use-debounce";
import { Product, Seller, Category } from "@/lib/types";

function mapProductRow(p: any): Product {
  return {
    id: p.id,
    sellerId: p.seller_id,
    categoryId: p.category_id,
    title: p.title,
    description: p.description,
    price: p.price,
    images: p.images || [],
    stockQty: p.stock_qty,
    status: p.status,
    isFeatured: p.is_featured,
    likeCount: p.like_count || 0,
    viewCount: p.view_count,
    tags: p.tags || [],
    createdAt: p.created_at,
  };
}

function mapSellerRow(s: any): Seller {
  return {
    id: s.id,
    username: s.username,
    fullName: s.full_name,
    displayName: s.full_name || s.username,
    avatarUrl: s.avatar_url,
    role: s.role,
    whatsappNum: s.whatsapp_num,
    messengerUrl: s.messenger_url,
    instagramHandle: s.instagram_handle,
    tiktokHandle: s.tiktok_handle,
  };
}

export default function SearchPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get("q") || "");
  const [tab, setTab] = useState<"products" | "sellers">("products");
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [currentProfile, setCurrentProfile] = useState<any>(null);
  const [selectedCat, setSelectedCat] = useState("all");
  const [notifyProduct, setNotifyProduct] = useState<Product | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [likedProductIds, setLikedProductIds] = useState<Set<string>>(
    new Set(),
  );
  const productModal = useProductModalStack();
  const supabase = createClient();
  const tabsBarRef = useRef<HTMLDivElement>(null);
  const productsTabRef = useRef<HTMLButtonElement>(null);
  const sellersTabRef = useRef<HTMLButtonElement>(null);
  const [tabUnderline, setTabUnderline] = useState({ left: 0, width: 0 });
  const [tabUnderlineReady, setTabUnderlineReady] = useState(false);

  // Collect unique tags from search results for guided search chips
  const guidedTags = useMemo(() => {
    const tagSet = new Set<string>();
    products.forEach((p) => {
      (p.tags || []).forEach((t) => tagSet.add(t));
    });
    return Array.from(tagSet).slice(0, 8);
  }, [products]);

  const measureTabUnderline = useCallback(() => {
    const active =
      tab === "products" ? productsTabRef.current : sellersTabRef.current;
    const bar = tabsBarRef.current;
    if (!active || !bar) return;
    setTabUnderline({
      left: active.offsetLeft,
      width: active.offsetWidth,
    });
  }, [tab]);

  useLayoutEffect(() => {
    measureTabUnderline();
    const frame = requestAnimationFrame(() => setTabUnderlineReady(true));
    return () => cancelAnimationFrame(frame);
  }, [measureTabUnderline, products.length, sellers.length]);

  useEffect(() => {
    window.addEventListener("resize", measureTabUnderline);
    return () => window.removeEventListener("resize", measureTabUnderline);
  }, [measureTabUnderline]);

  const handleLikeChange = (
    productId: string,
    isLiked: boolean,
    changed = true,
  ) => {
    applyLikeChange(
      productId,
      isLiked,
      changed,
      setLikedProductIds,
      setProducts,
      productModal.setCurrentProduct,
    );
  };

  // Load user, categories and favorites once on mount
  useEffect(() => {
    async function loadStatic() {
      try {
        const userId = await getViewerUserId(supabase);
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user ?? null;
        setCurrentUser(user);

        let profile = null;
        if (userId) {
          const { data: userProfile } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", userId)
            .single();
          profile = userProfile;
          setCurrentProfile(profile);
        }

        const [categoriesRes, favoritesRes] = await Promise.all([
          supabase.from("categories").select("*"),
          userId
            ? supabase
                .from("favorites")
                .select("product_id")
                .eq("user_id", userId)
            : Promise.resolve({ data: [] }),
        ]);

        if (favoritesRes.data) {
          setLikedProductIds(
            new Set(favoritesRes.data.map((f: any) => f.product_id)),
          );
        }

        if (categoriesRes.data) {
          setCategories(
            categoriesRes.data.map((c) => ({
              id: c.id,
              name: c.name,
              emoji: c.emoji,
              productCount: c.product_count,
            })),
          );
        }
      } catch (error) {
        console.error("Error fetching static data:", error);
      }
    }
    loadStatic();
  }, []);

  const debouncedQuery = useDebounce(query, 300);

  // Keep `query` state in sync with the URL `q` param
  useEffect(() => {
    const q = searchParams.get("q") || "";
    setQuery(q);
  }, [searchParams]);

  // Server-side search: call RPCs when query, tab, or category changes
  useEffect(() => {
    let cancelled = false;

    async function runSearch() {
      setLoading(true);
      try {
        const q = debouncedQuery.trim();
        const catId =
          selectedCat !== "all" &&
          selectedCat !== "suggested" &&
          selectedCat !== "trending"
            ? selectedCat
            : undefined;

        if (tab === "products") {
          const { data: rpcData, error: rpcError } = await supabase.rpc(
            "search_products",
            {
              q: q || "",
              cat_id: catId ?? null,
              result_limit: 50,
              result_offset: 0,
            },
          );

          if (!cancelled) {
            if (rpcError) {
              console.warn(
                "search_products RPC failed, falling back to direct query",
                rpcError,
              );
              let qb = supabase
                .from("products")
                .select("*")
                .neq("status", "draft")
                .order("created_at", { ascending: false })
                .limit(50);

              if (q) {
                qb = qb.or(
                  `title.ilike.%${q}%,description.ilike.%${q}%`,
                );
              }
              if (catId) {
                qb = qb.eq("category_id", catId);
              }

              const { data } = await qb;
              if (!cancelled && data) {
                setProducts(data.map(mapProductRow));
              }
            } else {
              setProducts((rpcData || []).map(mapProductRow));
            }
          }
        }

        if (tab === "sellers") {
          const { data: rpcData, error: rpcError } = await supabase.rpc(
            "search_sellers",
            {
              q: q || "",
              result_limit: 50,
              result_offset: 0,
            },
          );

          if (!cancelled) {
            if (rpcError) {
              console.warn(
                "search_sellers RPC failed, falling back to direct query",
                rpcError,
              );
              let qb = supabase
                .from("profiles")
                .select("*")
                .eq("role", "seller")
                .order("created_at", { ascending: false })
                .limit(50);

              if (q) {
                qb = qb.or(
                  `username.ilike.%${q}%,full_name.ilike.%${q}%`,
                );
              }

              const { data } = await qb;
              if (!cancelled && data) {
                setSellers(data.map(mapSellerRow));
              }
            } else {
              setSellers((rpcData || []).map(mapSellerRow));
            }
          }
        }
      } catch (error) {
        console.error("Error running search:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    runSearch();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, tab, selectedCat]);

  const sellersById = useMemo(
    () => new Map(sellers.map((s) => [s.id, s])),
    [sellers],
  );

  const results = tab === "products" ? products : sellers;

  const trendingCategories = useMemo(
    () =>
      categories.slice(0, 6).map((c) => ({
        id: c.id,
        name: c.name,
        emoji: c.emoji,
      })),
    [categories],
  );

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 pb-24 md:pb-12">
      {/* Pinterest-style search header */}
      <div className="pt-6 pb-4 space-y-4">
        <div className="flex items-center gap-3 mb-1">
          <Compass className="w-5 h-5 text-zinc-400" />
          <h1 className="text-lg font-bold text-zinc-900">Explore</h1>
        </div>

        {/* Primary search input — large variant */}
        <SearchAutocomplete
          initial={query}
          size="lg"
          placeholder="Search products, sellers, tags..."
          trendingCategories={trendingCategories}
          onQueryChange={setQuery}
        />

        {/* Guided search tag chips (Pinterest-style) — shown after search */}
        {query.trim() && guidedTags.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {guidedTags.map((tag) => (
              <button
                key={tag}
                onClick={() => {
                  setQuery(tag);
                  router.push(`/search?q=${encodeURIComponent(tag)}`);
                }}
                className={`px-3 py-1.5 rounded-full text-sm transition-colors ${
                  query.trim().toLowerCase() === tag.toLowerCase()
                    ? "bg-zinc-900 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Seller store link */}
      {currentProfile?.role === "seller" && (
        <button
          onClick={() => router.push(`/${currentProfile.username}`)}
          className="flex items-center gap-3 w-full p-3 mb-4 bg-zinc-50 border border-zinc-100 text-zinc-900 rounded-2xl hover:bg-zinc-100 transition-all"
        >
          <div className="w-9 h-9 bg-zinc-200 rounded-full flex items-center justify-center">
            <Store className="w-4 h-4 text-zinc-600" />
          </div>
          <div className="text-left">
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">
              Your Store
            </p>
            <p className="text-sm font-medium text-zinc-700">
              View your seller profile
            </p>
          </div>
        </button>
      )}

      {/* Tabs & results count */}
      <div className="border-b border-zinc-100 mb-6">
        <div className="flex items-end justify-between">
          <div ref={tabsBarRef} className="relative flex gap-1">
            <button
              ref={productsTabRef}
              type="button"
              onClick={() => setTab("products")}
              className={`px-4 pb-3 pt-2 text-sm font-semibold transition-colors relative ${
                tab === "products"
                  ? "text-zinc-900"
                  : "text-zinc-400 hover:text-zinc-600"
              }`}
            >
              Products
              {!loading && (
                <span className="ml-1.5 text-xs text-zinc-400 font-normal">
                  {products.length}
                </span>
              )}
            </button>
            <button
              ref={sellersTabRef}
              type="button"
              onClick={() => setTab("sellers")}
              className={`px-4 pb-3 pt-2 text-sm font-semibold transition-colors relative ${
                tab === "sellers"
                  ? "text-zinc-900"
                  : "text-zinc-400 hover:text-zinc-600"
              }`}
            >
              Sellers
              {!loading && (
                <span className="ml-1.5 text-xs text-zinc-400 font-normal">
                  {sellers.length}
                </span>
              )}
            </button>
            <div
              aria-hidden
              className={`absolute bottom-0 h-0.5 bg-zinc-900 rounded-full ${
                tabUnderlineReady
                  ? "transition-[left,width] duration-300 ease-out"
                  : ""
              }`}
              style={{
                left: tabUnderline.left,
                width: tabUnderline.width,
              }}
            />
          </div>

          {query.trim() && (
            <span className="text-sm text-zinc-400 pb-3">
              {results.length} result{results.length !== 1 ? "s" : ""}
            </span>
          )}
        </div>
      </div>

      {/* Category filter for products */}
      {tab === "products" && (
        <div className="mb-6">
          <CategoryFilter
            categories={categories}
            selectedId={selectedCat}
            onSelect={setSelectedCat}
            showVirtualCategories={true}
          />
        </div>
      )}

      {/* Results grid */}
      <div className="min-h-[40vh]">
        {loading ? (
          <div
            className={
              tab === "products"
                ? "columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-3 md:gap-4 space-y-3 md:space-y-4"
                : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            }
          >
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="break-inside-avoid">
                {tab === "products" ? (
                  <ProductCardSkeleton />
                ) : (
                  <SellerCardSkeleton />
                )}
              </div>
            ))}
          </div>
        ) : results.length > 0 ? (
          <div
            key={`${tab}-${selectedCat}-${debouncedQuery}`}
            className={
              tab === "products"
                ? "columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-3 md:gap-4 space-y-3 md:space-y-4 [content-visibility:auto]"
                : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            }
          >
            {tab === "products"
              ? (results as Product[]).map((p) => (
                  <div
                    key={p.id}
                    onClick={() => productModal.open(p)}
                    className="cursor-pointer break-inside-avoid"
                  >
                    <ProductCard
                      product={p}
                      sellerData={sellersById.get(p.sellerId)}
                      onNotifyMe={setNotifyProduct}
                      isLiked={likedProductIds.has(p.id)}
                      onLikeChange={handleLikeChange}
                      viewerUserId={currentUser?.id ?? null}
                    />
                  </div>
                ))
              : (results as Seller[]).map((s) => (
                  <div key={s.id}>
                    <SellerCard seller={s} />
                  </div>
                ))}
          </div>
        ) : (
          <div className="py-32 text-center flex flex-col items-center gap-6">
            <div className="w-16 h-16 bg-zinc-100 rounded-2xl flex items-center justify-center">
              <Compass className="w-8 h-8 text-zinc-300" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-bold text-zinc-900">
                No results found
              </h3>
              <p className="text-sm text-zinc-400 max-w-sm mx-auto">
                Try different keywords or browse categories above.
              </p>
            </div>
            <button
              onClick={() => {
                setQuery("");
                setSelectedCat("all");
                router.push("/search");
              }}
              className="px-6 py-2.5 bg-zinc-900 text-white rounded-full text-sm font-medium hover:bg-zinc-800 transition-colors"
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      <NotifyMeSheet
        product={notifyProduct}
        isOpen={!!notifyProduct}
        onClose={() => setNotifyProduct(null)}
      />

      <ProductModal
        product={productModal.product}
        isLiked={
          productModal.product
            ? likedProductIds.has(productModal.product.id)
            : false
        }
        viewerUserId={currentUser?.id ?? null}
        canGoBack={productModal.canGoBack}
        onBack={productModal.back}
        onClose={productModal.close}
        onProductClick={productModal.goToRelated}
        onLikeChange={handleLikeChange}
      />
    </div>
  );
}
