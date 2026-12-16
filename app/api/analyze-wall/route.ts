import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const { imageBase64, mimeType } = await req.json();

    if (!imageBase64) {
      return NextResponse.json({ error: "Image manquante" }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({
        humidityRisk: 42,
        moldDetected: false,
        fissuresDetected: false,
        visualSummary: "Mode démo : mur globalement sain avec légère humidité d'angle à surveiller.",
        wallScore: 68,
        usedAI: false,
      });
    }

    const prompt = `Tu es un inspecteur en pathologie du bâtiment à Casablanca.
Analyse cette photo de mur, plafond ou angle intérieur et détecte les signes d'humidité, moisissure (ghmouliya), cloques de peinture, salpêtre ou fissures.
Réponds UNIQUEMENT en JSON valide :
{
  "humidityRisk": number (0 à 100),
  "moldDetected": boolean,
  "fissuresDetected": boolean,
  "visualSummary": "Une phrase technique claire en français décrivant exactement ce que tu vois sur la surface.",
  "wallScore": number (0 à 100, où 100 = mur parfaitement sain)
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: mimeType || "image/jpeg",
                    data: imageBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        }),
      }
    );

    if (!res.ok) throw new Error("Gemini Vision failed");
    const data = await res.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = JSON.parse(rawText);

    return NextResponse.json({ ...parsed, usedAI: true });
  } catch {
    return NextResponse.json({
      humidityRisk: 58,
      moldDetected: true,
      fissuresDetected: false,
      visualSummary: "Analyse de secours : indices visuels de condensation/humidité en zone d'angle.",
      wallScore: 48,
      usedAI: false,
    });
  }
}
