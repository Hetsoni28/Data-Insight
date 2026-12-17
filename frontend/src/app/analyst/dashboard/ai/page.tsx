"use client";

import { AiCopilotPage } from "@/components/templates/AiCopilotPage";

export default function AnalystAICopilotPage() {
  return (
    <AiCopilotPage
      role="Analyst"
      description="Query datasets in natural language, generate visual metrics, and synthesize automated SQL queries."
      uploadHref="/analyst/dashboard/upload-dataset"
    />
  );
}
