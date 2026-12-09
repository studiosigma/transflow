export type UserRole = "admin" | "sales" | "finance" | "warehouse";

export type CustomerTaxStatus = "pkp" | "non_pkp" | "exempt" | "export";
export type ProductTaxCategory = "taxable" | "exempt" | "zero_rated";
export type DiscountType = "none" | "percentage" | "fixed_amount";
export type TaxCalculationMode = "line_sum" | "header_net";

export type QuotationStatus =
  | "draft"
  | "sent"
  | "negotiation"
  | "approved"
  | "rejected"
  | "expired";

export type PoStatus =
  | "received"
  | "verified"
  | "processing"
  | "partial"
  | "completed"
  | "cancelled";

export type SalesOrderStatus =
  | "draft"
  | "confirmed"
  | "processing"
  | "completed"
  | "cancelled";

export type PurchaseRequestStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "ordered"
  | "received"
  | "cancelled";

export type DeliveryStatus =
  | "draft"
  | "prepared"
  | "delivered"
  | "partial"
  | "completed"
  | "cancelled";

export type BastStatus =
  | "draft"
  | "issued"
  | "signed"
  | "completed"
  | "cancelled";

export type ProformaStatus = "draft" | "issued" | "converted" | "cancelled";

export type InvoiceStatus =
  | "draft"
  | "issued"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "cancelled";

export type AdjustmentNoteStatus = "draft" | "issued" | "applied" | "cancelled";
export type PaymentStatus = "pending" | "confirmed" | "reversed" | "cancelled";

export type PaymentMethod =
  | "bank_transfer"
  | "virtual_account"
  | "cheque"
  | "giro"
  | "cash"
  | "other";

export type DocumentCategory =
  | "quotation"
  | "customer_po"
  | "sales_order"
  | "purchase_request"
  | "surat_jalan"
  | "bast"
  | "delivery_receipt"
  | "proforma_invoice"
  | "invoice"
  | "faktur_pajak"
  | "payment_proof"
  | "kwitansi"
  | "credit_note"
  | "debit_note"
  | "other";

export type NumberSequenceType =
  | "QT"
  | "PO"
  | "SO"
  | "PR"
  | "SJ"
  | "BAST"
  | "DR"
  | "PI"
  | "INV"
  | "PAY"
  | "KW"
  | "CN"
  | "DN";

export type PermissionKey =
  | "system.manage_settings"
  | "system.manage_users"
  | "product.manage_prices"
  | "delivery.override_qty"
  | "invoice.override_qty"
  | "invoice.override_price"
  | "document.cancel_final"
  | "customer.manage"
  | "quotation.manage"
  | "po.manage"
  | "so.manage"
  | "so.view_and_process"
  | "delivery.manage"
  | "bast.manage"
  | "delivery_receipt.manage"
  | "invoice.manage"
  | "tax_invoice.manage"
  | "adjustment_note.manage"
  | "payment.view"
  | "payment.manage"
  | "receipt.manage"
  | "report.view_financial";

export interface AuthenticatedUserProfile {
  id: string;
  companyId: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  jobTitle?: string | null;
  signatureDocumentId?: string | null;
  isActive: boolean;
}

export interface BankAccountInfo {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  branch?: string;
}

export interface CompanyProfile {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  npwp: string | null;
  nib: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  defaultCurrency: string;
  bankAccounts: BankAccountInfo[];
  logoDocumentId?: string | null;
  signatureDocumentId?: string | null;
  signatoryName?: string | null;
  signatoryTitle?: string | null;
  isActive: boolean;
}

export interface UserSessionContext {
  user: AuthenticatedUserProfile;
  company: CompanyProfile;
  permissions: Set<PermissionKey>;
}

export interface CompanySettings {
  id: string;
  companyId: string;
  defaultTaxRateId: string | null;
  defaultPaymentTermsDays: number;
  requireDeliveryBeforeInvoice: boolean;
  allowOverDeliveryWithOverride: boolean;
  allowOverInvoiceWithOverride: boolean;
  taxCalculationMode: TaxCalculationMode;
  invoiceDueReminderDays: number[];
  poUnprocessedReminderDays: number;
  bastMissingReminderDays: number;
  fakturPajakMissingReminderDays: number;
}

export interface TaxRate {
  id: string;
  companyId: string;
  code: string;
  name: string;
  ratePercent: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface DocumentSequenceConfig {
  id: string;
  companyId: string;
  sequenceType: NumberSequenceType;
  fiscalYear: number;
  prefix: string;
  formatTemplate: string;
  paddingLength: number;
  resetYearly: boolean;
  lastValue: number;
  updatedAt: string;
}

export interface RolePermissionOverride {
  id?: string;
  companyId: string | null;
  role: UserRole;
  permissionKey: PermissionKey;
  isAllowed: boolean;
}

export interface AuditLogEntry {
  id: string;
  companyId: string;
  actorId: string | null;
  actorNameSnapshot: string;
  actorRoleSnapshot: string;
  entityType: string;
  entityId: string;
  entityNumber: string | null;
  purchaseOrderId: string | null;
  action: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CustomerContact {
  id: string;
  companyId: string;
  customerId: string;
  name: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  companyId: string;
  customerCode: string;
  companyName: string;
  companyType: string;
  address: string;
  billingAddress: string | null;
  shippingAddress: string | null;
  npwp: string | null;
  nib: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  defaultPaymentTermsDays: number;
  paymentTermsLabel: string;
  taxStatus: CustomerTaxStatus;
  notes: string | null;
  archivedAt: string | null;
  archivedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerTransactionSummary {
  totalSales: string;
  totalPoCount: number;
  totalInvoiceCount: number;
  totalInvoiced: string;
  totalPaid: string;
  outstanding: string;
}

export interface CustomerListItem extends CustomerRecord {
  primaryContact: CustomerContact | null;
  summary: CustomerTransactionSummary;
}

export interface StoredDocumentMetadata {
  id: string;
  companyId: string;
  documentType: DocumentCategory;
  referenceType: string;
  referenceId: string;
  purchaseOrderId: string | null;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageBucket: string;
  storagePath: string;
  notes: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
  isArchived: boolean;
}

export interface CustomerPoHistoryItem {
  id: string;
  poNumber: string;
  externalPoNumber: string | null;
  poDate: string;
  grandTotal: string;
  status: PoStatus;
}

export interface CustomerInvoiceHistoryItem {
  id: string;
  invoiceNumber: string;
  purchaseOrderId: string;
  invoiceDate: string;
  dueDate: string;
  netInvoiceTotal: string;
  paidTotal: string;
  outstandingAmount: string;
  effectiveStatus: InvoiceStatus;
}

export interface CustomerDetailData {
  customer: CustomerRecord;
  contacts: CustomerContact[];
  documents: StoredDocumentMetadata[];
  summary: CustomerTransactionSummary;
  recentPurchaseOrders: CustomerPoHistoryItem[];
  recentInvoices: CustomerInvoiceHistoryItem[];
}

export type ProductItemType = "goods" | "service";

export interface ProductCategory {
  id: string;
  companyId: string;
  parentId: string | null;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductPriceRecord {
  id: string;
  companyId: string;
  productId: string;
  currency: string;
  costPrice: string;
  sellingPrice: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isCurrent: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PriceHistoryEntry {
  id: string;
  companyId: string;
  productId: string;
  currency: string;
  oldCostPrice: string | null;
  newCostPrice: string;
  oldSellingPrice: string | null;
  newSellingPrice: string;
  effectiveDate: string;
  reason: string | null;
  changedBy: string | null;
  changedByName?: string | null;
  createdAt: string;
}

export interface ProductCatalogItem {
  id: string;
  companyId: string;
  categoryId: string | null;
  categoryName: string | null;
  sku: string;
  name: string;
  brand: string | null;
  description: string | null;
  unit: string;
  itemType: ProductItemType;
  taxCategory: ProductTaxCategory;
  defaultTaxRateId: string | null;
  defaultTaxRateName: string | null;
  defaultTaxRatePercent: string | null;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Stripped (null) for Warehouse role per Business Rule 1.4 */
  currentPrice: ProductPriceRecord | null;
  /** Stripped (null) for Warehouse role */
  grossMarginAmount: string | null;
  /** Stripped (null) for Warehouse role */
  grossMarginPercent: string | null;
}

export interface ProductDetailData {
  product: ProductCatalogItem;
  /** Empty array for Warehouse role */
  priceHistory: PriceHistoryEntry[];
}

export interface TransactionLineItemSnapshot {
  productId: string;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  unitPrice: string;
  costPriceSnapshot: string;
  taxRateId: string | null;
  taxRatePercent: string;
}

export interface QuotationLineItemRecord {
  id: string;
  companyId: string;
  quotationId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  taxRateId: string | null;
  taxRatePercent: string;
  taxAmount: string;
  lineSubtotal: string;
  lineTotal: string;
  notes: string | null;
}

export interface QuotationRecord {
  id: string;
  companyId: string;
  quotationNumber: string;
  revisionNo: number;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerContactId: string | null;
  customerContactName: string | null;
  salesPersonId: string | null;
  salesPersonName: string | null;
  quotationDate: string;
  validUntil: string;
  paymentTermsLabel: string;
  paymentTermsDays: number;
  currency: string;
  subtotal: string;
  discountType: DiscountType;
  discountValue: string;
  discountTotal: string;
  taxBase: string;
  taxTotal: string;
  grandTotal: string;
  status: QuotationStatus;
  effectiveStatus: QuotationStatus;
  termsAndConditions: string | null;
  notes: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  rejectedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationDetailData {
  quotation: QuotationRecord;
  items: QuotationLineItemRecord[];
  customerAddress: string | null;
  customerNpwp: string | null;
  salesPersonJobTitle?: string | null;
  salesPersonSignatureDocumentId?: string | null;
  linkedPurchaseOrders?: { id: string; poNumber: string; status: PoStatus }[];
}

export interface PurchaseOrderLineItemRecord {
  id: string;
  companyId: string;
  purchaseOrderId: string;
  quotationItemId: string | null;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  taxRateId: string | null;
  taxRatePercent: string;
  taxAmount: string;
  lineSubtotal: string;
  lineTotal: string;
  notes: string | null;
}

export interface PurchaseOrderRecord {
  id: string;
  companyId: string;
  poNumber: string;
  externalPoNumber: string | null;
  quotationId: string | null;
  quotationNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerContactId: string | null;
  customerContactName: string | null;
  salesPersonId: string | null;
  salesPersonName: string | null;
  poDate: string;
  expectedDeliveryDate: string | null;
  shippingAddress: string;
  billingAddress: string | null;
  paymentTermsLabel: string;
  paymentTermsDays: number;
  currency: string;
  subtotal: string;
  discountType: DiscountType;
  discountValue: string;
  discountTotal: string;
  taxBase: string;
  taxTotal: string;
  grandTotal: string;
  status: PoStatus;
  sourceDocumentId: string | null;
  notes: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderDetailData {
  purchaseOrder: PurchaseOrderRecord;
  items: PurchaseOrderLineItemRecord[];
  sourceDocument: StoredDocumentMetadata | null;
  attachments: StoredDocumentMetadata[];
  customerAddress: string | null;
  customerNpwp: string | null;
  linkedSalesOrders?: { id: string; soNumber: string; status: SalesOrderStatus }[];
  linkedPurchaseRequests?: {
    id: string;
    prNumber: string;
    status: PurchaseRequestStatus;
  }[];
}

export interface SalesOrderLineItemRecord {
  id: string;
  companyId: string;
  salesOrderId: string;
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  quantity: string;
  /** Null when viewed by Warehouse role per Business Rule 1.4 */
  unitPrice: string | null;
  costPriceSnapshot: string | null;
  discountAmount: string | null;
  taxRatePercent: string | null;
  taxAmount: string | null;
  lineSubtotal: string | null;
  lineTotal: string | null;
  notes: string | null;
}

export interface SalesOrderRecord {
  id: string;
  companyId: string;
  soNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerContactId: string | null;
  customerContactName: string | null;
  salesPersonId: string | null;
  salesPersonName: string | null;
  soDate: string;
  expectedDeliveryDate: string | null;
  shippingAddress: string;
  paymentTermsLabel: string;
  paymentTermsDays: number;
  currency: string;
  /** Financial totals stripped (null) for Warehouse role */
  subtotal: string | null;
  discountTotal: string | null;
  taxBase: string | null;
  taxTotal: string | null;
  grandTotal: string | null;
  status: SalesOrderStatus;
  confirmedAt: string | null;
  confirmedBy: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderDetailData {
  salesOrder: SalesOrderRecord;
  items: SalesOrderLineItemRecord[];
  linkedPurchaseRequests: PurchaseRequestRecord[];
}

export interface PurchaseRequestLineItemRecord {
  id: string;
  companyId: string;
  purchaseRequestId: string;
  purchaseOrderItemId: string | null;
  salesOrderItemId: string | null;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  /** Stripped (null) for Warehouse role */
  estimatedUnitCost: string | null;
  lineTotal: string | null;
  notes: string | null;
}

export interface PurchaseRequestRecord {
  id: string;
  companyId: string;
  prNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  salesOrderId: string | null;
  soNumber: string | null;
  requesterId: string | null;
  requesterName: string | null;
  prDate: string;
  requiredDate: string | null;
  supplierName: string | null;
  supplierContact: string | null;
  currency: string;
  /** Stripped (null) for Warehouse role */
  estimatedTotal: string | null;
  status: PurchaseRequestStatus;
  approvedAt: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseRequestDetailData {
  purchaseRequest: PurchaseRequestRecord;
  items: PurchaseRequestLineItemRecord[];
}

export type PoDeliveryFulfillmentStatus = "pending" | "partial" | "completed";

export interface PoItemDeliveryAvailability {
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  orderedQty: string;
  allocatedQty: string;
  deliveredQty: string;
  remainingQty: string;
}

export interface DeliveryOrderLineItemRecord {
  id: string;
  companyId: string;
  deliveryOrderId: string;
  purchaseOrderItemId: string;
  salesOrderItemId: string | null;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  /** Stripped (null) for Warehouse role per Business Rule 1.4 */
  unitPriceSnapshot: string | null;
  notes: string | null;
}

export interface DeliveryOrderRecord {
  id: string;
  companyId: string;
  sjNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  salesOrderId: string | null;
  soNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerContactId: string | null;
  customerContactName: string | null;
  deliveryDate: string;
  shippingAddress: string;
  driverName: string | null;
  vehicleNumber: string | null;
  expeditionName: string | null;
  trackingNumber: string | null;
  status: DeliveryStatus;
  isOverride: boolean;
  overrideReason: string | null;
  overrideApprovedBy: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryOrderDetailData {
  deliveryOrder: DeliveryOrderRecord;
  items: DeliveryOrderLineItemRecord[];
  poFulfillmentSummary: {
    deliveryStatus: PoDeliveryFulfillmentStatus;
    items: PoItemDeliveryAvailability[];
  };
}

export type DeliveryReceiptKind = "goods" | "document";
export type DeliveryReceiptStatus = "draft" | "confirmed" | "cancelled";

export interface BastItemAvailability {
  sourceType: "delivery_order_item" | "purchase_order_item";
  deliveryOrderItemId: string | null;
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  sourceQty: string;
  allocatedBastQty: string;
  remainingQty: string;
}

export interface BastLineItemRecord {
  id: string;
  companyId: string;
  bastId: string;
  deliveryOrderItemId: string | null;
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  conditionNotes: string | null;
}

export interface BastRecord {
  id: string;
  companyId: string;
  bastNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  salesOrderId: string | null;
  soNumber: string | null;
  deliveryOrderId: string | null;
  sjNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  bastDate: string;
  handoverLocation: string | null;
  receiverName: string;
  receiverPosition: string | null;
  receiverPhone: string | null;
  issuerName: string | null;
  issuerPosition: string | null;
  signatureDocumentId: string | null;
  attachmentDocumentId: string | null;
  status: BastStatus;
  signedAt: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryReceiptRecord {
  id: string;
  companyId: string;
  receiptNumber: string;
  receiptKind: DeliveryReceiptKind;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  deliveryOrderId: string | null;
  sjNumber: string | null;
  bastId: string | null;
  bastNumber: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  receivedDate: string;
  receiverName: string;
  receiverPosition: string | null;
  documentId: string | null;
  document?: StoredDocumentMetadata | null;
  notes: string | null;
  status: DeliveryReceiptStatus;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BastDetailData {
  bast: BastRecord;
  items: BastLineItemRecord[];
  signatureDocument: StoredDocumentMetadata | null;
  attachmentDocument: StoredDocumentMetadata | null;
  attachments: StoredDocumentMetadata[];
  linkedDeliveryReceipts: DeliveryReceiptRecord[];
}

export interface ProformaLineItemRecord {
  id: string;
  companyId: string;
  proformaInvoiceId: string;
  purchaseOrderItemId: string | null;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  taxRateId: string | null;
  taxRatePercent: string;
  taxAmount: string;
  lineSubtotal: string;
  lineTotal: string;
  notes: string | null;
}

export interface ProformaInvoiceRecord {
  id: string;
  companyId: string;
  proformaNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  salesOrderId: string | null;
  soNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  issueDate: string;
  dueDate: string;
  paymentTermsLabel: string;
  currency: string;
  subtotal: string;
  discountType: DiscountType;
  discountValue: string;
  discountTotal: string;
  taxBase: string;
  taxTotal: string;
  grandTotal: string;
  status: ProformaStatus;
  convertedInvoiceId: string | null;
  convertedInvoiceNumber: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProformaDetailData {
  proforma: ProformaInvoiceRecord;
  items: ProformaLineItemRecord[];
  customerAddress: string | null;
  customerNpwp: string | null;
}

export interface PoItemInvoiceAvailability {
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  orderedQty: string;
  deliveredQty: string;
  bastQty: string;
  fulfilledQty: string;
  invoicedQty: string;
  availableOrderedQty: string;
  availableDeliveredQty: string;
  effectiveAvailableQty: string;
  poUnitPrice: string;
  poCostPriceSnapshot: string;
  poDiscountType: DiscountType;
  poDiscountValue: string;
  poTaxRateId: string | null;
  poTaxRatePercent: string;
}

export interface InvoiceLineItemRecord {
  id: string;
  companyId: string;
  invoiceId: string;
  purchaseOrderItemId: string | null;
  deliveryOrderItemId: string | null;
  bastItemId: string | null;
  proformaInvoiceItemId: string | null;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  taxRateId: string | null;
  taxRatePercent: string;
  taxAmount: string;
  lineSubtotal: string;
  lineTotal: string;
  notes: string | null;
}

export interface TransactionMismatchAlert {
  code: "MM-VAL-01" | "MM-QTY-01" | "MM-QTY-02" | "MM-TAX-01" | "MM-PRICE-01";
  severity: "warning" | "critical";
  message: string;
}

export interface InvoiceRecord {
  id: string;
  companyId: string;
  invoiceNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  salesOrderId: string | null;
  soNumber: string | null;
  deliveryOrderId: string | null;
  sjNumber: string | null;
  bastId: string | null;
  bastNumber: string | null;
  proformaInvoiceId: string | null;
  proformaNumber: string | null;
  reissuedFromInvoiceId: string | null;
  reissuedFromInvoiceNumber: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerContactId: string | null;
  customerContactName: string | null;
  invoiceDate: string;
  dueDate: string;
  paymentTermsLabel: string;
  paymentTermsDays: number;
  currency: string;
  subtotal: string;
  discountType: DiscountType;
  discountValue: string;
  discountTotal: string;
  taxBase: string;
  taxTotal: string;
  grandTotal: string;
  pph23RatePercent?: string;
  pph23Amount?: string;
  status: InvoiceStatus;
  effectiveStatus: InvoiceStatus;
  creditNoteTotal: string;
  debitNoteTotal: string;
  netInvoiceTotal: string;
  paidTotal: string;
  outstandingAmount: string;
  isOverride: boolean;
  overrideReason: string | null;
  overrideApprovedBy: string | null;
  issuedAt: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdjustmentNoteLineItemRecord {
  id: string;
  companyId: string;
  parentNoteId: string;
  invoiceItemId: string | null;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  taxRateId: string | null;
  taxRatePercent: string;
  taxAmount: string;
  lineSubtotal: string;
  lineTotal: string;
  notes: string | null;
}

export interface AdjustmentNoteRecord {
  id: string;
  noteType: "credit_note" | "debit_note";
  companyId: string;
  noteNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  issueDate: string;
  reason: string;
  currency: string;
  subtotal: string;
  taxBase: string;
  taxTotal: string;
  grandTotal: string;
  status: AdjustmentNoteStatus;
  appliedAt: string | null;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
}

export interface AdjustmentNoteDetailData {
  note: AdjustmentNoteRecord;
  items: AdjustmentNoteLineItemRecord[];
}

export type TaxInvoiceStatus = "active" | "replaced" | "cancelled";

export interface TaxInvoiceMismatchInfo {
  hasMismatch: boolean;
  dppDiff: string;
  ppnDiff: string;
  message: string | null;
}

export interface TaxInvoiceRecord {
  id: string;
  companyId: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerNpwp: string | null;
  invoiceTaxBase: string;
  invoiceTaxTotal: string;
  taxInvoiceNumber: string;
  taxInvoiceDate: string;
  dpp: string;
  ppn: string;
  taxRatePercent: string;
  documentId: string | null;
  document: StoredDocumentMetadata | null;
  status: TaxInvoiceStatus;
  notes: string | null;
  mismatch: TaxInvoiceMismatchInfo;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceDetailData {
  invoice: InvoiceRecord;
  items: InvoiceLineItemRecord[];
  customerAddress: string | null;
  customerBillingAddress: string | null;
  customerNpwp: string | null;
  poGrandTotal: string;
  creditNotes: AdjustmentNoteRecord[];
  debitNotes: AdjustmentNoteRecord[];
  taxInvoices: TaxInvoiceRecord[];
  poAvailability: PoItemInvoiceAvailability[];
  mismatches: TransactionMismatchAlert[];
}

export type ReceiptStatus = "issued" | "cancelled";

export interface PaymentRecord {
  id: string;
  companyId: string;
  paymentNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  paymentDate: string;
  amount: string;
  currency: string;
  paymentMethod: PaymentMethod;
  bankName: string | null;
  bankAccount: string | null;
  referenceNumber: string | null;
  attachmentDocumentId: string | null;
  attachmentDocument: StoredDocumentMetadata | null;
  status: PaymentStatus;
  notes: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  activeReceiptId: string | null;
  activeReceiptNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptRecord {
  id: string;
  companyId: string;
  receiptNumber: string;
  paymentId: string;
  paymentNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  receiptDate: string;
  amount: string;
  currency: string;
  amountInWords: string;
  paymentPurpose: string;
  issuerName: string | null;
  issuerPosition: string | null;
  documentId: string | null;
  status: ReceiptStatus;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptDetailData {
  receipt: ReceiptRecord;
  paymentMethod: PaymentMethod;
  bankName: string | null;
  referenceNumber: string | null;
  customerAddress: string | null;
  customerNpwp: string | null;
}

export interface DocumentCenterItem extends StoredDocumentMetadata {
  poNumber: string | null;
  externalPoNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  uploadedByName: string | null;
}

export interface TransactionChainNode {
  entityType:
    | "quotation"
    | "customer_po"
    | "sales_order"
    | "purchase_request"
    | "surat_jalan"
    | "bast"
    | "invoice"
    | "faktur_pajak"
    | "payment"
    | "kwitansi";
  id: string;
  label: string;
  docNumber: string;
  status: string;
  href: string;
}

export interface GlobalSearchTransactionTree {
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  customerName: string | null;
  poStatus: string;
  nodes: TransactionChainNode[];
}

export interface GlobalSearchEntityHit {
  entityType:
    | "customer"
    | "customer_contact"
    | "product"
    | "quotation"
    | "customer_po"
    | "sales_order"
    | "purchase_request"
    | "surat_jalan"
    | "bast"
    | "invoice"
    | "faktur_pajak"
    | "payment"
    | "kwitansi";
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  href: string;
}

export interface GlobalSearchResult {
  query: string;
  transactionTrees: GlobalSearchTransactionTree[];
  entityHits: GlobalSearchEntityHit[];
}

// ---------------------------------------------------------------------------
// Phase 14: Transaction Workspace (Unified Lifecycle View)
// ---------------------------------------------------------------------------

export interface TransactionWorkspaceSummary {
  purchaseOrderId: string;
  poNumber: string;
  externalPoNumber: string | null;
  poDate: string;
  status: string;
  customerId: string;
  customerName: string;
  currency: string;
  poTotal: string;
  invoicedTotal: string;
  paidTotal: string;
  outstandingTotal: string;
  orderedQty: string;
  deliveredQty: string;
  fulfillmentPct: number;
  counts: {
    hasQuotation: boolean;
    salesOrders: number;
    purchaseRequests: number;
    deliveries: number;
    basts: number;
    proformas: number;
    invoices: number;
    taxInvoices: number;
    payments: number;
    receipts: number;
    documents: number;
  };
}

export interface TransactionLifecycleStage {
  key:
    | "quotation"
    | "po"
    | "so"
    | "pr"
    | "sj"
    | "bast"
    | "proforma"
    | "invoice"
    | "faktur_pajak"
    | "payment"
    | "kwitansi";
  label: string;
  count: number;
  state: "completed" | "in_progress" | "pending";
  primaryHref?: string;
}

export interface TransactionTimelineEvent {
  id: string;
  timestamp: string;
  stage: string;
  title: string;
  subtitle: string | null;
  status: string;
  href?: string;
}

export interface TransactionWorkspaceItemProgress {
  poItemId: string;
  lineNo: number;
  sku: string | null;
  productName: string;
  unit: string;
  orderedQty: string;
  deliveredQty: string;
  remainingQty: string;
  unitPrice: string;
  lineTotal: string;
}

export interface TransactionWorkspaceDetail {
  purchaseOrder: {
    id: string;
    poNumber: string;
    externalPoNumber: string | null;
    poDate: string;
    expectedDeliveryDate: string | null;
    status: string;
    currency: string;
    subtotal: string;
    discountAmount: string;
    taxAmount: string;
    grandTotal: string;
    notes: string | null;
    createdAt: string;
  };
  customer: {
    id: string;
    code: string;
    companyName: string;
    npwp: string | null;
    contactName: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
  };
  quotation: {
    id: string;
    quotationNumber: string;
    quotationDate: string;
    status: string;
    grandTotal: string;
  } | null;
  salesOrders: Array<{
    id: string;
    soNumber: string;
    soDate: string;
    status: string;
    createdAt: string;
  }>;
  purchaseRequests: Array<{
    id: string;
    prNumber: string;
    prDate: string;
    supplierName: string | null;
    status: string;
    createdAt: string;
  }>;
  deliveries: Array<{
    id: string;
    sjNumber: string;
    deliveryDate: string;
    driverName: string | null;
    trackingNumber: string | null;
    status: string;
    createdAt: string;
  }>;
  basts: Array<{
    id: string;
    bastNumber: string;
    bastDate: string;
    receiverName: string;
    status: string;
    createdAt: string;
  }>;
  deliveryReceipts: Array<{
    id: string;
    receiptNumber: string;
    receivedDate: string;
    receiverName: string;
    status: string;
    createdAt: string;
  }>;
  proformaInvoices: Array<{
    id: string;
    proformaNumber: string;
    issueDate: string;
    grandTotal: string;
    status: string;
    createdAt: string;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceDate: string;
    dueDate: string | null;
    grandTotal: string;
    paidAmount: string;
    balanceDue: string;
    status: string;
    createdAt: string;
  }>;
  adjustmentNotes: Array<{
    id: string;
    noteNumber: string;
    noteType: "credit_note" | "debit_note";
    noteDate: string;
    amount: string;
    status: string;
    invoiceId: string;
    createdAt: string;
  }>;
  taxInvoices: Array<{
    id: string;
    fakturPajakNumber: string;
    fakturPajakDate: string;
    dppAmount: string;
    ppnAmount: string;
    invoiceId: string;
    status: string;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    paymentNumber: string;
    paymentDate: string;
    paymentMethod: string;
    referenceNumber: string | null;
    amount: string;
    invoiceId: string;
    status: string;
    createdAt: string;
  }>;
  receipts: Array<{
    id: string;
    receiptNumber: string;
    receiptDate: string;
    amount: string;
    paymentId: string;
    status: string;
    createdAt: string;
  }>;
  documents: DocumentCenterItem[];
  items: TransactionWorkspaceItemProgress[];
  financialSummary: {
    poTotal: string;
    proformaTotal: string;
    invoicedTotal: string;
    creditNoteTotal: string;
    debitNoteTotal: string;
    paidTotal: string;
    outstandingBalance: string;
    orderedQty: string;
    deliveredQty: string;
    fulfillmentPct: number;
  };
  stages: TransactionLifecycleStage[];
  timeline: TransactionTimelineEvent[];
}

// ---------------------------------------------------------------------------
// Phase 15: Reports & Dashboard KPIs
// ---------------------------------------------------------------------------

export interface DashboardKpis {
  role: UserRole;
  pricingVisible: boolean;
  operational: {
    activeSalesOrders: number;
    openPurchaseRequests: number;
    deliveriesInTransit: number;
    pendingBast: number;
    deliveredUnitsTotal: string;
  };
  financial: {
    openQuotationsCount: number;
    activePoCount: number;
    totalPoValue: string;
    totalInvoiced: string;
    totalCollected: string;
    totalOutstandingAr: string;
    overdueInvoicesCount: number;
    overdueArAmount: string;
  } | null;
}

export interface ArAgingRow {
  invoiceId: string;
  invoiceNumber: string;
  purchaseOrderId: string;
  poNumber: string | null;
  customerId: string;
  customerName: string;
  invoiceDate: string;
  dueDate: string | null;
  grandTotal: string;
  paidAmount: string;
  balanceDue: string;
  daysPastDue: number;
  bucket: "current" | "1_30" | "31_60" | "61_90" | "over_90";
}

export interface MonthlyRevenuePoint {
  month: string; // YYYY-MM
  invoicedTotal: string;
  collectedTotal: string;
  poTotal: string;
}

export interface CustomerRevenueSummary {
  customerId: string;
  customerName: string;
  poCount: number;
  invoicedTotal: string;
  collectedTotal: string;
  outstandingAr: string;
}

export interface ReportsWorkspaceData {
  asOfDate: string;
  currency: string;
  summary: {
    totalPoValue: string;
    totalInvoiced: string;
    totalCollected: string;
    totalOutstandingAr: string;
    totalPpnInvoiced: string;
    collectionRatePct: number;
  };
  agingBuckets: {
    current: string;
    days1To30: string;
    days31To60: string;
    days61To90: string;
    over90: string;
  };
  arAgingRows: ArAgingRow[];
  monthlySeries: MonthlyRevenuePoint[];
  topCustomers: CustomerRevenueSummary[];
}

// ---------------------------------------------------------------------------
// Phase 17: AI / OCR Document Import Staging
// ---------------------------------------------------------------------------

export type OcrTargetEntityType = "customer_po" | "tax_invoice";
export type OcrImportJobStatus =
  | "pending"
  | "extracted"
  | "reviewed"
  | "confirmed"
  | "rejected"
  | "failed";

export interface OcrExtractedPoItem {
  lineNo: number;
  skuHint: string | null;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

export interface OcrNormalizedCustomerPoPayload {
  kind: "customer_po";
  externalPoNumber: string | null;
  poDate: string | null;
  customerNameHint: string | null;
  currency: string;
  notes: string | null;
  items: OcrExtractedPoItem[];
}

export interface OcrNormalizedTaxInvoicePayload {
  kind: "tax_invoice";
  taxInvoiceNumber: string | null;
  taxInvoiceDate: string | null;
  npwp: string | null;
  dppAmount: string;
  ppnAmount: string;
  invoiceNumberHint: string | null;
}

export type OcrNormalizedPayload =
  | OcrNormalizedCustomerPoPayload
  | OcrNormalizedTaxInvoicePayload;

export interface OcrConfidenceScores {
  overall: number;
  header: number;
  items: number;
}

export interface OcrImportJobRecord {
  id: string;
  companyId: string;
  documentId: string;
  documentFileName: string | null;
  documentMimeType: string | null;
  targetEntityType: OcrTargetEntityType;
  status: OcrImportJobStatus;
  rawExtraction: Record<string, unknown> | null;
  normalizedPayload: OcrNormalizedPayload | null;
  confidenceScores: OcrConfidenceScores | null;
  errorMessage: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  importedEntityId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}







