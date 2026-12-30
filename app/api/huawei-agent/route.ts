import { NextResponse } from "next/server";
import {
  HUAWEI_AGENT_SKILLS,
  matchPromptToSkill,
  runHuaweiAgentSkill,
  type HuaweiAgentSkillId,
} from "@/ai-agent-skills/huawei-cloud-agent";

const VALID_SKILLS = new Set<string>(HUAWEI_AGENT_SKILLS.map((s) => s.id));

export async function GET() {
  return NextResponse.json({
    agent: "HomeInspector Huawei Cloud DevOps & Smart City Agent",
    topic: "Topic 1: Creating Innovative AI Applications Powered by Huawei Cloud",
    skills: HUAWEI_AGENT_SKILLS,
  });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { skill?: string; prompt?: string };
    let targetSkill: HuaweiAgentSkillId;

    if (body?.skill && VALID_SKILLS.has(body.skill)) {
      targetSkill = body.skill as HuaweiAgentSkillId;
    } else if (typeof body?.prompt === "string" && body.prompt.trim().length > 0) {
      targetSkill = matchPromptToSkill(body.prompt);
    } else {
      targetSkill = "diagnose_and_troubleshoot";
    }

    const result = await runHuaweiAgentSkill(targetSkill);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Requête agent invalide" }, { status: 400 });
  }
}
