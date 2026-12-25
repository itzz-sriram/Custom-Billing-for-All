"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { ALL_PERMISSIONS, PERMISSION_LABELS, ROLE_TEMPLATES, type RoleCode } from "@/lib/features";
import type { SettingsContext } from "@/lib/settings/schemas";
import { roleEndpoint, staffEndpoint, staffMemberEndpoint } from "@/lib/settings/settings-client";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import { Chip, Notice } from "@/components/ui";

export default function StaffAccessSettings({
  context,
  snapshot,
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
}) {
  const router = useRouter();
  const canManage = snapshot.capabilities.canManageStaff && context.mode === "platform";

  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState(snapshot.roles.find((r) => r.code === "cashier")?.id ?? snapshot.roles[0]?.id ?? "");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleId, setInviteRoleId] = useState(snapshot.roles.find((r) => r.code === "cashier")?.id ?? snapshot.roles[0]?.id ?? "");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [rolePerms, setRolePerms] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function createInvitation(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    setInviteLink(null);
    try {
      const res = await apiRequest<{ invitePath: string; email: string }>(
        `${staffEndpoint(context)}/invitations`,
        {
          method: "POST",
          body: { email: inviteEmail.trim(), roleId: inviteRoleId, expiresInDays: 7 },
        },
      );
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setInviteLink(`${origin}${res.invitePath}`);
      setInviteEmail("");
      setDone(`Single-use invitation link created for ${res.email}. Share it securely — email delivery is not configured.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(staffEndpoint(context), {
        method: "POST",
        body: { email: email.trim(), roleId },
      });
      setEmail("");
      setDone("Staff member added to this business.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function updateMember(membershipId: string, body: { roleId?: string; status?: "active" | "disabled" }) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(staffMemberEndpoint(context, membershipId), {
        method: "PATCH",
        body,
      });
      setDone("Staff membership updated.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveRolePermissions(targetRoleId: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(roleEndpoint(context, targetRoleId), {
        method: "PATCH",
        body: { permissions: rolePerms },
      });
      setEditingRoleId(null);
      setDone("Role permissions updated.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Staff &amp; access</h2>
        <p className="mt-1 text-xs text-ink-faint">
          {snapshot.planUsage.staff} of {snapshot.plan.limits.staff} active staff members on {snapshot.plan.name}.
          The last active owner cannot be demoted or disabled.
        </p>
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}

      <div className="table-wrap rounded-xl border border-[var(--border)] overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>Status</th>
              {canManage ? <th className="text-right">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {snapshot.staff.map((m) => (
              <tr key={m.membershipId}>
                <td>
                  <span className="font-medium text-ink">{m.name}</span>
                  <span className="block text-[0.7rem] text-ink-faint">{m.email}</span>
                </td>
                <td>
                  {canManage ? (
                    <select
                      className="field field-sm w-auto min-w-[140px]"
                      value={m.roleId}
                      disabled={busy}
                      onChange={(e) => updateMember(m.membershipId, { roleId: e.target.value })}
                      aria-label={`Role for ${m.name}`}
                    >
                      {snapshot.roles.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs text-ink-soft">{m.roleName}</span>
                  )}
                </td>
                <td>
                  <Chip tone={m.status === "active" ? "green" : "grey"}>
                    {m.status === "active" ? "Active" : "Disabled"}
                  </Chip>
                </td>
                {canManage ? (
                  <td className="text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateMember(m.membershipId, { status: m.status === "active" ? "disabled" : "active" })}
                      className="btn btn-outline btn-sm"
                    >
                      {m.status === "active" ? "Deactivate" : "Reactivate"}
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canManage ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={addStaff} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
            <p className="label">Add existing user</p>
            <div className="mt-2 space-y-2.5">
              <input
                type="email"
                required
                className="field field-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="existing-user@example.com"
              />
              <select className="field field-sm" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                {snapshot.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <button type="submit" disabled={busy} className="btn btn-primary btn-sm">Add member</button>
            </div>
            <p className="hint mt-2">Adds an already registered account without granting platform admin access.</p>
          </form>

          <form onSubmit={createInvitation} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
            <p className="label">Create single-use invite link</p>
            <div className="mt-2 space-y-2.5">
              <input
                type="email"
                required
                className="field field-sm"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="new-staff@example.com"
              />
              <select className="field field-sm" value={inviteRoleId} onChange={(e) => setInviteRoleId(e.target.value)}>
                {snapshot.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <button type="submit" disabled={busy} className="btn btn-outline btn-sm">Generate invite link</button>
            </div>
            {inviteLink ? (
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
                <p className="text-[0.68rem] font-semibold text-ink-faint">Copy &amp; share securely (expires in 7 days):</p>
                <input
                  readOnly
                  className="field field-sm mono mt-1 text-[0.7rem]"
                  value={inviteLink}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            ) : (
              <p className="hint mt-2">Email delivery is not configured. Token is hashed in DB and never logged in audit history.</p>
            )}
          </form>
        </div>
      ) : (
        <Notice tone="info">Email staff invitations are not enabled in this release. Contact your Super Admin to add or invite staff.</Notice>
      )}

      {/* Role permissions overview / editor */}
      <div className="space-y-3 border-t border-[var(--border)] pt-5">
        <h3 className="font-display text-lg text-ink">Role permissions</h3>
        {snapshot.roles.map((r) => {
          const tpl = ROLE_TEMPLATES[r.code as RoleCode];
          const isEditing = editingRoleId === r.id;
          return (
            <div key={r.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {r.name} <span className="font-normal text-xs text-ink-faint">— {tpl?.blurb ?? `${r.permissions.length} permissions`}</span>
                  </p>
                  <p className="mt-0.5 text-[0.7rem] text-ink-faint">{r.permissions.length} permissions enabled</p>
                </div>
                {canManage && r.code !== "owner" ? (
                  isEditing ? (
                    <div className="flex gap-1.5">
                      <button type="button" disabled={busy} onClick={() => saveRolePermissions(r.id)} className="btn btn-primary btn-sm">Save</button>
                      <button type="button" onClick={() => setEditingRoleId(null)} className="btn btn-ghost btn-sm">Cancel</button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRoleId(r.id);
                        setRolePerms([...r.permissions]);
                      }}
                      className="btn btn-outline btn-sm"
                    >
                      Edit permissions
                    </button>
                  )
                ) : r.code === "owner" ? (
                  <Chip tone="grey">Locked</Chip>
                ) : null}
              </div>

              {isEditing ? (
                <div className="mt-3 grid gap-2 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-2 lg:grid-cols-3">
                  {ALL_PERMISSIONS.map((perm) => {
                    const checked = rolePerms.includes(perm);
                    return (
                      <label key={perm} className="flex items-start gap-2 text-xs text-ink-soft cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
                          checked={checked}
                          onChange={() =>
                            setRolePerms((prev) =>
                              checked ? prev.filter((p) => p !== perm) : [...prev, perm],
                            )
                          }
                        />
                        <span>{PERMISSION_LABELS[perm]}</span>
                      </label>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
