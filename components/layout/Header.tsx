"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getViewerUserId } from "@/lib/viewer-session";
import { Search, Menu } from "lucide-react";
import { NotificationBell } from "@/components/ui/NotificationBell";
import SearchAutocomplete from "@/components/ui/SearchAutocomplete";

interface HeaderProps {
  onMenuClick?: () => void;
}

export function Header({ onMenuClick }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = createClient();
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);

  const isSearchPage = pathname === "/search";

  useEffect(() => {
    async function fetchUser() {
      const userId = await getViewerUserId(supabase);
      if (!userId) {
        setUser(null);
        setProfile(null);
        return;
      }
      setUser({ id: userId });
      const { data } = await supabase
        .from("profiles")
        .select("id,username,full_name,avatar_url,role")
        .eq("id", userId)
        .single();
      setProfile(data);
    }
    fetchUser();
  }, [supabase]);

  return (
    <header className="sticky top-0 w-full bg-white/80 backdrop-blur-md border-b border-zinc-100 z-50">
      <div className="max-w-7xl mx-auto px-4 md:px-6 h-16 flex items-center gap-4">
        {/* Mobile: hamburger + logo */}
        <div className="flex items-center gap-3 lg:hidden">
          <button
            onClick={onMenuClick}
            className="p-2 text-zinc-700 hover:bg-zinc-100 rounded-xl transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Link href="/" className="flex items-center gap-2 group">
            <div className="w-7 h-7 bg-zinc-900 rounded-full flex items-center justify-center">
              <Search className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="font-black text-lg tracking-tighter text-zinc-900">
              NearByt
            </span>
          </Link>
        </div>

        {/* Desktop search bar — hidden on /search page to avoid duplicate */}
        {!isSearchPage && (
          <div className="hidden lg:block flex-grow max-w-2xl">
            <SearchAutocomplete placeholder="Search products, sellers..." />
          </div>
        )}

        {/* Spacer when search is hidden */}
        {isSearchPage && <div className="hidden lg:block flex-grow" />}

        <div className="flex items-center gap-1 ml-auto">
          <button
            onClick={() => router.push("/search")}
            className="lg:hidden p-2 text-zinc-700 hover:bg-zinc-100 rounded-full transition-colors"
            aria-label="Search"
          >
            <Search className="w-5 h-5" />
          </button>

          {user && <NotificationBell userId={user.id} />}

          <div className="hidden lg:block h-5 w-px bg-zinc-200 mx-1" />

          {user ? (
            <button
              onClick={() => router.push("/account")}
              className="flex items-center gap-2 p-1 hover:bg-zinc-100 rounded-full transition-all group"
            >
              <img
                src={profile?.avatar_url || "https://picsum.photos/200"}
                alt="Profile"
                className="w-8 h-8 rounded-full border-2 border-white shadow-sm group-hover:border-zinc-200 transition-all"
                referrerPolicy="no-referrer"
              />
              <div className="hidden xl:block text-left mr-2">
                <div className="text-xs font-bold text-zinc-900 leading-none">
                  {profile?.full_name || profile?.username || "User"}
                </div>
                {profile?.role === "seller" && (
                  <div className="text-[9px] font-semibold text-zinc-400 uppercase tracking-wider mt-0.5">
                    Seller
                  </div>
                )}
              </div>
            </button>
          ) : (
            <button
              onClick={() => router.push("/login")}
              className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-full text-sm font-bold hover:bg-zinc-800 transition-all"
            >
              Login
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
