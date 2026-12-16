import api from "@/lib/api";

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  is_active: boolean;
  access: "read" | "write";
  expires_at: string | null;
  last_used_at: string | null;
  usage_count: number;
  created_at: string;
}

/** Only an organization admin sees the keys of other members. */
export interface OrganizationApiKey extends ApiKey {
  owner: string;
}

export interface NewApiKey {
  name: string;
  access: "read" | "write";
  expires_in_days: number | null;
}

export const ApiKeysService = {
  async getKeys(): Promise<ApiKey[]> {
    const { data } = await api.get("/users/me/api-keys");
    return data;
  },

  async getOrganizationKeys(): Promise<OrganizationApiKey[]> {
    const { data } = await api.get("/users/me/api-keys/organization");
    return data;
  },

  /** The returned raw_key is shown once and can never be read again. */
  async createKey(key: NewApiKey): Promise<ApiKey & { raw_key: string }> {
    const { data } = await api.post("/users/me/api-keys", key);
    return data;
  },

  async revokeKey(id: string): Promise<void> {
    await api.delete(`/users/me/api-keys/${id}`);
  }
};
