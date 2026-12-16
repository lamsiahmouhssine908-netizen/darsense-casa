import { NextResponse } from "next/server";
import { HealthProfileId } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const { audioBase64, mimeType, text } = await req.json();
    const apiKey = process.env.GEMINI_API_KEY;

    const fallbackParse = (txt: string): { profile: HealthProfileId; transcript: string; tags: string[] } => {
      const lower = (txt || "").toLowerCase();
      if (
        lower.includes("ضيق") ||
        lower.includes("ربو") ||
        lower.includes("asthm") ||
        lower.includes("حساسي") ||
        lower.includes("رطوب")
      ) {
        return { profile: "asthma", transcript: txt || "عندي الضيقة والحساسية من الرطوبة", tags: ["Asthme", "Anti-Humidité"] };
      }
      if (lower.includes("رومات") || lower.includes("برود") || lower.includes("مفاصل") || lower.includes("rhum")) {
        return { profile: "rheumatism", transcript: txt || "عندي الروماتيزم وبغيت دار مشمشة", tags: ["Rhumatisme", "Soleil Hiver"] };
      }
      if (lower.includes("صداع") || lower.includes("خدم") || lower.includes("bruit") || lower.includes("tele") || lower.includes("هدوء")) {
        return { profile: "telework", transcript: txt || "كنخدم من الدار وبغيت الهدوء والريزو", tags: ["Télétravail", "Calme <45dB"] };
      }
      return { profile: "standard", transcript: txt || "بحث عن سكن مريح وصحي", tags: ["Confort Global"] };
    };

    if (!apiKey) {
      return NextResponse.json(fallbackParse(text || ""));
    }

    const prompt = `Tu es l'assistant vocal de DarSense à Casablanca. Tu comprends parfaitement la Darija marocaine, l'arabe et le français.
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
    } else if (text) {
      parts.push({ text: `Message utilisateur : ${text}` });
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      }
    );

    if (!res.ok) throw new Error("Gemini Audio failed");
    const data = await res.json();
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text);
    return NextResponse.json(parsed);
  } catch {
    return NextResponse.json({
      transcript: "عندي الضيقة وما كنحملش الرطوبة والصداع",
      profile: "asthma",
      tags: ["Asthme", "Anti-Humidité", "Mode Secours"],
    });
  }
}
