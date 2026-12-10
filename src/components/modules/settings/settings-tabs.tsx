"use client";

import { Check, ImageIcon, Pencil, PenLine, Plus, Trash2, Upload, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import {
  type ActionResult,
  createCompanyUserAction,
  createTaxRateAction,
  deleteCompanyUserAction,
  removeCompanyLogoAction,
  removeCompanySignatureAction,
  removeCompanyUserSignatureAction,
  toggleCompanyUserActiveAction,
  updateCompanyProfileAction,
  updateCompanySettingsAction,
  updateCompanyUserNameAction,
  updateCompanyUserRoleAction,
  updateRolePermissionAction,
  upsertDocumentSequenceAction,
  updateTaxRateAction,
  uploadCompanyLogoAction,
  uploadCompanySignatureAction,
  uploadCompanyUserSignatureAction,
} from "@/actions/settings.actions";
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
import {
  ALL_PERMISSION_KEYS,
  ALL_USER_ROLES,
  PERMISSION_DESCRIPTIONS,
} from "@/lib/auth/permissions";
import {
  formatDocumentNumber,
  SEQUENCE_TYPE_CATALOG,
} from "@/services/numbering.service";
import type { RolePermissionMatrixRow } from "@/services/settings.service";
import type {
  AuthenticatedUserProfile,
  BankAccountInfo,
  CompanyProfile,
  CompanySettings,
  DocumentSequenceConfig,
  NumberSequenceType,
  PermissionKey,
  TaxCalculationMode,
  TaxRate,
  UserRole,
} from "@/types/domain";

type TabId = "company" | "users" | "numbering" | "tax";

interface SettingsTabsProps {
  currentUserId: string;
  company: CompanyProfile;
  settings: CompanySettings;
  taxRates: TaxRate[];
  sequences: DocumentSequenceConfig[];
  users: AuthenticatedUserProfile[];
  roleMatrix: RolePermissionMatrixRow[];
}

export function SettingsTabs({
  currentUserId,
  company,
  settings,
  taxRates,
  sequences,
  users,
  roleMatrix,
}: SettingsTabsProps) {
  const [activeTab, setActiveTab] = useState<TabId>("company");
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  // Company Profile state
  const [profile, setProfile] = useState({
    name: company.name,
    legalName: company.legalName ?? "",
    npwp: company.npwp ?? "",
    nib: company.nib ?? "",
    address: company.address ?? "",
    city: company.city ?? "",
    province: company.province ?? "",
    postalCode: company.postalCode ?? "",
    phone: company.phone ?? "",
    email: company.email ?? "",
    website: company.website ?? "",
    defaultCurrency: company.defaultCurrency,
    signatoryName: company.signatoryName ?? "",
    signatoryTitle: company.signatoryTitle ?? "",
  });
  const [bankAccounts, setBankAccounts] = useState<BankAccountInfo[]>(
    company.bankAccounts,
  );
  const [logoDocumentId, setLogoDocumentId] = useState<string | null>(
    company.logoDocumentId ?? null,
  );
  const [signatureDocumentId, setSignatureDocumentId] = useState<string | null>(
    company.signatureDocumentId ?? null,
  );
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const sigInputRef = useRef<HTMLInputElement | null>(null);
  const userSigInputRef = useRef<HTMLInputElement | null>(null);
  const userSigTargetRef = useRef<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingUserName, setEditingUserName] = useState("");
  const [editingUserJobTitle, setEditingUserJobTitle] = useState("");
  const [userSigOverrides, setUserSigOverrides] = useState<
    Record<string, string | null>
  >({});

  // Settings & Policy state
  const [policy, setPolicy] = useState({
    defaultTaxRateId: settings.defaultTaxRateId ?? "",
    defaultPaymentTermsDays: settings.defaultPaymentTermsDays,
    requireDeliveryBeforeInvoice: settings.requireDeliveryBeforeInvoice,
    allowOverDeliveryWithOverride: settings.allowOverDeliveryWithOverride,
    allowOverInvoiceWithOverride: settings.allowOverInvoiceWithOverride,
    taxCalculationMode: settings.taxCalculationMode as TaxCalculationMode,
    invoiceDueReminderDaysText: settings.invoiceDueReminderDays.join(", "),
    poUnprocessedReminderDays: settings.poUnprocessedReminderDays,
    bastMissingReminderDays: settings.bastMissingReminderDays,
    fakturPajakMissingReminderDays: settings.fakturPajakMissingReminderDays,
  });

  // New Tax Rate state
  const [newTax, setNewTax] = useState({
    code: "",
    name: "",
    ratePercent: "11",
    isDefault: false,
  });

  // New User state
  const [newUser, setNewUser] = useState({
    fullName: "",
    email: "",
    phone: "",
    role: "sales" as UserRole,
    temporaryPassword: "",
  });

  // Numbering local drafts keyed by sequenceType
  const currentYear = new Date().getUTCFullYear();
  const [seqDrafts, setSeqDrafts] = useState<
    Record<
      NumberSequenceType,
      {
        fiscalYear: number;
        prefix: string;
        formatTemplate: string;
        paddingLength: number;
        resetYearly: boolean;
        lastValue: number;
      }
    >
  >(() => {
    const map = {} as Record<
      NumberSequenceType,
      {
        fiscalYear: number;
        prefix: string;
        formatTemplate: string;
        paddingLength: number;
        resetYearly: boolean;
        lastValue: number;
      }
    >;
    for (const meta of SEQUENCE_TYPE_CATALOG) {
      const found =
        sequences.find(
          (s) => s.sequenceType === meta.type && s.fiscalYear === currentYear,
        ) ?? sequences.find((s) => s.sequenceType === meta.type);
      map[meta.type] = {
        fiscalYear: found?.fiscalYear ?? currentYear,
        prefix: found?.prefix ?? meta.defaultPrefix,
        formatTemplate: found?.formatTemplate ?? "{PREFIX}-{YYYY}-{SEQ:5}",
        paddingLength: found?.paddingLength ?? 5,
        resetYearly: found?.resetYearly ?? true,
        lastValue: found?.lastValue ?? 0,
      };
    }
    return map;
  });

  function runAction(fn: () => Promise<ActionResult>) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
    });
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "company", label: "Company Profile" },
    { id: "users", label: "Users & RBAC" },
    { id: "numbering", label: "Document Numbering" },
    { id: "tax", label: "Tax Rates & Policies" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((tab) => (
          <Button
            key={tab.id}
            type="button"
            variant={activeTab === tab.id ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setFeedback(null);
              setActiveTab(tab.id);
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {activeTab === "company" ? (
        <Card>
          <CardHeader>
            <CardTitle>Company Identity &amp; Bank Accounts</CardTitle>
            <CardDescription>
              Used as letterhead metadata on Quotations, Sales Orders, Surat
              Jalan, Invoices, and Kwitansi.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white">
                  {logoDocumentId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/documents/${logoDocumentId}/download?mode=preview`}
                      alt="Company logo"
                      className="max-h-14 max-w-24 object-contain"
                    />
                  ) : (
                    <ImageIcon className="h-6 w-6 text-slate-300" />
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-900">
                    Company Logo (Kop Surat)
                  </p>
                  <p className="text-xs text-slate-500">
                    PNG, JPG, or WEBP up to 5 MiB. Shown on printed Invoices,
                    Surat Jalan, Quotations, Proforma, BAST, and Kwitansi.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const formData = new FormData();
                    formData.append("file", file);
                    setFeedback(null);
                    startTransition(async () => {
                      const res = await uploadCompanyLogoAction(formData);
                      setFeedback(res);
                      if (res.ok && res.logoDocumentId !== undefined) {
                        setLogoDocumentId(res.logoDocumentId);
                      }
                      if (logoInputRef.current) {
                        logoInputRef.current.value = "";
                      }
                    });
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  {logoDocumentId ? "Change Logo" : "Upload Logo"}
                </Button>
                {logoDocumentId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPending}
                    onClick={() => {
                      setFeedback(null);
                      startTransition(async () => {
                        const res = await removeCompanyLogoAction();
                        setFeedback(res);
                        if (res.ok) {
                          setLogoDocumentId(null);
                        }
                      });
                    }}
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5 text-red-500" />
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white">
                  {signatureDocumentId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/documents/${signatureDocumentId}/download?mode=preview`}
                      alt="Company digital signature"
                      className="max-h-14 max-w-24 object-contain"
                    />
                  ) : (
                    <PenLine className="h-6 w-6 text-slate-300" />
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-900">
                    Tanda Tangan Digital (Quotation)
                  </p>
                  <p className="text-xs text-slate-500">
                    PNG transparan, JPG, atau WEBP (maks 5 MiB). Ditampilkan di
                    lembar cetak Quotation.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={sigInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const formData = new FormData();
                    formData.append("file", file);
                    setFeedback(null);
                    startTransition(async () => {
                      const res = await uploadCompanySignatureAction(formData);
                      setFeedback(res);
                      if (res.ok && res.signatureDocumentId !== undefined) {
                        setSignatureDocumentId(res.signatureDocumentId);
                      }
                      if (sigInputRef.current) {
                        sigInputRef.current.value = "";
                      }
                    });
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => sigInputRef.current?.click()}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  {signatureDocumentId ? "Ganti TTD" : "Upload TTD"}
                </Button>
                {signatureDocumentId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPending}
                    onClick={() => {
                      setFeedback(null);
                      startTransition(async () => {
                        const res = await removeCompanySignatureAction();
                        setFeedback(res);
                        if (res.ok) {
                          setSignatureDocumentId(null);
                        }
                      });
                    }}
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5 text-red-500" />
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Company Name</Label>
                <Input
                  value={profile.name}
                  onChange={(e) =>
                    setProfile({ ...profile, name: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Legal Name</Label>
                <Input
                  value={profile.legalName}
                  onChange={(e) =>
                    setProfile({ ...profile, legalName: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>NPWP</Label>
                <Input
                  value={profile.npwp}
                  onChange={(e) =>
                    setProfile({ ...profile, npwp: e.target.value })
                  }
                  placeholder="01.234.567.8-901.000"
                />
              </div>
              <div className="space-y-1.5">
                <Label>NIB</Label>
                <Input
                  value={profile.nib}
                  onChange={(e) =>
                    setProfile({ ...profile, nib: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Address</Label>
                <Input
                  value={profile.address}
                  onChange={(e) =>
                    setProfile({ ...profile, address: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>City</Label>
                <Input
                  value={profile.city}
                  onChange={(e) =>
                    setProfile({ ...profile, city: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Province</Label>
                <Input
                  value={profile.province}
                  onChange={(e) =>
                    setProfile({ ...profile, province: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input
                  value={profile.phone}
                  onChange={(e) =>
                    setProfile({ ...profile, phone: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Corporate Email</Label>
                <Input
                  type="email"
                  value={profile.email}
                  onChange={(e) =>
                    setProfile({ ...profile, email: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Website</Label>
                <Input
                  value={profile.website}
                  onChange={(e) =>
                    setProfile({ ...profile, website: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Nama Penanda Tangan (Default)</Label>
                <Input
                  value={profile.signatoryName}
                  onChange={(e) =>
                    setProfile({ ...profile, signatoryName: e.target.value })
                  }
                  placeholder="mis. Budi Santoso"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Jabatan Penanda Tangan</Label>
                <Input
                  value={profile.signatoryTitle}
                  onChange={(e) =>
                    setProfile({ ...profile, signatoryTitle: e.target.value })
                  }
                  placeholder="mis. Direktur / Sales Manager"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Default Currency</Label>
                <Input
                  maxLength={3}
                  value={profile.defaultCurrency}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      defaultCurrency: e.target.value.toUpperCase(),
                    })
                  }
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-medium text-slate-900">
                    Corporate Bank Accounts
                  </h4>
                  <p className="text-xs text-slate-500">
                    Printed on Invoice payment instructions.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setBankAccounts([
                      ...bankAccounts,
                      {
                        bankName: "",
                        accountNumber: "",
                        accountHolder: profile.name,
                        branch: "",
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Bank
                </Button>
              </div>

              {bankAccounts.map((bank, idx) => (
                <div
                  key={`bank-${idx}`}
                  className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4"
                >
                  <Input
                    placeholder="Bank (e.g. BCA)"
                    value={bank.bankName}
                    onChange={(e) => {
                      const next = [...bankAccounts];
                      next[idx] = { ...bank, bankName: e.target.value };
                      setBankAccounts(next);
                    }}
                  />
                  <Input
                    placeholder="Account Number"
                    value={bank.accountNumber}
                    onChange={(e) => {
                      const next = [...bankAccounts];
                      next[idx] = { ...bank, accountNumber: e.target.value };
                      setBankAccounts(next);
                    }}
                  />
                  <Input
                    placeholder="Account Holder"
                    value={bank.accountHolder}
                    onChange={(e) => {
                      const next = [...bankAccounts];
                      next[idx] = { ...bank, accountHolder: e.target.value };
                      setBankAccounts(next);
                    }}
                  />
                  <div className="flex gap-2">
                    <Input
                      placeholder="Branch"
                      value={bank.branch ?? ""}
                      onChange={(e) => {
                        const next = [...bankAccounts];
                        next[idx] = { ...bank, branch: e.target.value };
                        setBankAccounts(next);
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setBankAccounts(
                          bankAccounts.filter((_, i) => i !== idx),
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4 text-rose-600" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <Button
              type="button"
              disabled={isPending}
              onClick={() =>
                runAction(() =>
                  updateCompanyProfileAction({ ...profile, bankAccounts }),
                )
              }
            >
              {isPending ? "Saving..." : "Save Company Profile"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {activeTab === "users" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Create Team Member</CardTitle>
              <CardDescription>
                Provisions a Supabase Auth user linked to {company.name} with
                an explicit role.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-5">
              <Input
                placeholder="Full Name"
                value={newUser.fullName}
                onChange={(e) =>
                  setNewUser({ ...newUser, fullName: e.target.value })
                }
              />
              <Input
                type="email"
                placeholder="email@company.co.id"
                value={newUser.email}
                onChange={(e) =>
                  setNewUser({ ...newUser, email: e.target.value })
                }
              />
              <Select
                value={newUser.role}
                onChange={(e) =>
                  setNewUser({ ...newUser, role: e.target.value as UserRole })
                }
              >
                {ALL_USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r.toUpperCase()}
                  </option>
                ))}
              </Select>
              <Input
                type="password"
                placeholder="Temp password (8+ chars)"
                value={newUser.temporaryPassword}
                onChange={(e) =>
                  setNewUser({
                    ...newUser,
                    temporaryPassword: e.target.value,
                  })
                }
              />
              <Button
                type="button"
                disabled={isPending}
                onClick={() =>
                  runAction(async () => {
                    const res = await createCompanyUserAction(newUser);
                    if (res.ok) {
                      setNewUser({
                        fullName: "",
                        email: "",
                        phone: "",
                        role: "sales",
                        temporaryPassword: "",
                      });
                    }
                    return res;
                  })
                }
              >
                Add User
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Company Users ({users.length})</CardTitle>
              <CardDescription>
                Role changes and deactivations are recorded in Audit Logs. The
                last active Admin cannot be removed.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <input
                ref={userSigInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  const targetUserId = userSigTargetRef.current;
                  e.currentTarget.value = "";
                  if (!file || !targetUserId) return;
                  const fd = new FormData();
                  fd.append("userId", targetUserId);
                  fd.append("file", file);
                  runAction(async () => {
                    const res = await uploadCompanyUserSignatureAction(fd);
                    if (res.ok) {
                      setUserSigOverrides((prev) => ({
                        ...prev,
                        [targetUserId]: res.signatureDocumentId ?? null,
                      }));
                    }
                    return res;
                  });
                }}
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Name &amp; Jabatan</th>
                      <th className="py-2 pr-4">Email</th>
                      <th className="py-2 pr-4">Role</th>
                      <th className="py-2 pr-4">TTD Digital</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => {
                      const sigDocId =
                        u.id in userSigOverrides
                          ? userSigOverrides[u.id]
                          : (u.signatureDocumentId ?? null);
                      return (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-4 font-medium text-slate-900">
                          {editingUserId === u.id ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Input
                                value={editingUserName}
                                onChange={(e) =>
                                  setEditingUserName(e.target.value)
                                }
                                placeholder="Nama lengkap"
                                className="h-8 w-40 text-xs"
                                disabled={isPending}
                              />
                              <Input
                                value={editingUserJobTitle}
                                onChange={(e) =>
                                  setEditingUserJobTitle(e.target.value)
                                }
                                placeholder="Jabatan (mis. Store Manager)"
                                className="h-8 w-44 text-xs"
                                disabled={isPending}
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={
                                  isPending ||
                                  editingUserName.trim().length < 2
                                }
                                onClick={() => {
                                  runAction(async () => {
                                    const res =
                                      await updateCompanyUserNameAction({
                                        userId: u.id,
                                        fullName: editingUserName.trim(),
                                        jobTitle:
                                          editingUserJobTitle.trim() || null,
                                      });
                                    if (res.ok) {
                                      setEditingUserId(null);
                                    }
                                    return res;
                                  });
                                }}
                                title="Save profile"
                              >
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isPending}
                                onClick={() => setEditingUserId(null)}
                                title="Cancel"
                              >
                                <X className="h-3.5 w-3.5 text-slate-500" />
                              </Button>
                            </div>
                          ) : (
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span>{u.fullName}</span>
                                {u.id === currentUserId ? (
                                  <Badge variant="info" className="ml-1">
                                    You
                                  </Badge>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserId(u.id);
                                    setEditingUserName(u.fullName);
                                    setEditingUserJobTitle(u.jobTitle ?? "");
                                  }}
                                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                  title="Edit nama & jabatan user"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {u.jobTitle ? (
                                <p className="text-xs font-normal text-slate-500">
                                  {u.jobTitle}
                                </p>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">{u.email}</td>
                        <td className="py-2.5 pr-4">
                          <Select
                            className="h-8 w-36 text-xs"
                            value={u.role}
                            disabled={isPending}
                            onChange={(e) =>
                              runAction(() =>
                                updateCompanyUserRoleAction({
                                  userId: u.id,
                                  role: e.target.value,
                                }),
                              )
                            }
                          >
                            {ALL_USER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r.toUpperCase()}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="py-2.5 pr-4">
                          <div className="flex items-center gap-1.5">
                            {sigDocId ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={`/api/documents/${sigDocId}/download?mode=preview`}
                                alt={`TTD ${u.fullName}`}
                                className="h-8 w-auto max-w-20 rounded border border-slate-200 bg-white object-contain p-0.5"
                              />
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isPending}
                              onClick={() => {
                                userSigTargetRef.current = u.id;
                                userSigInputRef.current?.click();
                              }}
                              title={sigDocId ? "Ganti TTD" : "Upload TTD"}
                            >
                              <Upload className="h-3.5 w-3.5" />
                            </Button>
                            {sigDocId ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isPending}
                                onClick={() =>
                                  runAction(async () => {
                                    const res =
                                      await removeCompanyUserSignatureAction(
                                        u.id,
                                      );
                                    if (res.ok) {
                                      setUserSigOverrides((prev) => ({
                                        ...prev,
                                        [u.id]: null,
                                      }));
                                    }
                                    return res;
                                  })
                                }
                                title="Hapus TTD"
                              >
                                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-2.5 pr-4">
                          <Badge variant={u.isActive ? "success" : "secondary"}>
                            {u.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isPending || u.id === currentUserId}
                              onClick={() =>
                                runAction(() =>
                                  toggleCompanyUserActiveAction({
                                    userId: u.id,
                                    isActive: !u.isActive,
                                  }),
                                )
                              }
                            >
                              {u.isActive ? "Deactivate" : "Reactivate"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isPending || u.id === currentUserId}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    `Hapus permanen user "${u.fullName}" (${u.email})? User yang sudah memiliki riwayat transaksi tidak bisa dihapus permanen.`,
                                  )
                                ) {
                                  return;
                                }
                                runAction(() => deleteCompanyUserAction(u.id));
                              }}
                              title="Hapus user"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Role Permission Matrix</CardTitle>
              <CardDescription>
                Granular company-level RBAC permissions layered over system
                defaults.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Permission</th>
                    {ALL_USER_ROLES.map((role) => (
                      <th key={role} className="px-3 py-2 text-center uppercase">
                        {role}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ALL_PERMISSION_KEYS.map((permKey: PermissionKey) => (
                    <tr key={permKey}>
                      <td className="py-2 pr-4">
                        <p className="font-mono font-medium text-slate-800">
                          {permKey}
                        </p>
                        <p className="text-slate-500">
                          {PERMISSION_DESCRIPTIONS[permKey]}
                        </p>
                      </td>
                      {ALL_USER_ROLES.map((role) => {
                        const row = roleMatrix.find((r) => r.role === role);
                        const allowed = Boolean(row?.permissions[permKey]);
                        const locked =
                          role === "admin" &&
                          (permKey === "system.manage_users" ||
                            permKey === "system.manage_settings");
                        return (
                          <td key={`${role}-${permKey}`} className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={allowed}
                              disabled={isPending || locked}
                              onChange={(e) =>
                                runAction(() =>
                                  updateRolePermissionAction({
                                    role,
                                    permissionKey: permKey,
                                    isAllowed: e.target.checked,
                                  }),
                                )
                              }
                              className="h-4 w-4 rounded border-slate-300"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "numbering" ? (
        <Card>
          <CardHeader>
            <CardTitle>Configurable Document Numbering</CardTitle>
            <CardDescription>
              Tokens supported: <code>{"{PREFIX}"}</code>, <code>{"{YYYY}"}</code>,{" "}
              <code>{"{YY}"}</code>, <code>{"{MM}"}</code>,{" "}
              <code>{"{ROMAN_MM}"}</code>, <code>{"{SEQ:5}"}</code>. Counters
              increment atomically in PostgreSQL and never decrease.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Document</th>
                    <th className="py-2 pr-3">Prefix</th>
                    <th className="py-2 pr-3">Format Template</th>
                    <th className="py-2 pr-3">Pad</th>
                    <th className="py-2 pr-3">Yearly Reset</th>
                    <th className="py-2 pr-3">Preview (Next)</th>
                    <th className="py-2 text-right">Save</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {SEQUENCE_TYPE_CATALOG.map((meta) => {
                    const draft = seqDrafts[meta.type];
                    let preview = "Invalid template";
                    try {
                      preview = formatDocumentNumber({
                        formatTemplate: draft.formatTemplate,
                        prefix: draft.prefix,
                        paddingLength: draft.paddingLength,
                        sequenceValue: draft.lastValue + 1,
                      });
                    } catch {
                      preview = "Invalid template";
                    }

                    return (
                      <tr key={meta.type}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-slate-900">
                            {meta.type}
                          </p>
                          <p className="text-slate-500">{meta.label}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Input
                            className="h-8 w-24 text-xs uppercase"
                            value={draft.prefix}
                            onChange={(e) =>
                              setSeqDrafts({
                                ...seqDrafts,
                                [meta.type]: {
                                  ...draft,
                                  prefix: e.target.value.toUpperCase(),
                                },
                              })
                            }
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Input
                            className="h-8 w-48 font-mono text-xs"
                            value={draft.formatTemplate}
                            onChange={(e) =>
                              setSeqDrafts({
                                ...seqDrafts,
                                [meta.type]: {
                                  ...draft,
                                  formatTemplate: e.target.value,
                                },
                              })
                            }
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Input
                            type="number"
                            min={3}
                            max={10}
                            className="h-8 w-16 text-xs"
                            value={draft.paddingLength}
                            onChange={(e) =>
                              setSeqDrafts({
                                ...seqDrafts,
                                [meta.type]: {
                                  ...draft,
                                  paddingLength: Number(e.target.value) || 5,
                                },
                              })
                            }
                          />
                        </td>
                        <td className="py-2.5 pr-3 text-center">
                          <input
                            type="checkbox"
                            checked={draft.resetYearly}
                            onChange={(e) =>
                              setSeqDrafts({
                                ...seqDrafts,
                                [meta.type]: {
                                  ...draft,
                                  resetYearly: e.target.checked,
                                  fiscalYear: e.target.checked
                                    ? currentYear
                                    : 0,
                                },
                              })
                            }
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-slate-700">
                          {preview}
                          <span className="block text-[10px] text-slate-400">
                            Last issued #{draft.lastValue}
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() =>
                              runAction(() =>
                                upsertDocumentSequenceAction({
                                  sequenceType: meta.type,
                                  fiscalYear: draft.resetYearly
                                    ? currentYear
                                    : 0,
                                  prefix: draft.prefix,
                                  formatTemplate: draft.formatTemplate,
                                  paddingLength: draft.paddingLength,
                                  resetYearly: draft.resetYearly,
                                }),
                              )
                            }
                          >
                            Save
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {activeTab === "tax" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Configurable Tax Rates</CardTitle>
              <CardDescription>
                PPN rates are never hardcoded; line items snapshot the selected
                rate at transaction creation.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-5">
                <Input
                  placeholder="Code (e.g. PPN12)"
                  value={newTax.code}
                  onChange={(e) =>
                    setNewTax({ ...newTax, code: e.target.value.toUpperCase() })
                  }
                />
                <Input
                  placeholder="Display Name"
                  value={newTax.name}
                  onChange={(e) =>
                    setNewTax({ ...newTax, name: e.target.value })
                  }
                />
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Rate %"
                  value={newTax.ratePercent}
                  onChange={(e) =>
                    setNewTax({ ...newTax, ratePercent: e.target.value })
                  }
                />
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={newTax.isDefault}
                    onChange={(e) =>
                      setNewTax({ ...newTax, isDefault: e.target.checked })
                    }
                  />
                  Set Default
                </label>
                <Button
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    runAction(async () => {
                      const res = await createTaxRateAction({
                        ...newTax,
                        isActive: true,
                      });
                      if (res.ok) {
                        setNewTax({
                          code: "",
                          name: "",
                          ratePercent: "11",
                          isDefault: false,
                        });
                      }
                      return res;
                    })
                  }
                >
                  Add Tax Rate
                </Button>
              </div>

              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Code</th>
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Rate (%)</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taxRates.map((rate) => (
                    <tr key={rate.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs font-semibold">
                        {rate.code}
                      </td>
                      <td className="py-2.5 pr-4">{rate.name}</td>
                      <td className="py-2.5 pr-4 font-mono">
                        {Number(rate.ratePercent).toFixed(2)}%
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="flex gap-1.5">
                          <Badge variant={rate.isActive ? "success" : "secondary"}>
                            {rate.isActive ? "Active" : "Inactive"}
                          </Badge>
                          {rate.isDefault ? (
                            <Badge variant="info">Default</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 text-right space-x-2">
                        {!rate.isDefault && rate.isActive ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() =>
                              runAction(() =>
                                updateTaxRateAction({
                                  id: rate.id,
                                  name: rate.name,
                                  ratePercent: Number(rate.ratePercent),
                                  isDefault: true,
                                  isActive: true,
                                }),
                              )
                            }
                          >
                            Set Default
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending || rate.isDefault}
                          onClick={() =>
                            runAction(() =>
                              updateTaxRateAction({
                                id: rate.id,
                                name: rate.name,
                                ratePercent: Number(rate.ratePercent),
                                isDefault: rate.isDefault,
                                isActive: !rate.isActive,
                              }),
                            )
                          }
                        >
                          {rate.isActive ? "Deactivate" : "Activate"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Transaction &amp; Reminder Policies</CardTitle>
              <CardDescription>
                Controls delivery/invoicing validation rules, tax calculation
                mode, and reminder thresholds.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Default Tax Rate</Label>
                  <Select
                    value={policy.defaultTaxRateId}
                    onChange={(e) =>
                      setPolicy({ ...policy, defaultTaxRateId: e.target.value })
                    }
                  >
                    <option value="">None</option>
                    {taxRates
                      .filter((t) => t.isActive)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({Number(t.ratePercent).toFixed(2)}%)
                        </option>
                      ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Tax Calculation Mode</Label>
                  <Select
                    value={policy.taxCalculationMode}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        taxCalculationMode: e.target
                          .value as TaxCalculationMode,
                      })
                    }
                  >
                    <option value="line_sum">line_sum (per line item)</option>
                    <option value="header_net">
                      header_net (after header discount)
                    </option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Default Payment Terms (Days)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    value={policy.defaultPaymentTermsDays}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        defaultPaymentTermsDays: Number(e.target.value) || 0,
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={policy.requireDeliveryBeforeInvoice}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        requireDeliveryBeforeInvoice: e.target.checked,
                      })
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-slate-900">
                      Require Delivery Before Invoice
                    </strong>
                    Block over-invoicing beyond delivered quantity unless
                    overridden.
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={policy.allowOverDeliveryWithOverride}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        allowOverDeliveryWithOverride: e.target.checked,
                      })
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-slate-900">
                      Allow Delivery Override
                    </strong>
                    Authorized Admins may override remaining PO delivery qty
                    with audit reason.
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={policy.allowOverInvoiceWithOverride}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        allowOverInvoiceWithOverride: e.target.checked,
                      })
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-slate-900">
                      Allow Invoice Override
                    </strong>
                    Authorized Admin/Finance may bill pre-delivery with audit
                    reason.
                  </span>
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Due Reminder Days (comma-sep)</Label>
                  <Input
                    value={policy.invoiceDueReminderDaysText}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        invoiceDueReminderDaysText: e.target.value,
                      })
                    }
                    placeholder="7, 1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Unprocessed PO Days</Label>
                  <Input
                    type="number"
                    min={0}
                    value={policy.poUnprocessedReminderDays}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        poUnprocessedReminderDays: Number(e.target.value) || 0,
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Missing BAST Days</Label>
                  <Input
                    type="number"
                    min={0}
                    value={policy.bastMissingReminderDays}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        bastMissingReminderDays: Number(e.target.value) || 0,
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Missing Faktur Pajak Days</Label>
                  <Input
                    type="number"
                    min={0}
                    value={policy.fakturPajakMissingReminderDays}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        fakturPajakMissingReminderDays:
                          Number(e.target.value) || 0,
                      })
                    }
                  />
                </div>
              </div>

              <Button
                type="button"
                disabled={isPending}
                onClick={() => {
                  const days = policy.invoiceDueReminderDaysText
                    .split(",")
                    .map((s) => Number(s.trim()))
                    .filter((n) => Number.isInteger(n) && n >= 0);

                  runAction(() =>
                    updateCompanySettingsAction({
                      defaultTaxRateId: policy.defaultTaxRateId || null,
                      defaultPaymentTermsDays: policy.defaultPaymentTermsDays,
                      requireDeliveryBeforeInvoice:
                        policy.requireDeliveryBeforeInvoice,
                      allowOverDeliveryWithOverride:
                        policy.allowOverDeliveryWithOverride,
                      allowOverInvoiceWithOverride:
                        policy.allowOverInvoiceWithOverride,
                      taxCalculationMode: policy.taxCalculationMode,
                      invoiceDueReminderDays: days.length > 0 ? days : [7, 1],
                      poUnprocessedReminderDays:
                        policy.poUnprocessedReminderDays,
                      bastMissingReminderDays: policy.bastMissingReminderDays,
                      fakturPajakMissingReminderDays:
                        policy.fakturPajakMissingReminderDays,
                    }),
                  );
                }}
              >
                {isPending ? "Saving..." : "Save Policies & Settings"}
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
