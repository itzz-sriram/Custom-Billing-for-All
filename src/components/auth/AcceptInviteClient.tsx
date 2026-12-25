"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { Notice } from "@/components/ui";

export default function AcceptInviteClient({
  token,
  email,
  tenantName,
  roleName,
  signedInEmail,
}: {
  token: string;
  email: string;
  tenantName: string;
  roleName: string;
  signedInEmail: string | null;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matchingSession = Boolean(signedInEmail && signedInEmail.toLowerCase() === email.toLowerCase());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ next: string }>("/api/v1/invitations/accept", {
        method: "POST",
        body: matchingSession ? { token } : { token, name: name.trim(), password },
      });
      router.push(res.next);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-ink-soft">
        You have been invited to join <strong>{tenantName}</strong> as <strong>{roleName}</strong> ({email}).
      </p>

      {signedInEmail && !matchingSession ? (
        <Notice tone="warn">
          You are currently signed in as <strong>{signedInEmail}</strong>. Sign out and open this link again (or sign in as {email}) to accept.
        </Notice>
      ) : matchingSession ? (
        <Notice tone="ok">Signed in as {signedInEmail}. Click below to join {tenantName}.</Notice>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="inv-name">Full name</label>
            <input id="inv-name" className="field" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          </div>
          <div>
            <label className="label" htmlFor="inv-pw">Choose a password</label>
            <input id="inv-pw" type="password" className="field" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
          </div>
        </div>
      )}

      {error ? <Notice tone="error">{error}</Notice> : null}

      <button type="submit" disabled={busy || Boolean(signedInEmail && !matchingSession)} className="btn btn-primary w-full">
        {busy ? "Joining…" : `Accept invitation & join ${tenantName}`}
      </button>
    </form>
  );
}
