"use client";

import { AiCopilotPage } from "@/components/templates/AiCopilotPage";

export default function OrganizationAdminAICopilotPage() {
  return (
    <AiCopilotPage
      role="Organization Admin"
      description="Query your datasets in natural language, analyze instant charts, and generate executive KPI cards."
      uploadHref="/organization-admin/dashboard/upload-dataset"
    />
  );
}
