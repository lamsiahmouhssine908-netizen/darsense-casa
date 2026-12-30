export function isModelArtsWallConfigured(): boolean {
  return Boolean(process.env.HUAWEI_MODELARTS_WALL_URL?.trim() && process.env.HUAWEI_MODELARTS_TOKEN?.trim());
}

export function isModelArtsLlmConfigured(): boolean {
  return Boolean(process.env.HUAWEI_MODELARTS_LLM_URL?.trim() && process.env.HUAWEI_MODELARTS_TOKEN?.trim());
}

export async function invokeModelArtsWallVision(payload: {
  prompt: string;
  frames: { data: string; mimeType: string }[];
}): Promise<Record<string, unknown> | null> {
  if (!isModelArtsWallConfigured()) return null;
  try {
    const endpoint = process.env.HUAWEI_MODELARTS_WALL_URL!.trim();
    const token = process.env.HUAWEI_MODELARTS_TOKEN!.trim();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Auth-Token": token,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: process.env.HUAWEI_MODELARTS_MODEL || "homeinspector-wall-cv",
        prompt: payload.prompt,
        images: payload.frames.map((f) => `data:${f.mimeType};base64,${f.data}`),
      }),
      signal: AbortSignal.timeout(16000),
    });
    if (!res.ok) return null;
    const raw = await res.json();
    if (raw?.choices?.[0]?.message?.content) {
      return JSON.parse(raw.choices[0].message.content) as Record<string, unknown>;
    }
    return raw as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function invokeModelArtsJsonPrompt(prompt: string): Promise<Record<string, unknown> | null> {
  if (!isModelArtsLlmConfigured()) return null;
  try {
    const endpoint = process.env.HUAWEI_MODELARTS_LLM_URL!.trim();
    const token = process.env.HUAWEI_MODELARTS_TOKEN!.trim();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Auth-Token": token,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: process.env.HUAWEI_MODELARTS_MODEL || "pangu-or-qwen",
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Tu es le moteur IA de HomeInspector sur Huawei Cloud ModelArts. Réponds uniquement en JSON valide.",
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content ?? data?.result;
    if (typeof text === "string") {
      const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      return JSON.parse(cleaned) as Record<string, unknown>;
    }
    if (text && typeof text === "object") return text as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}
