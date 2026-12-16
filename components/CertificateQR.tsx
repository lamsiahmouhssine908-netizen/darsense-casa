"use client";

import { useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Share2, ShieldCheck } from "lucide-react";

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
          title: `Certificat DarSense (${score}%) — ${title}`,
          text: `Diagnostic qualité de vie & santé DarSense (${neighborhood}) : ${score}% (${verdict})`,
          url: shareUrl,
        });
        return;
      } catch {
        // user cancelled
      }
    }
    handleCopy();
  };

  const badgeTone =
    score >= 72
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
      : score >= 50
      ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
      : "border-red-500/40 bg-red-500/10 text-red-400";

  return (
    <div className="print-card flex flex-col items-center justify-between gap-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 sm:flex-row">
      <div className="space-y-2 text-center sm:text-left">
        <div className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${badgeTone}`}>
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Badge B2B • Confort Certifié DarSense</span>
        </div>

        <h3 className="text-sm font-semibold text-white">
          Certificat vérifiable par QR Code (Annonces Mubawab / Avito / Airbnb)
        </h3>
        <p className="max-w-md text-xs leading-relaxed text-zinc-400">
          Scannez ce code pour ouvrir ce diagnostic en temps réel sur un autre smartphone ou l&apos;intégrer directement à une annonce immobilière à Casablanca.
        </p>

        <div className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start print:hidden">
          <button
            type="button"
            onClick={handleNativeShare}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Partager le Certificat</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Lien copié !" : "Copier le lien"}</span>
          </button>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-center rounded-xl border border-zinc-700 bg-white p-3 text-zinc-950">
        {shareUrl ? (
          <QRCodeSVG value={shareUrl} size={116} level="M" fgColor="#09090b" bgColor="#ffffff" />
        ) : (
          <div className="h-[116px] w-[116px] animate-pulse bg-zinc-200" />
        )}
        <span className="mt-1.5 font-mono text-[9px] font-bold tracking-wider text-zinc-700">
          SCAN VERIFY • {score}%
        </span>
      </div>
    </div>
  );
}
