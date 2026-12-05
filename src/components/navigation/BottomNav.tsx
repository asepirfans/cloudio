"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Search, Library } from "lucide-react";
import { clsx } from "clsx";

const NAV_ITEMS = [
  { href: "/", label: "Beranda", icon: Home },
  { href: "/search", label: "Cari", icon: Search },
  { href: "/library", label: "Koleksi", icon: Library },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.07] bg-[#101012]/90 backdrop-blur-xl md:hidden"
      style={{
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
      aria-label="Navigasi utama"
    >
      <ul className="flex items-center justify-around h-[58px] px-2">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const isActive =
            href === "/" ? pathname === "/" : pathname.startsWith(href);

          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                className={clsx(
                  "flex flex-col items-center justify-center gap-1 h-[58px] w-full transition-colors active:scale-95 touch-manipulation",
                  isActive ? "text-[#f4f2ee]" : "text-[#7a7874] hover:text-[#b4b1ac]"
                )}
                aria-label={label}
                aria-current={isActive ? "page" : undefined}
              >
                <span
                  className={clsx(
                    "flex items-center justify-center w-11 h-7 rounded-full transition-colors",
                    isActive ? "bg-white/[0.09]" : "bg-transparent"
                  )}
                >
                  <Icon
                    size={20}
                    strokeWidth={isActive ? 2.3 : 1.8}
                    className={isActive ? "text-[#42b4ec]" : undefined}
                    aria-hidden="true"
                  />
                </span>
                <span className="text-[10px] font-semibold tracking-tight leading-none">
                  {label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
