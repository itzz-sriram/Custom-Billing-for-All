import { Chip } from "@/components/ui";
import { formatDateTime } from "@/lib/dates";

export type AuditRow = {
  id: string;
  actor_name: string;
  actor_type: string;
  action: string;
  entity_type: string;
  summary: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

export default function TenantSettingsAudit({ events }: { events: AuditRow[] }) {
  if (events.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-6 text-center text-sm text-ink-faint">
        No configuration changes recorded for this business yet.
      </div>
    );
  }

  return (
    <div className="table-wrap rounded-xl border border-[var(--border)] overflow-hidden">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Summary</th>
          </tr>
        </thead>
        <tbody>
          {events.map((ev) => (
            <tr key={ev.id}>
              <td className="whitespace-nowrap text-xs text-ink-soft">{formatDateTime(ev.created_at)}</td>
              <td>
                <span className="text-xs font-semibold text-ink">{ev.actor_name}</span>
                <span className="mt-0.5 block">
                  <Chip tone={ev.actor_type === "platform" ? "amber" : "grey"}>
                    {ev.actor_type === "platform" ? "Super Admin" : "Tenant"}
                  </Chip>
                </span>
              </td>
              <td className="mono text-[0.7rem] text-ink-faint">{ev.action}</td>
              <td className="text-xs text-ink-soft">{ev.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
