/** Types that several parts of the website share. */

// ─── User & Auth ───────────────────────────────────────────────────────────────
export type UserRole = "owner" | "org_admin" | "organization-admin" | "manager" | "analyst" | "viewer";

export type AccountType = "individual" | "organization";

/** Lightweight tenant shape attached to a User object in auth responses. */
export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  plan?: string;
  is_active?: boolean;
  white_label_config?: {
    primaryColor?: string;
    primary_color?: string;
    accentColor?: string;
    accent_color?: string;
    customLogoUrl?: string;
    custom_logo_url?: string;
  };
}

export interface User {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  /** Set when `role` is restricted by a custom role of the organization */
  custom_role_name?: string | null;
  permissions?: string[];
  account_type: AccountType;
  tenant_id: string | null;
  is_active: boolean;
  is_superuser: boolean;
  is_owner: boolean;
  is_email_verified: boolean;
  tenant?: TenantSummary;
  created_at: string;
  updated_at: string;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

// ─── Workspace ─────────────────────────────────────────────────────────────────
export interface Workspace {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}
