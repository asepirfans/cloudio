"use client";

import Link from "next/link";
import { AlertCircle, RotateCw, Home } from "lucide-react";

interface DetailErrorViewProps {
  title: string;
  description?: string;
  onRetry: () => void;
}

export function DetailErrorView({ title, description, onRetry }: DetailErrorViewProps) {
  return (
    <div className="w-full max-w-xl mx-auto px-4 pt-20 pb-28 flex flex-col items-center text-center">
      <div className="w-14 h-14 rounded-2xl bg-white/[0.06] border border-white/[0.09] flex items-center justify-center text-[#42b4ec] mb-4">
        <AlertCircle size={26} />
      </div>
      <h1 className="text-lg font-bold text-[#f4f2ee] tracking-tight">{title}</h1>
      <p className="text-xs sm:text-sm text-[#a6a39e] mt-2 max-w-sm leading-relaxed">
        {description || "Koneksi ke katalog musik sedang melambat atau terputus sementara. Coba muat ulang halaman."}
      </p>
      <div className="flex items-center gap-2.5 mt-6">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] text-[#090b0e] font-semibold text-xs transition-colors active:scale-95 cursor-pointer"
        >
          <RotateCw size={14} />
          <span>Coba Lagi</span>
        </button>
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-[#f4f2ee] font-medium text-xs transition-colors"
        >
          <Home size={14} />
          <span>Beranda</span>
        </Link>
      </div>
    </div>
  );
}
