"use client";

import { Sidebar } from "@/components/navigation/Sidebar";
import { BottomNav } from "@/components/navigation/BottomNav";
import { DesktopPlayer } from "@/components/player/DesktopPlayer";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex flex-col h-dvh w-full max-w-full overflow-hidden md:p-2 md:gap-2"
      style={{ backgroundColor: "var(--color-bg)" }}
    >
      <div className="flex flex-1 min-h-0 w-full max-w-full overflow-hidden md:gap-2">
        <Sidebar />

        <main
          id="main-content"
          className="relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden w-full max-w-full pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-8 md:rounded-2xl md:border md:border-white/[0.07] md:bg-[#131315]"
        >
          <div
            className="hidden md:block pointer-events-none absolute inset-x-0 top-0 h-64 z-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(255, 250, 242, 0.03) 0%, transparent 100%)",
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 min-h-full">{children}</div>
        </main>
      </div>

      <DesktopPlayer />

      <BottomNav />
    </div>
  );
}
