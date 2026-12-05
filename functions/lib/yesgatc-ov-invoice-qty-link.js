/**
 * Quantity-fill used to stick the next free OV certificate on any machine
 * invoice slot. That painted serials the warehouse never allotted, and Unlink
 * could not remove them. New fills are off. Existing fills are detached when
 * the invoice is opened or a serial is unlinked.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  invoiceDateKey,
  invoiceFieldsFromLink,
  serialLinkDocId,
  YESGATC_SERIAL_LINKS,
} from './yesgatc-invoice-link.js';

const YESGATC_CERTIFICATES = 'yesgatcCertificates';
const YESGATC_RC_DETAILS = 'yesgatcRcDetails';
const YESGATC_RC_DEALER_LINKS = 'yesgatcRcDealerLinks';

export const YESGATC_OV_INVOICE_MIN_DATE = '2026-02-01';
export const YESGATC_OV_MACHINE_HSN = Object.freeze([
  '84238190',
  '84238290',
  '84231000',
]);

const MACHINE_HSN = new Set(YESGATC_OV_MACHINE_HSN);
const MAX_BATCH = 400;
const PAGE = 400;
const VOID_STATUSES = new Set(['void', 'cancelled', 'canceled']);

function str(value) {
  return value == null ? '' : String(value).trim();
}

function upper(value) {
  return str(value).toUpperCase();
}

function recordFromUnknown(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}

function hsnDigits(value) {
  return str(value).replace(/\D/g, '');
}

function verificationKind(data) {
  const raw = recordFromUnknown(data?.raw);
  const text = upper(
    data?.verificationType
    || raw?.verificationType
    || raw?.verification_type
    || data?.verification_type,
  );
  if (!text) return null;
  if (text === 'OV' || text.startsWith('ORIGINAL')) return 'OV';
  if (text === 'RV' || text.startsWith('RE')) return 'RV';
  return null;
}

function isVoidedCertificate(data) {
  if (data?.voided === true) return true;
  const raw = recordFromUnknown(data?.raw);
  return raw?.voided === true;
}

function isVoidInvoice(data) {
  return VOID_STATUSES.has(str(data?.status).toLowerCase());
}

function certificateRcIndexKeys(data) {
  const keys = new Set();
  const add = (value) => {
    const text = upper(value);
    if (text) keys.add(text);
  };
  const raw = recordFromUnknown(data?.raw);
  const nestedRc = recordFromUnknown(raw?.rc)
    || recordFromUnknown(raw?.rcOffice)
    || recordFromUnknown(raw?.regionalCenter);
  add(data?.rcCode);
  add(data?.rcId);
  add(raw?.rcId);
  add(raw?.rcCode);
  add(nestedRc?.id);
  add(nestedRc?.code);
  add(nestedRc?.rcCode);
  return [...keys];
}

function certSortKey(row) {
  return [
    str(row.issuedAt) || '9999',
    str(row.receivedAt) || '9999',
    str(row.certificateNumber),
    row.id,
  ].join('|');
}

function invoiceSortKey(invoice) {
  return [
    invoice.invoiceDate || '9999',
    str(invoice.invoiceNumber),
    invoice.invoiceId,
  ].join('|');
}

function lineMachineQty(line, catalogHsnByItemId) {
  const itemId = str(line?.itemId || line?.item_id);
  const lineHsn = hsnDigits(line?.hsn ?? line?.hsnOrSac ?? line?.hsn_or_sac);
  const catalogHsn = itemId ? hsnDigits(catalogHsnByItemId.get(itemId)) : '';
  const hsn = lineHsn || catalogHsn;
  if (!MACHINE_HSN.has(hsn)) return 0;
  const qty = Number(line?.quantity ?? 0);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return Math.round(qty);
}

function invoiceMachineQty(data, catalogHsnByItemId) {
  const lines = Array.isArray(data?.lineItems)
    ? data.lineItems
    : (Array.isArray(data?.line_items) ? data.line_items : []);
  let qty = 0;
  for (const line of lines) qty += lineMachineQty(line, catalogHsnByItemId);
  return qty;
}

async function paginateQuery(queryBase) {
  const docs = [];
  let last = null;
  for (;;) {
    let q = queryBase.limit(PAGE);
    if (last) q = queryBase.startAfter(last).limit(PAGE);
    const snap = await q.get();
    if (snap.empty) break;
    docs.push(...snap.docs);
    if (snap.size < PAGE) break;
    last = snap.docs[snap.docs.length - 1];
  }
  return docs;
}

function coalesceWrites(writes) {
  const merged = new Map();
  for (const row of writes) {
    const prev = merged.get(row.path);
    merged.set(row.path, prev ? { path: row.path, data: { ...prev.data, ...row.data } } : row);
  }
  return [...merged.values()];
}

async function commitChunks(writes) {
  const db = getFirestore();
  const unique = coalesceWrites(writes);
  let written = 0;
  for (let i = 0; i < unique.length; i += MAX_BATCH) {
    const chunk = unique.slice(i, i + MAX_BATCH);
    const batch = db.batch();
    for (const row of chunk) {
      batch.set(db.doc(row.path), row.data, { merge: true });
    }
    await batch.commit();
    written += chunk.length;
  }
  return written;
}

async function mergeInvoiceGatcLinks(path, certs) {
  const snap = await getFirestore().doc(path).get();
  const existing = Array.isArray(snap.data()?.yesgatcLinks) ? snap.data().yesgatcLinks : [];
  const map = new Map(
    existing
      .filter(row => row && row.certificateId)
      .map(row => [String(row.certificateId), row]),
  );
  for (const row of certs) {
    if (row?.certificateId) map.set(String(row.certificateId), row);
  }
  return {
    path,
    data: {
      yesgatcLinks: [...map.values()],
      yesgatcLinkedAt: FieldValue.serverTimestamp(),
    },
  };
}

async function loadCatalogHsn(itemIds) {
  const db = getFirestore();
  const map = new Map();
  const unique = [...new Set(itemIds.map(id => str(id)).filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    const refs = unique.slice(i, i + 100).map(id => db.collection('catalogProducts').doc(id));
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const hsn = hsnDigits(snap.data()?.hsn);
      if (hsn) map.set(snap.id, hsn);
    }
  }
  return map;
}

async function resolveZohoCustomerId(dealerId) {
  const id = str(dealerId);
  if (!id) return '';
  const db = getFirestore();
  const invoices = await db.collection(`zohoCustomers/${id}/invoices`).limit(1).get();
  if (!invoices.empty) return id;
  const userSnap = await db.collection('users').doc(id).get();
  const zoho = str(userSnap.data()?.zohoCustomerId);
  return zoho || id;
}

async function loadLinkedDealers() {
  const db = getFirestore();
  const [rcSnap, linkSnap] = await Promise.all([
    db.collection(YESGATC_RC_DETAILS).get(),
    db.collection(YESGATC_RC_DEALER_LINKS).get(),
  ]);
  const linksByRcId = new Map();
  for (const row of linkSnap.docs) {
    const data = row.data() || {};
    const dealerId = str(data.dealerId);
    if (!dealerId) continue;
    linksByRcId.set(row.id, {
      dealerId,
      dealerName: str(data.dealerName),
      rcCode: upper(data.rcCode),
    });
  }

  const dealers = [];
  const keyToRcIds = new Map();
  const skipped = [];
  for (const row of rcSnap.docs) {
    const data = row.data() || {};
    const code = upper(data.code);
    const link = linksByRcId.get(row.id);
    const keys = [upper(row.id), code].filter(Boolean);
    for (const key of keys) {
      const list = keyToRcIds.get(key) ?? [];
      if (!list.includes(row.id)) list.push(row.id);
      keyToRcIds.set(key, list);
    }
    if (!link) {
      skipped.push({ rcId: row.id, rcCode: code || null, rcName: str(data.name) });
      continue;
    }
    dealers.push({
      rcId: row.id,
      rcCode: code || link.rcCode || null,
      rcName: str(data.name),
      dealerId: link.dealerId,
      dealerName: link.dealerName,
    });
  }
  return { dealers, keyToRcIds, skipped };
}

async function loadDealerInvoices(customerId, minDate) {
  const db = getFirestore();
  const docs = await paginateQuery(db.collection(`zohoCustomers/${customerId}/invoices`));
  const invoices = [];
  const itemIds = [];
  for (const doc of docs) {
    const data = doc.data() || {};
    if (isVoidInvoice(data)) continue;
    const date = invoiceDateKey(data.date);
    if (date && date < minDate) continue;
    const invoiceNumber = str(data.invoiceNumber || data.zohoInvoiceNumber);
    const invoiceId = str(data.id || doc.id);
    if (!invoiceId || !invoiceNumber) continue;
    const lines = Array.isArray(data.lineItems)
      ? data.lineItems
      : (Array.isArray(data.line_items) ? data.line_items : []);
    for (const line of lines) {
      const itemId = str(line?.itemId || line?.item_id);
      if (itemId) itemIds.push(itemId);
    }
    invoices.push({
      invoiceId,
      invoiceNumber,
      invoiceDate: date || null,
      customerId,
      data,
    });
  }
  return { invoices, itemIds };
}

function firstMatchingRcId(data, keyToRcIds) {
  for (const key of certificateRcIndexKeys(data)) {
    const ids = keyToRcIds.get(key);
    if (ids?.length) return ids[0];
  }
  return '';
}

function isoFromAdmin(value) {
  if (value == null || value === '') return '';
  if (typeof value?.toDate === 'function') {
    try {
      return value.toDate().toISOString();
    } catch {
      return '';
    }
  }
  return str(value);
}

function mapCert(doc) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    data,
    certificateNumber: str(data.certificateNumber),
    serialNumber: str(data.serialNumber),
    invoiceId: str(data.invoiceId),
    invoiceNumber: str(data.invoiceNumber),
    issuedAt: isoFromAdmin(data.issuedAt),
    receivedAt: isoFromAdmin(data.receivedAt),
  };
}

async function loadCertificates() {
  const db = getFirestore();
  const docs = await paginateQuery(db.collection(YESGATC_CERTIFICATES));
  return docs.map(mapCert);
}

function assignmentWrites(cert, invoice) {
  const link = {
    invoiceId: invoice.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    invoiceCustomerId: invoice.customerId,
  };
  return {
    certWrite: {
      path: `${YESGATC_CERTIFICATES}/${cert.id}`,
      data: {
        ...invoiceFieldsFromLink(link),
        invoiceLinkSource: 'ov_qty',
      },
    },
    invoiceCert: {
      path: `zohoCustomers/${invoice.customerId}/invoices/${invoice.invoiceId}`,
      cert: {
        certificateId: cert.id,
        certificateNumber: cert.certificateNumber,
        serialNumber: cert.serialNumber,
      },
    },
  };
}

function fillInvoiceSlots(invoices, unlinkedCerts) {
  const assigned = [];
  let certIndex = 0;
  for (const invoice of invoices) {
    while (invoice.remaining > 0 && certIndex < unlinkedCerts.length) {
      const cert = unlinkedCerts[certIndex];
      certIndex += 1;
      assigned.push({ cert, invoice });
      invoice.remaining -= 1;
    }
  }
  return assigned;
}

async function slotsForDealer({ dealer, occupiedByInvoiceId, minDate, catalogCache }) {
  const customerId = await resolveZohoCustomerId(dealer.dealerId);
  if (!customerId) return { customerId: '', invoices: [], slots: 0 };
  const { invoices: rawInvoices, itemIds } = await loadDealerInvoices(customerId, minDate);
  const missing = itemIds.filter(id => !catalogCache.has(id));
  if (missing.length) {
    const extra = await loadCatalogHsn(missing);
    for (const [id, hsn] of extra) catalogCache.set(id, hsn);
  }
  const invoices = [];
  let slots = 0;
  for (const row of rawInvoices) {
    const capacity = invoiceMachineQty(row.data, catalogCache);
    if (capacity <= 0) continue;
    const occupied = occupiedByInvoiceId.get(row.invoiceId) || 0;
    const remaining = Math.max(0, capacity - occupied);
    if (remaining <= 0) continue;
    invoices.push({
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoiceNumber,
      invoiceDate: row.invoiceDate,
      customerId,
      capacity,
      occupied,
      remaining,
    });
    slots += remaining;
  }
  invoices.sort((a, b) => invoiceSortKey(a).localeCompare(invoiceSortKey(b)));
  return { customerId, invoices, slots };
}

async function writeAssignments(assigned) {
  const writes = [];
  const invoicePatches = new Map();
  for (const { cert, invoice } of assigned) {
    const { certWrite, invoiceCert } = assignmentWrites(cert, invoice);
    writes.push(certWrite);
    const list = invoicePatches.get(invoiceCert.path) || [];
    list.push(invoiceCert.cert);
    invoicePatches.set(invoiceCert.path, list);
  }
  for (const [path, certs] of invoicePatches) {
    writes.push(await mergeInvoiceGatcLinks(path, certs));
  }
  const written = writes.length ? await commitChunks(writes) : 0;
  return written;
}

/**
 * Assign unlinked OV certificates to open HSN machine slots on RC dealer invoices.
 * Disabled: a free slot is not an allotted serial.
 */
export async function linkYesGatcOvCertificatesByInvoiceQty({
  minDate = YESGATC_OV_INVOICE_MIN_DATE,
} = {}) {
  return {
    ok: true,
    assigned: 0,
    written: 0,
    skipped: 'quantity_fill_disabled',
    minDate: str(minDate) || YESGATC_OV_INVOICE_MIN_DATE,
  };
}

/** Ingest must not attach a certificate just because an invoice has an open slot. */
export async function attachOvQtyInvoiceToCertificateWrites(writes) {
  return Array.isArray(writes) ? writes : [];
}

function compactSerialKey(value) {
  return str(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function clearInvoiceFields() {
  return {
    invoiceId: null,
    invoiceNumber: null,
    invoiceDate: null,
    invoiceCustomerId: null,
    invoiceLinkedAt: null,
    invoiceLinkSource: null,
  };
}

async function certificatesForInvoice(db, invoiceId, invoiceNumber) {
  const seen = new Map();
  const queries = [];
  if (str(invoiceId)) {
    queries.push(db.collection(YESGATC_CERTIFICATES).where('invoiceId', '==', str(invoiceId)).get());
  }
  if (str(invoiceNumber)) {
    queries.push(db.collection(YESGATC_CERTIFICATES).where('invoiceNumber', '==', str(invoiceNumber)).get());
  }
  const snaps = await Promise.all(queries.map(q => q.catch(() => null)));
  for (const snap of snaps) {
    if (!snap) continue;
    for (const doc of snap.docs) {
      if (!seen.has(doc.id)) seen.set(doc.id, { id: doc.id, data: doc.data() || {} });
    }
  }
  return [...seen.values()];
}

/** Drop quantity-fill certificate links. Real allotments are left in place. */
export async function detachQuantityFillLinks({
  customerId,
  invoiceId,
  invoiceNumber,
  yesgatcLinks,
  serials,
  keepSerials,
} = {}) {
  const links = Array.isArray(yesgatcLinks) ? yesgatcLinks : [];
  const db = getFirestore();
  const certs = await certificatesForInvoice(db, invoiceId, invoiceNumber);
  const only = new Set((Array.isArray(serials) ? serials : []).map(compactSerialKey).filter(Boolean));
  const keep = new Set((Array.isArray(keepSerials) ? keepSerials : []).map(compactSerialKey).filter(Boolean));
  const toClear = certs.filter(cert => {
    if (str(cert.data?.invoiceLinkSource) !== 'ov_qty') return false;
    const key = compactSerialKey(cert.data?.serialNumber);
    if (!key || keep.has(key)) return false;
    if (only.size && !only.has(key)) return false;
    return true;
  });
  if (!toClear.length) {
    return { yesgatcLinks: links, detached: 0, changed: false };
  }
  const clearIds = new Set(toClear.map(cert => cert.id));
  const clearKeys = new Set(toClear.map(cert => compactSerialKey(cert.data?.serialNumber)).filter(Boolean));
  const remaining = links.filter(row => {
    if (!row || typeof row !== 'object') return false;
    if (clearIds.has(str(row.certificateId))) return false;
    return !clearKeys.has(compactSerialKey(row.serialNumber));
  });
  let batch = db.batch();
  let count = 0;
  const commit = async () => {
    if (!count) return;
    await batch.commit();
    batch = db.batch();
    count = 0;
  };
  for (const cert of toClear) {
    batch.set(db.collection(YESGATC_CERTIFICATES).doc(cert.id), clearInvoiceFields(), { merge: true });
    count += 1;
    const serial = str(cert.data?.serialNumber);
    const linkId = serialLinkDocId(serial);
    if (linkId) {
      batch.delete(db.collection(YESGATC_SERIAL_LINKS).doc(linkId));
      count += 1;
    }
    if (count >= 400) await commit();
  }
  const path = str(customerId) && str(invoiceId)
    ? `zohoCustomers/${str(customerId)}/invoices/${str(invoiceId)}`
    : '';
  if (path) {
    batch.set(db.doc(path), {
      yesgatcLinks: remaining,
      yesgatcLinkedAt: remaining.length ? FieldValue.serverTimestamp() : null,
    }, { merge: true });
    count += 1;
  }
  await commit();
  return { yesgatcLinks: remaining, detached: toClear.length, changed: true };
}
