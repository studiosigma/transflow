"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, Eye, Search, ShieldCheck, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AuditLogEntry } from "@/types/domain";

interface AuditLogsViewerProps {
  entries: AuditLogEntry[];
}

function actionBadgeVariant(action: string) {
  const lower = action.toLowerCase();
  if (lower.includes("cancel") || lower.includes("delete") || lower.includes("void")) {
    return "destructive" as const;
  }
  if (lower.includes("create") || lower.includes("issue") || lower.includes("confirm")) {
    return "success" as const;
  }
  return "info" as const;
}

function resolveEntityHref(entry: AuditLogEntry): string | null {
  switch (entry.entityType) {
    case "quotation":
      return `/quotations/${entry.entityId}`;
    case "purchase_order":
    case "customer_po":
      return `/transactions/${entry.entityId}`;
    case "sales_order":
      return `/sales-orders/${entry.entityId}`;
    case "purchase_request":
      return `/purchase-requests/${entry.entityId}`;
    case "delivery_order":
    case "surat_jalan":
      return `/deliveries/${entry.entityId}`;
    case "bast":
      return `/bast/${entry.entityId}`;
    case "proforma_invoice":
      return `/proforma-invoices/${entry.entityId}`;
    case "invoice":
      return `/invoices/${entry.entityId}`;
    case "receipt":
    case "kwitansi":
      return `/receipts/${entry.entityId}/print`;
    default:
      return entry.purchaseOrderId
        ? `/transactions/${entry.purchaseOrderId}`
        : null;
  }
}

export function AuditLogsViewer({ entries }: AuditLogsViewerProps) {
  const [search, setSearch] = useState("");
  const [entityTypeFilter, setEntityTypeFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);

  const entityTypes = useMemo(
    () => Array.from(new Set(entries.map((e) => e.entityType))).sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (entityTypeFilter !== "all" && e.entityType !== entityTypeFilter) {
        return false;
      }
      if (roleFilter !== "all" && e.actorRoleSnapshot !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.actorNameSnapshot.toLowerCase().includes(q) ||
        e.entityType.toLowerCase().includes(q) ||
        (e.entityNumber?.toLowerCase().includes(q) ?? false) ||
        e.action.toLowerCase().includes(q) ||
        (e.reason?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [entries, search, entityTypeFilter, roleFilter]);

  function exportCsv() {
    const header = [
      "Timestamp",
      "Actor",
      "Role",
      "Action",
      "Entity Type",
      "Entity Number",
      "Entity ID",
      "Reason",
    ];
    const rows = filtered.map((e) => [
      e.createdAt,
      `"${e.actorNameSnapshot.replace(/"/g, '""')}"`,
      e.actorRoleSnapshot,
      e.action,
      e.entityType,
      e.entityNumber ?? "",
      e.entityId,
      `"${(e.reason ?? "").replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">
              Audit Logs &amp; Compliance
            </h1>
            <Badge variant="success">
              <ShieldCheck className="mr-1 h-3 w-3" />
              Immutable Trail
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            Append-only log of document state transitions, pricing changes,
            uploads, cancellations, and administrative actions.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportCsv}
          disabled={filtered.length === 0}
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </Button>
      </div>

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, doc number, action, or reason..."
              className="pl-9"
            />
          </div>

          <select
            value={entityTypeFilter}
            onChange={(e) => setEntityTypeFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700"
          >
            <option value="all">All Entity Types</option>
            {entityTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admin</option>
            <option value="sales">Sales</option>
            <option value="finance">Finance</option>
            <option value="warehouse">Warehouse</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No audit log entries match the current filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="pb-2 pr-3">Timestamp</th>
                  <th className="pb-2 pr-3">Actor</th>
                  <th className="pb-2 pr-3">Action</th>
                  <th className="pb-2 pr-3">Entity</th>
                  <th className="pb-2 pr-3">Reason</th>
                  <th className="pb-2 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((entry) => {
                  const href = resolveEntityHref(entry);
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">
                        {entry.createdAt.replace("T", " ").slice(0, 19)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-slate-900">
                          {entry.actorNameSnapshot}
                        </p>
                        <p className="text-[10px] uppercase text-slate-500">
                          {entry.actorRoleSnapshot}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={actionBadgeVariant(entry.action)}>
                          {entry.action}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="text-[11px] font-semibold uppercase text-slate-500">
                          {entry.entityType}
                        </p>
                        {href ? (
                          <Link
                            href={href as "/dashboard"}
                            className="font-medium text-blue-700 hover:underline"
                          >
                            {entry.entityNumber ?? entry.entityId}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-800">
                            {entry.entityNumber ?? entry.entityId}
                          </span>
                        )}
                      </td>
                      <td className="max-w-xs truncate py-2.5 pr-3 text-slate-600">
                        {entry.reason ?? "-"}
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedEntry(entry)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selectedEntry ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setSelectedEntry(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {selectedEntry.entityType} •{" "}
                  {selectedEntry.entityNumber ?? selectedEntry.entityId}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedEntry.action} by {selectedEntry.actorNameSnapshot} (
                  {selectedEntry.actorRoleSnapshot}) at{" "}
                  {selectedEntry.createdAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close audit detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedEntry.reason ? (
              <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <span className="font-semibold">Reason:</span>{" "}
                {selectedEntry.reason}
              </div>
            ) : null}

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
                  Old Values
                </p>
                <pre className="max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] text-slate-100">
                  {JSON.stringify(selectedEntry.oldValues ?? {}, null, 2)}
                </pre>
              </div>
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
                  New Values
                </p>
                <pre className="max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] text-emerald-300">
                  {JSON.stringify(selectedEntry.newValues ?? {}, null, 2)}
                </pre>
              </div>
            </div>

            {Object.keys(selectedEntry.metadata).length > 0 ? (
              <div className="mt-3">
                <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
                  Metadata
                </p>
                <pre className="max-h-40 overflow-auto rounded-lg bg-slate-100 p-3 text-[11px] text-slate-800">
                  {JSON.stringify(selectedEntry.metadata, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
