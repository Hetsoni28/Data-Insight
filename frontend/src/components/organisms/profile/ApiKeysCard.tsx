"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { API_BASE_URL } from "@/lib/api";
import { ApiKeysService, type ApiKey, type OrganizationApiKey } from "@/lib/apiKeys.service";

const SELECT_CLASS =
  "w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-card text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500";

const day = (value: string) => new Date(value).toLocaleDateString();

function errorMessage(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { detail?: unknown; message?: string } } })?.response?.data;
  return (typeof data?.detail === "string" ? data.detail : data?.message) || fallback;
}

/** Keys for scripts and other programs. A key can do what its creator can do. */
export function ApiKeysCard() {
  const { data: user } = useAuth();
  const isAdmin = user?.role === "org_admin";
  const queryClient = useQueryClient();
  const { data: keys, isLoading, isError } = useQuery<(ApiKey | OrganizationApiKey)[]>({
    queryKey: ["api-keys", isAdmin],
    queryFn: () => (isAdmin ? ApiKeysService.getOrganizationKeys() : ApiKeysService.getKeys()),
    enabled: !!user,
  });

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [access, setAccess] = useState<"read" | "write">("read");
  const [days, setDays] = useState("90");
  const [saving, setSaving] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);

  const reload = () => queryClient.invalidateQueries({ queryKey: ["api-keys"] });

  const close = () => {
    setOpen(false);
    setName("");
    setAccess("read");
    setDays("90");
    setRawKey(null);
  };

  const create = async () => {
    setSaving(true);
    try {
      const key = await ApiKeysService.createKey({
        name: name.trim(),
        access,
        expires_in_days: days ? Number(days) : null,
      });
      setRawKey(key.raw_key);
      reload();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to create the API key"));
    } finally {
      setSaving(false);
    }
  };

  const revoke = async (key: ApiKey) => {
    if (!confirm(`Revoke "${key.name}"? Programs that use it stop working at once.`)) return;
    try {
      await ApiKeysService.revokeKey(key.id);
      toast.success("API key revoked");
      reload();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to revoke the API key"));
    }
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  };

  return (
    <div className="p-6 rounded-2xl border border-slate-200/60 dark:border-white/10 bg-white dark:bg-white/5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-emerald-600 dark:text-emerald-400" /> API keys
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-xl">
            Let your own programs read or change your organization&apos;s data. A key can do what its
            creator can do, but it never opens accounts, the team, settings or billing.
          </p>
        </div>
        <Button onClick={() => setOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0">
          <Plus className="w-4 h-4 mr-2" /> Create key
        </Button>
      </div>

      <div className="mt-5">
        {isLoading ? (
          <Loader2 className="w-5 h-5 animate-spin text-slate-400 mx-auto my-4" />
        ) : isError ? (
          <p className="text-sm text-rose-600 dark:text-rose-400 text-center py-4">The API keys could not be loaded.</p>
        ) : !keys?.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-4">No API keys yet.</p>
        ) : (
          <div className="border border-slate-200 dark:border-white/10 rounded-xl divide-y divide-slate-200 dark:divide-white/10">
            {keys.map((key) => {
              const expired = !!key.expires_at && new Date(key.expires_at) <= new Date();
              return (
                <div key={key.id} className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                      <span className="truncate">{key.name}</span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                        {key.access === "write" ? "Read and write" : "Read only"}
                      </span>
                      {expired && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300">
                          Expired
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span className="font-mono">{key.prefix}…</span>
                      {"owner" in key && ` · ${key.owner}`}
                      {` · created ${day(key.created_at)}`}
                      {key.expires_at ? ` · ${expired ? "expired" : "expires"} ${day(key.expires_at)}` : " · never expires"}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {key.last_used_at
                        ? `${key.usage_count} ${key.usage_count === 1 ? "request" : "requests"}, last on ${day(key.last_used_at)}`
                        : "Not used yet"}
                    </p>
                  </div>
                  <Button
                    variant="ghost" size="sm" aria-label={`Revoke ${key.name}`} onClick={() => revoke(key)}
                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-500/10 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{rawKey ? "Copy your API key" : "Create an API key"}</DialogTitle>
            <DialogDescription>
              {rawKey
                ? "This is the only time the key is shown. Keep it secret, like a password."
                : "Programs send the key with every request."}
            </DialogDescription>
          </DialogHeader>

          {rawKey ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 break-all text-xs p-3 rounded-lg bg-slate-100 dark:bg-white/10">{rawKey}</code>
                <Button variant="outline" size="sm" aria-label="Copy API key" onClick={() => copy(rawKey)}>
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-300 mb-1">Example:</p>
                <code className="block break-all text-xs p-3 rounded-lg bg-slate-100 dark:bg-white/10">
                  {`curl -H "Authorization: Bearer YOUR_KEY" ${API_BASE_URL}/tenant-datasets/`}
                </code>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="api-key-name">Name</Label>
                <Input
                  id="api-key-name" value={name} maxLength={100} autoFocus placeholder="e.g. Nightly import"
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="api-key-access">Access</Label>
                <select
                  id="api-key-access" value={access} className={SELECT_CLASS}
                  onChange={(event) => setAccess(event.target.value as "read" | "write")}
                >
                  <option value="read">Read only</option>
                  <option value="write">Read and write (upload, create, delete, AI)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="api-key-days">Expires</Label>
                <select id="api-key-days" value={days} className={SELECT_CLASS} onChange={(event) => setDays(event.target.value)}>
                  <option value="30">In 30 days</option>
                  <option value="90">In 90 days</option>
                  <option value="365">In 1 year</option>
                  <option value="">Never</option>
                </select>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={close}>{rawKey ? "Done" : "Cancel"}</Button>
            {!rawKey && (
              <Button onClick={create} disabled={saving || !name.trim()} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Create key
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
