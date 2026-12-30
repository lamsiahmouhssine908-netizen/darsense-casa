"use client";

import { useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Share2, ShieldCheck } from "lucide-react";
import type { IotCertification } from "@/lib/types";

interface Props {
  scanId: string;
  title: string;
  neighborhood: string;
  score: number;
  verdict: string;
  iotCertification?: IotCertification;
}

export default function CertificateQR({
  scanId,
  title,
  neighborhood,
  score,
  verdict,
  iotCertification,
}: Props) {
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
          title: `Certificat HomeInspector (${score}/100) — ${title}`,
          text: `Diagnostic Home Score HomeInspector (${neighborhood}) : ${score}/100 (${verdict})`,
          url: shareUrl,
        });
        return;
      } catch {
        // user cancelled
      }
    }
    handleCopy();
  };

  const isCertified = Boolean(iotCertification?.certified);

  return (
    <div className="print-card flex flex-col items-center gap-4 rounded-2xl border border-[#CBD5E1] bg-white p-5 text-center shadow-[0_8px_24px_rgba(70,85,104,0.06)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
      {isCertified && iotCertification && (
        <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#10B981]/35 bg-[#ECFDF5] px-3 py-2 text-left dark:border-[#10B981]/30 dark:bg-[#10B981]/12">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669] dark:text-[#34D399]" />
            <div>
              <div className="text-[11px] font-bold text-[#059669] dark:text-[#34D399]">
                Badge « Logement Vérifié » · IoTDA
              </div>
              <div className="font-mono text-[9.5px] text-[#475569] dark:text-slate-300">
                {iotCertification.deviceId}
                {iotCertification.iotdaSignature
                  ? ` · #${iotCertification.iotdaSignature.slice(0, 10).toUpperCase()}`
                  : ""}
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[#10B981] px-2 py-0.5 text-[9px] font-bold uppercase text-white">
            Certifié
          </span>
        </div>
      )}

      <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3 text-[#465568] dark:border-transparent">
        {shareUrl ? (
          <QRCodeSVG value={shareUrl} size={112} level="M" fgColor="#465568" bgColor="#FFFFFF" />
        ) : (
          <div className="h-[112px] w-[112px] animate-pulse rounded-lg bg-slate-200" />
        )}
      </div>

      <div>
        <div className="text-sm font-semibold text-[#465568] dark:text-white">
          {isCertified ? "Certificat QR Infalsifiable · Huawei Cloud" : "Certificat QR vérifiable"}
        </div>
        <p className="mt-0.5 text-xs text-[#5D6A7B] dark:text-slate-400">
          {isCertified
            ? "Mesures physiques BLE 5.0 validées via Huawei IoTDA"
            : "Scannez ou partagez ce diagnostic"}
        </p>
      </div>

      <div className="flex w-full items-center gap-2.5 print:hidden">
        <button
          type="button"
          onClick={handleNativeShare}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#465568] px-5 text-sm font-semibold text-white transition hover:bg-[#374454] active:scale-[0.99] dark:bg-white dark:text-[#0F141B] dark:hover:bg-white/90"
        >
          <Share2 className="h-4 w-4" strokeWidth={1.75} />
          <span>Partager</span>
        </button>

        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copier le lien"
          className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-4 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] active:scale-95 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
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
