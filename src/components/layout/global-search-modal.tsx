"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  FileText,
  Loader2,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { globalSearchAction } from "@/actions/document-center.actions";
import type { GlobalSearchResult } from "@/types/domain";

const EMPTY_RESULT: GlobalSearchResult = {
  query: "",
  transactionTrees: [],
  entityHits: [],
};

export function GlobalSearchModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<GlobalSearchResult>(EMPTY_RESULT);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestCounterRef = useRef(0);

  function openModal() {
    setIsOpen(true);
    setErrorMessage(null);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
  }

  function closeModal() {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setIsOpen(false);
  }

  function handleQueryChange(nextQuery: string) {
    setQuery(nextQuery);
    setErrorMessage(null);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const trimmed = nextQuery.trim();
    if (trimmed.length < 2) {
      requestCounterRef.current += 1;
      setIsSearching(false);
      setResult(EMPTY_RESULT);
      return;
    }

    const currentRequestId = ++requestCounterRef.current;
    setIsSearching(true);

    debounceTimerRef.current = setTimeout(async () => {
      const response = await globalSearchAction(trimmed);
      if (currentRequestId !== requestCounterRef.current) {
        return;
      }

      setIsSearching(false);
      if (!response.ok) {
        setErrorMessage(response.error ?? "Search failed.");
        setResult(EMPTY_RESULT);
        return;
      }
      setResult(response.data ?? EMPTY_RESULT);
    }, 220);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const isK = event.key.toLowerCase() === "k";
      if ((event.metaKey || event.ctrlKey) && isK) {
        event.preventDefault();
        setIsOpen((prev) => {
          const next = !prev;
          if (next) {
            setErrorMessage(null);
            setTimeout(() => {
              inputRef.current?.focus();
            }, 10);
          }
          return next;
        });
        return;
      }

      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const hasResults =
    result.transactionTrees.length > 0 || result.entityHits.length > 0;

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs text-slate-500 transition hover:border-slate-300 hover:bg-white sm:w-80"
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="truncate">
          Search PO, Invoice, Faktur Pajak, Customer...
        </span>
        <kbd className="ml-auto hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-500 sm:inline-block">
          ⌘K
        </kbd>
      </button>

      {isOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/45 p-4 pt-16 backdrop-blur-[1px]"
          onClick={closeModal}
        >
          <div
            className="w-full max-w-3xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
              {isSearching ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(event) => handleQueryChange(event.target.value)}
                placeholder="Search PO, External PO, QT, SO, SJ, BAST, Invoice, Faktur Pajak, Payment Ref, Kwitansi, Customer, SKU..."
                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => handleQueryChange("")}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={closeModal}
                className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-50"
              >
                ESC
              </button>
            </div>

            <div className="max-h-[70vh] overflow-y-auto p-4">
              {errorMessage ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {errorMessage}
                </div>
              ) : query.trim().length < 2 ? (
                <div className="space-y-2 py-6 text-center text-xs text-slate-500">
                  <Sparkles className="mx-auto h-5 w-5 text-slate-400" />
                  <p className="font-medium text-slate-700">
                    Type at least 2 characters to search across the transaction lifecycle
                  </p>
                  <p>
                    Matches PO numbers, customer POs, quotations, sales orders, deliveries, BAST, invoices, tax invoices, payments, kwitansi, customers, PICs, and SKUs.
                  </p>
                </div>
              ) : !isSearching && !hasResults ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No matching transactions or master records found for{" "}
                  <span className="font-semibold text-slate-700">
                    &ldquo;{query.trim()}&rdquo;
                  </span>
                  .
                </div>
              ) : (
                <div className="space-y-5">
                  {result.transactionTrees.length > 0 ? (
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Connected Transaction Chains
                      </p>
                      <div className="space-y-2.5">
                        {result.transactionTrees.map((tree) => (
                          <div
                            key={tree.purchaseOrderId}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                          >
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/purchase-orders/${tree.purchaseOrderId}` as "/dashboard"}
                                  onClick={closeModal}
                                  className="text-xs font-semibold text-blue-700 hover:underline"
                                >
                                  {tree.poNumber}
                                </Link>
                                {tree.externalPoNumber ? (
                                  <span className="rounded bg-white px-1.5 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200">
                                    Cust PO: {tree.externalPoNumber}
                                  </span>
                                ) : null}
                                {tree.customerName ? (
                                  <span className="text-xs text-slate-600">
                                    • {tree.customerName}
                                  </span>
                                ) : null}
                              </div>
                              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium uppercase text-slate-600 ring-1 ring-slate-200">
                                {tree.poStatus}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {tree.nodes.map((node, index) => (
                                <div
                                  key={`${node.entityType}-${node.id}`}
                                  className="flex items-center gap-1.5"
                                >
                                  {index > 0 ? (
                                    <ArrowRight className="h-3 w-3 text-slate-400" />
                                  ) : null}
                                  <Link
                                    href={node.href as "/dashboard"}
                                    onClick={closeModal}
                                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50"
                                  >
                                    <span className="font-semibold text-slate-500">
                                      {node.label}
                                    </span>
                                    <span className="font-medium text-slate-900">
                                      {node.docNumber}
                                    </span>
                                    <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] uppercase text-slate-500">
                                      {node.status}
                                    </span>
                                  </Link>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {result.entityHits.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Direct Matches
                      </p>
                      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                        {result.entityHits.map((hit) => (
                          <Link
                            key={`${hit.entityType}-${hit.id}`}
                            href={hit.href as "/dashboard"}
                            onClick={closeModal}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-xs transition hover:bg-slate-50"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-900">
                                  {hit.title}
                                </p>
                                {hit.subtitle ? (
                                  <p className="truncate text-[11px] text-slate-500">
                                    {hit.subtitle}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase text-slate-600">
                              {hit.badge}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
