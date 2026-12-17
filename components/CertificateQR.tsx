"use client";

import { useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Share2 } from "lucide-react";

interface Props {
  scanId: string;
  title: string;
  neighborhood: string;
  score: number;
  verdict: string;
}

export default function CertificateQR({ scanId, title, neighborhood, score, verdict }: Props) {
  const [shareUrl, setShareUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setShareUrl(`${window.location.origin}/report?id=${scanId}`);
  }, [scanId]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!shareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Certificat DarSense (${score}/100) — ${title}`,
          text: `Diagnostic qualité de vie DarSense (${neighborhood}) : ${score}/100 (${verdict})`,
          url: shareUrl,
        });
        return;
      } catch {
        // user cancelled
      }
    }
    handleCopy();
  };

  return (
    <div className="print-card flex flex-col items-center gap-4 rounded-2xl border border-white/[0.10] bg-white/[0.05] p-5 text-center backdrop-blur-xl">
      <div className="rounded-2xl bg-white p-3 text-[#0D0F14]">
        {shareUrl ? (
          <QRCodeSVG value={shareUrl} size={112} level="M" fgColor="#0D0F14" bgColor="#FFFFFF" />
        ) : (
          <div className="h-[112px] w-[112px] animate-pulse rounded-lg bg-zinc-200" />
        )}
      </div>

      <div>
        <div className="text-sm font-semibold text-white">Certificat QR vérifiable</div>
        <p className="mt-0.5 text-xs text-white/50">Scannez ou partagez ce diagnostic</p>
      </div>

      <div className="flex w-full items-center gap-2.5 print:hidden">
        <button
          type="button"
          onClick={handleNativeShare}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
        >
          <Share2 className="h-4 w-4" strokeWidth={1.75} />
          <span>Partager</span>
        </button>

        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copier le lien"
          className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.08] px-4 text-xs font-semibold text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-95"
        >
          {copied ? (
            <Check className="h-4 w-4 text-[#10B981]" strokeWidth={1.75} />
          ) : (
            <Copy className="h-4 w-4" strokeWidth={1.75} />
          )}
          <span>{copied ? "Copié" : "Lien"}</span>
        </button>
      </div>
    </div>
  );
}
