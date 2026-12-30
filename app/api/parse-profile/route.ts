import { NextResponse } from "next/server";
import { HealthProfileId } from "@/lib/types";

const VALID_PROFILES: HealthProfileId[] = ["standard", "asthma", "rheumatism", "telework"];

export async function POST(req: Request) {
  let textInput = "";
  let audioBase64: string | undefined;
  let mimeType: string | undefined;

  const fallbackParse = (txt: string) => {
    const lower = (txt || "").toLowerCase();
    if (
      lower.includes("ضيق") ||
      lower.includes("ربو") ||
      lower.includes("asthm") ||
      lower.includes("حساسي") ||
      lower.includes("رطوب") ||
      lower.includes("غمول")
    ) {
      return {
        profile: "asthma" as HealthProfileId,
        transcript: txt || "عندي الضيقة والحساسية من الرطوبة",
        tags: ["Asthme", "Anti-Humidité"],
        engine: "oms-fallback" as const,
      };
    }
    if (lower.includes("رومات") || lower.includes("برود") || lower.includes("مفاصل") || lower.includes("rhum")) {
      return {
        profile: "rheumatism" as HealthProfileId,
        transcript: txt || "عندي الروماتيزم وبغيت دار مشمشة",
        tags: ["Rhumatisme", "Soleil Hiver"],
        engine: "oms-fallback" as const,
      };
    }
    if (lower.includes("صداع") || lower.includes("خدم") || lower.includes("bruit") || lower.includes("tele") || lower.includes("هدوء")) {
      return {
        profile: "telework" as HealthProfileId,
        transcript: txt || "كنخدم من الدار وبغيت الهدوء والريزو",
        tags: ["Télétravail", "Calme <45dB"],
        engine: "oms-fallback" as const,
      };
    }
    return {
      profile: "standard" as HealthProfileId,
      transcript: txt || "بحث عن سكن مريح وصحي",
      tags: ["Confort Global"],
      engine: "oms-fallback" as const,
    };
  };

  try {
    const body = await req.json();
    audioBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64 : undefined;
    mimeType = typeof body?.mimeType === "string" ? body.mimeType : undefined;
    textInput = typeof body?.text === "string" ? body.text : "";

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || (!audioBase64 && !textInput.trim())) {
      return NextResponse.json(fallbackParse(textInput));
    }

    const prompt = `Tu es l'assistant vocal et texte de HomeInspector à Casablanca. Tu comprends parfaitement la Darija marocaine, l'arabe et le français.
Analyse l'audio (ou le texte) de l'utilisateur décrivant sa situation de santé ou son besoin de logement.
Choisis le profil le plus adapté parmi : "standard", "asthma", "rheumatism", "telework".
Renvoie UNIQUEMENT un JSON valide :
{
  "transcript": "Transcription fidèle en Darija/FR de ce que l'utilisateur a dit",
  "profile": "standard" | "asthma" | "rheumatism" | "telework",
  "tags": ["2 ou 3 tags courts anonymes, ex: Asthme, Calme, Anti-Humidité"]
}`;

    const parts: Record<string, unknown>[] = [{ text: prompt }];
    if (audioBase64) {
      parts.push({ inlineData: { mimeType: mimeType || "audio/webm", data: audioBase64 } });
    } else if (textInput) {
      parts.push({ text: `Message utilisateur : ${textInput}` });
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-2.5-flash"}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!res.ok) throw new Error("Gemini Audio/Text parse failed");
    const data = await res.json();
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text);
    const safeProfile: HealthProfileId = VALID_PROFILES.includes(parsed?.profile)
      ? parsed.profile
      : fallbackParse(textInput).profile;

    return NextResponse.json({
      transcript: typeof parsed?.transcript === "string" ? parsed.transcript : textInput,
      profile: safeProfile,
      tags: Array.isArray(parsed?.tags) ? parsed.tags.slice(0, 4) : [],
      engine: "gemini",
    });
  } catch {
    return NextResponse.json(fallbackParse(textInput));
  }
}
