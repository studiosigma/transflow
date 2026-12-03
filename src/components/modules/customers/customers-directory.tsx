"use client";

import { Archive, Building2, Plus, Search, UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { createCustomerAction } from "@/actions/customer.actions";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type { CustomerListItem, CustomerTaxStatus } from "@/types/domain";

function taxBadgeVariant(status: CustomerTaxStatus) {
  switch (status) {
    case "pkp":
      return "info" as const;
    case "non_pkp":
      return "secondary" as const;
    case "exempt":
      return "warning" as const;
    case "export":
      return "success" as const;
  }
}

export function CustomersDirectory({
  customers,
  canManage,
  defaultPaymentTermsDays,
  currency,
}: {
  customers: CustomerListItem[];
  canManage: boolean;
  defaultPaymentTermsDays: number;
  currency: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [taxFilter, setTaxFilter] = useState<string>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [feedback, setFeedback] = useState<ActionResult<{ id: string }> | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();

  const [form, setForm] = useState({
    customerCode: "",
    companyType: "PT",
    companyName: "",
    taxStatus: "pkp" as CustomerTaxStatus,
    npwp: "",
    nib: "",
    address: "",
    billingAddress: "",
    shippingAddress: "",
    email: "",
    phone: "",
    website: "",
    defaultPaymentTermsDays,
    paymentTermsLabel: `NET ${defaultPaymentTermsDays}`,
    notes: "",
    picName: "",
    picPosition: "",
    picEmail: "",
    picPhone: "",
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (!showArchived && c.archivedAt) return false;
      if (taxFilter !== "all" && c.taxStatus !== taxFilter) return false;
      if (!q) return true;
      return (
        c.companyName.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        (c.npwp ?? "").toLowerCase().includes(q) ||
        (c.primaryContact?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [customers, search, taxFilter, showArchived]);

  function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const payload = {
        customerCode: form.customerCode,
        companyType: form.companyType,
        companyName: form.companyName,
        taxStatus: form.taxStatus,
        npwp: form.npwp,
        nib: form.nib,
        address: form.address,
        billingAddress: form.billingAddress,
        shippingAddress: form.shippingAddress,
        email: form.email,
        phone: form.phone,
        website: form.website,
        defaultPaymentTermsDays: form.defaultPaymentTermsDays,
        paymentTermsLabel: form.paymentTermsLabel,
        notes: form.notes,
        primaryPic: form.picName.trim()
          ? {
              name: form.picName,
              position: form.picPosition,
              email: form.picEmail,
              phone: form.picPhone,
              isPrimary: true,
            }
          : undefined,
      };

      const res = await createCustomerAction(payload);
      setFeedback(res);
      if (res.ok && res.data?.id) {
        setShowCreateForm(false);
        router.push(`/customers/${res.data.id}` as "/customers");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Customers
            </h1>
            <Badge variant="secondary">{filtered.length} visible</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Corporate customer master data, tax registration (NPWP/NIB), PIC
            contacts, and transaction exposure.
          </p>
        </div>

        {canManage ? (
          <Button
            type="button"
            onClick={() => {
              setFeedback(null);
              setShowCreateForm((v) => !v);
            }}
          >
            <Plus className="h-4 w-4" />
            {showCreateForm ? "Close Form" : "New Customer"}
          </Button>
        ) : null}
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {showCreateForm && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Register Corporate Customer</CardTitle>
            <CardDescription>
              Customer Code auto-generates if left empty. PKP customers require
              a valid 15 or 16-digit NPWP.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateSubmit} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Company Type</Label>
                  <Select
                    value={form.companyType}
                    onChange={(e) =>
                      setForm({ ...form, companyType: e.target.value })
                    }
                  >
                    <option value="PT">PT</option>
                    <option value="CV">CV</option>
                    <option value="BUMN">BUMN</option>
                    <option value="Yayasan">Yayasan</option>
                    <option value="Koperasi">Koperasi</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Company Name *</Label>
                  <Input
                    required
                    placeholder="PT ABC Indonesia"
                    value={form.companyName}
                    onChange={(e) =>
                      setForm({ ...form, companyName: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Customer Code (Optional)</Label>
                  <Input
                    placeholder="Auto (e.g. CUST-0001)"
                    value={form.customerCode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        customerCode: e.target.value.toUpperCase(),
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Tax Status</Label>
                  <Select
                    value={form.taxStatus}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        taxStatus: e.target.value as CustomerTaxStatus,
                      })
                    }
                  >
                    <option value="pkp">PKP</option>
                    <option value="non_pkp">Non-PKP</option>
                    <option value="exempt">Tax Exempt</option>
                    <option value="export">Export</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>NPWP {form.taxStatus === "pkp" ? "*" : ""}</Label>
                  <Input
                    placeholder="01.234.567.8-901.000"
                    value={form.npwp}
                    onChange={(e) => setForm({ ...form, npwp: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>NIB</Label>
                  <Input
                    placeholder="1234567890123"
                    value={form.nib}
                    onChange={(e) => setForm({ ...form, nib: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label>Terms (Days)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={365}
                      value={form.defaultPaymentTermsDays}
                      onChange={(e) => {
                        const days = Number(e.target.value) || 0;
                        setForm({
                          ...form,
                          defaultPaymentTermsDays: days,
                          paymentTermsLabel:
                            days === 0 ? "COD" : `NET ${days}`,
                        });
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Terms Label</Label>
                    <Input
                      value={form.paymentTermsLabel}
                      onChange={(e) =>
                        setForm({ ...form, paymentTermsLabel: e.target.value })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-3">
                  <Label>Primary Address *</Label>
                  <Input
                    required
                    placeholder="Jl. Jend. Sudirman Kav. 10, Jakarta"
                    value={form.address}
                    onChange={(e) =>
                      setForm({ ...form, address: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Corporate Email</Label>
                  <Input
                    type="email"
                    placeholder="procurement@abc.co.id"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone</Label>
                  <Input
                    placeholder="021-555-0199"
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Website</Label>
                  <Input
                    placeholder="https://abc.co.id"
                    value={form.website}
                    onChange={(e) =>
                      setForm({ ...form, website: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Primary PIC Contact (Optional)
                </h4>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Input
                    placeholder="PIC Full Name"
                    value={form.picName}
                    onChange={(e) =>
                      setForm({ ...form, picName: e.target.value })
                    }
                  />
                  <Input
                    placeholder="Position (e.g. Purchasing Mgr)"
                    value={form.picPosition}
                    onChange={(e) =>
                      setForm({ ...form, picPosition: e.target.value })
                    }
                  />
                  <Input
                    type="email"
                    placeholder="PIC Email"
                    value={form.picEmail}
                    onChange={(e) =>
                      setForm({ ...form, picEmail: e.target.value })
                    }
                  />
                  <Input
                    placeholder="PIC Phone / WhatsApp"
                    value={form.picPhone}
                    onChange={(e) =>
                      setForm({ ...form, picPhone: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending ? "Saving..." : "Save Customer"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search customer, code, NPWP, or PIC..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Select
                className="w-40"
                value={taxFilter}
                onChange={(e) => setTaxFilter(e.target.value)}
              >
                <option value="all">All Tax Status</option>
                <option value="pkp">PKP</option>
                <option value="non_pkp">Non-PKP</option>
                <option value="exempt">Exempt</option>
                <option value="export">Export</option>
              </Select>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                />
                Show Archived
              </label>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center">
              <Building2 className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No customers match the current filter
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Register your first corporate customer to anchor Quotations and
                Customer POs.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Customer</th>
                    <th className="py-2.5 pr-4">Tax &amp; NPWP</th>
                    <th className="py-2.5 pr-4">Primary PIC</th>
                    <th className="py-2.5 pr-4">Terms</th>
                    <th className="py-2.5 pr-4 text-right">Total Sales</th>
                    <th className="py-2.5 pr-4 text-right">POs</th>
                    <th className="py-2.5 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((customer) => (
                    <tr key={customer.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/customers/${customer.id}`}
                          className="font-medium text-slate-900 hover:text-blue-600 hover:underline"
                        >
                          {customer.companyName}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono">
                            {customer.customerCode}
                          </span>
                          <span>&middot;</span>
                          <span>{customer.companyType}</span>
                          {customer.archivedAt ? (
                            <Badge variant="secondary" className="ml-1">
                              <Archive className="mr-1 h-3 w-3" />
                              Archived
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={taxBadgeVariant(customer.taxStatus)}>
                          {customer.taxStatus.toUpperCase()}
                        </Badge>
                        <p className="mt-1 font-mono text-xs text-slate-500">
                          {customer.npwp ?? "—"}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {customer.primaryContact ? (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-slate-800">
                              <UserCheck className="h-3 w-3 text-emerald-600" />
                              {customer.primaryContact.name}
                            </p>
                            <p className="text-slate-500">
                              {customer.primaryContact.position ??
                                customer.primaryContact.phone ??
                                customer.primaryContact.email ??
                                "—"}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No PIC</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-700">
                        {customer.paymentTermsLabel}
                      </td>
                      <td className="py-3 pr-4 text-right text-xs font-medium text-slate-900">
                        <MoneyDisplay
                          amount={customer.summary.totalSales}
                          currency={currency}
                        />
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-xs text-slate-600">
                        {customer.summary.totalPoCount}
                      </td>
                      <td className="py-3 text-right text-xs font-medium text-slate-900">
                        <MoneyDisplay
                          amount={customer.summary.outstanding}
                          currency={currency}
                          className={
                            Number(customer.summary.outstanding) > 0
                              ? "font-mono tabular-nums text-amber-700"
                              : "font-mono tabular-nums text-slate-600"
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
