"use client";

import { AiCopilotPage } from "@/components/templates/AiCopilotPage";

export default function ManagerAICopilotPage() {
  return (
    <AiCopilotPage
      role="Manager"
      description="Explore workspace datasets, generate custom visual reports, and summarize business KPIs."
      uploadHref="/manager/dashboard/upload-dataset"
    />
  );
}
