import type { LogisticsPartnerId } from '../constants/logisticsPartners';
import {
  blueDartServiceForPartner,
  isBlueDartLogisticsPartnerId,
  isTrackonLogisticsPartnerId,
  logisticsPartnerLabel,
  trackonServiceForPartner,
} from '../constants/logisticsPartners';
import { invoiceTotalInclGst } from '../constants/ewayBill';
import type { CatalogProduct } from '../types/catalog';
import type { DealerInvoiceDetail, DealerInvoiceLineItem } from '../types/invoices';
import { isInvoicePaidStatus } from '../types/invoices';
import type {
  LogisticsBooking,
  ShipmentBox,
  ShipmentBoxDraft,
  ShipmentMode,
} from '../types/logistics-dispatch';
import type { LogisticsCourierRates } from '../types/logistics-courier-rates';
import {
  isCourierRatePartnerId,
  ST_COURIER_ZONE_LABELS,
} from '../types/logistics-courier-rates';
import type { StaffLogisticsSite } from '../types/staff-logistics';
import { STAFF_LOGISTICS_SITE_LABELS } from '../types/staff-logistics';
import type { InventorySite } from './salesOrderSegments';
import { fetchAdminInvoiceDetail } from './admin-invoices';
import { quoteBlueDartParcels } from './blueDartQuote';
import {
  delhiveryServiceabilityIsNsz,
  pinFromText,
  quoteDelhiveryLane,
  type DelhiveryQuoteDimension,
} from './delhiveryQuote';
import {
  fetchGatcReportForInvoice,
  type GatcReportLineItem,
} from './gatcReports';
import {
  fetchDealerInvoiceDetail,
  isFreightInvoiceLineItem,
  isStampingInvoiceLineItem,
  serialNumbersFromLineItem,
} from './invoices';
import {
  boxChargeableWeight,
  boxDimensionsLabel,
  computeVolumetricWeight,
} from './logisticsBooking';
import {
  buildInvoiceBookingBoxes,
  isDelhiveryFreightBillingModeLocked,
  resolveInvoiceFreightBillingMode,
} from './logisticsPrefill';
import { loadLogisticsCourierRates } from './logisticsCourierRates';
import { extractCityState, resolveDestinationPlace } from './shippingLabel';
import { quoteStCourierParcels, type StCourierParcel } from './stCourierCartFreight';
import { computeStCourierQuote, stCourierVolumetricKg } from './stCourierQuote';
import { inferStCourierZone, type StCourierDestination } from './stCourierZone';
import { quoteTrackonParcels } from './trackonQuote';

export type LogisticsInvoiceItemRow = {
  id: string;
  name: string;
  sku: string | null;
  quantity: number;
  rate: number;
  total: number;
  imageUrl: string | null;
  description: string | null;
  serialNumbers: string[];
  /** true / false when known from GATC report; null when unknown. */
  hasStamping: boolean | null;
  stampingLabel: string | null;
  isFreight: boolean;
  isStampingFee: boolean;
};

export type LogisticsFreightBoxCalc = {
  index: number;
  label: string;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  dimensionsLabel: string;
  actualKg: number;
  volumetricKg: number;
  chargeableKg: number;
};

export type LogisticsFreightCalcDetails = {
  partnerLabel: string;
  shipmentMode: ShipmentMode;
  boxCount: number;
  shipFromLabel: string;
  zoneLabel: string | null;
  destinationLabel: string | null;
  boxes: LogisticsFreightBoxCalc[];
  totalActualKg: number;
  totalVolumetricKg: number;
  totalChargeableKg: number;
  volumetricDivisor: number | null;
  boxPerKgInr: number | null;
  envelopeFixedInr: number | null;
  fuelSurchargePercent: number | null;
  freightInr: number | null;
  fuelSurchargeInr: number | null;
  totalInr: number | null;
};

export type LogisticsFreightCompare = {
  invoiceId: string | null;
  invoiceNumber: string | null;
  /** Linked invoice status when known (e.g. paid). */
  invoiceStatus: string | null;
  /**
   * True when linked invoice is paid — BTC/FOD must not change.
   */
  billingModeLocked: boolean;
  /** Linked invoice grand total incl. GST (for e-way bill threshold). */
  invoiceTotalInclGst: number | null;
  /** Zoho KAM / salesperson on the linked invoice (when known). */
  salespersonName: string | null;
  items: LogisticsInvoiceItemRow[];
  /** Freight billed on linked invoice(s) — sum of freight lines across clubbed invoices. */
  paidFreightInr: number | null;
  /** Rate-card estimate from booked boxes / weights. */
  actualFreightInr: number | null;
  /** actual − paid (positive = under-billed vs courier cost). Null for FOD. */
  differenceInr: number | null;
  /** Delhivery FOD — consignee pays freight; skip Diff / under-billed. */
  isFod: boolean;
  freightBillingMode: 'fod' | 'btc' | null;
  actualNote: string | null;
  chargeableKg: number | null;
  calc: LogisticsFreightCalcDetails | null;
};

function lineAmount(line: Pick<DealerInvoiceLineItem, 'total' | 'rate' | 'quantity'>): number {
  if (typeof line.total === 'number' && Number.isFinite(line.total)) return line.total;
  const rate = Number(line.rate) || 0;
  const qty = Number(line.quantity) || 0;
  return rate * qty;
}

export function sumPaidFreightInr(
  lineItems: ReadonlyArray<Pick<DealerInvoiceLineItem, 'name' | 'sku' | 'hsn' | 'itemId' | 'id' | 'total' | 'rate' | 'quantity'>>,
): number {
  return lineItems.reduce((sum, line) => (
    isFreightInvoiceLineItem(line) ? sum + lineAmount(line) : sum
  ), 0);
}

/**
 * Freight billed on the invoice. After a local partner switch this stays the
 * original billed amount (invoice lines / Zoho never change).
 */
export function paidFreightInrForInvoice(
  invoice: Pick<DealerInvoiceDetail, 'lineItems' | 'yesOneFreightPartner'>,
): number {
  const frozen = Number(invoice.yesOneFreightPartner?.paidFreightInr);
  if (Number.isFinite(frozen) && frozen >= 0) return Math.round(frozen * 100) / 100;
  return Math.round(sumPaidFreightInr(invoice.lineItems ?? []) * 100) / 100;
}

/** All invoice ids on a booking (clubbed LRs include every linked invoice). */
export function linkedInvoiceIdsForBooking(booking: Pick<
  LogisticsBooking,
  'invoiceId' | 'invoiceIds' | 'invoices'
>): string[] {
  const ids = [
    ...(Array.isArray(booking.invoiceIds) ? booking.invoiceIds : []),
    ...(Array.isArray(booking.invoices) ? booking.invoices.map(row => row.invoiceId) : []),
    booking.invoiceId,
  ]
    .map(id => String(id ?? '').trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

export function sumPaidFreightAcrossInvoices(
  invoices: ReadonlyArray<Pick<DealerInvoiceDetail, 'lineItems' | 'yesOneFreightPartner'>>,
): number {
  return invoices.reduce((sum, invoice) => sum + paidFreightInrForInvoice(invoice), 0);
}

function normKey(value: string | null | undefined): string {
  return String(value ?? '').trim().toLowerCase();
}

function matchGatcLine(
  line: DealerInvoiceLineItem,
  gatcLines: readonly GatcReportLineItem[],
  used: Set<number>,
): GatcReportLineItem | null {
  const itemId = normKey(line.itemId);
  const sku = normKey(line.sku);
  const name = normKey(line.name);
  const qty = Math.max(0, Math.floor(Number(line.quantity) || 0));

  const tryMatch = (predicate: (gatc: GatcReportLineItem, index: number) => boolean) => {
    for (let i = 0; i < gatcLines.length; i += 1) {
      if (used.has(i)) continue;
      const gatc = gatcLines[i]!;
      if (!predicate(gatc, i)) continue;
      used.add(i);
      return gatc;
    }
    return null;
  };

  return (
    (itemId
      ? tryMatch(gatc => normKey(gatc.itemId) === itemId || normKey(gatc.productId) === itemId)
      : null)
    || (sku ? tryMatch(gatc => normKey(gatc.sku) === sku && (!qty || gatc.qty === qty)) : null)
    || (sku ? tryMatch(gatc => normKey(gatc.sku) === sku) : null)
    || (name ? tryMatch(gatc => normKey(gatc.name) === name && (!qty || gatc.qty === qty)) : null)
    || (name ? tryMatch(gatc => normKey(gatc.name) === name) : null)
  );
}

function stampingFromDescription(description: string | null | undefined): {
  hasStamping: boolean | null;
  stampingLabel: string | null;
} {
  const text = String(description ?? '').toLowerCase();
  if (!text) return { hasStamping: null, stampingLabel: null };
  if (/\bwithout\s+stamping\b|\bno\s+stamping\b|\bunstamped\b/.test(text)) {
    return { hasStamping: false, stampingLabel: 'Without stamping' };
  }
  if (/\bwith\s+stamping\b|\bstamped\b|\bstamping\s*\(/.test(text)) {
    return { hasStamping: true, stampingLabel: 'With stamping' };
  }
  return { hasStamping: null, stampingLabel: null };
}

function stampingLabelFromGatc(
  gatc: GatcReportLineItem | null,
  description: string | null | undefined,
): {
  hasStamping: boolean | null;
  stampingLabel: string | null;
} {
  if (gatc) {
    if (gatc.hasStamping) {
      const range = gatc.gatcStampingRange?.trim();
      return {
        hasStamping: true,
        stampingLabel: range ? `With stamping (${range})` : 'With stamping',
      };
    }
    return { hasStamping: false, stampingLabel: 'Without stamping' };
  }
  return stampingFromDescription(description);
}

export function invoiceItemsForLogistics(
  lineItems: readonly DealerInvoiceLineItem[],
  gatcLines: readonly GatcReportLineItem[] = [],
): LogisticsInvoiceItemRow[] {
  const used = new Set<number>();
  return lineItems.map(line => {
    const isFreight = isFreightInvoiceLineItem(line);
    const isStampingFee = !isFreight && isStampingInvoiceLineItem(line);
    const gatc = (!isFreight && !isStampingFee)
      ? matchGatcLine(line, gatcLines, used)
      : null;
    const stamping = isStampingFee
      ? { hasStamping: true as boolean | null, stampingLabel: 'Stamping fee' }
      : stampingLabelFromGatc(gatc, line.description);

    return {
      id: line.id,
      name: line.name,
      sku: line.sku,
      quantity: line.quantity,
      rate: line.rate,
      total: lineAmount(line),
      imageUrl: line.imageUrl?.trim() || null,
      description: line.description?.trim() || null,
      serialNumbers: serialNumbersFromLineItem(line),
      hasStamping: stamping.hasStamping,
      stampingLabel: stamping.stampingLabel,
      isFreight,
      isStampingFee,
    };
  });
}

export function destinationFromLogisticsBooking(
  booking: Pick<LogisticsBooking, 'deliveryAddress' | 'dealer'>,
): StCourierDestination {
  const address = (
    booking.deliveryAddress
    || booking.dealer.shippingAddress
    || booking.dealer.billingAddress
    || ''
  ).trim();
  const cityState = extractCityState(address);
  let city: string | null = booking.dealer.destinationCity?.trim() || null;
  let state: string | null = null;
  if (cityState) {
    const [left, right] = cityState.split(',').map(part => part.trim());
    if (left) city = city || left;
    if (right) state = right;
  }
  const pinMatch = address.match(/\b(\d{6})\b/);
  // Fall back to full address text so zone inference can match state names inside it.
  if (!state) state = address || city;
  return {
    state,
    city,
    zip: pinMatch?.[1] ?? null,
  };
}

function bookingParcels(booking: LogisticsBooking): StCourierParcel[] {
  const boxes = booking.boxes.length
    ? booking.boxes
    : [{
      id: 'box-fallback',
      lengthCm: null,
      widthCm: null,
      heightCm: null,
      weightKg: booking.actualWeightKg || 0,
      volumetricWeightKg: booking.volumetricWeightKg || 0,
      photos: [],
    }];

  return boxes.map((box, index) => ({
    productId: box.id || `box-${index}`,
    sku: null,
    name: `Box ${index + 1}`,
    kind: 'single_box' as const,
    quantityUnits: 1,
    actualKg: Number(box.weightKg) || 0,
    dims: {
      lengthCm: box.lengthCm,
      widthCm: box.widthCm,
      heightCm: box.heightCm,
    },
  }));
}

function originSite(booking: LogisticsBooking): InventorySite {
  return booking.shipFromSite === 'head_office' ? 'head_office' : 'cochin';
}

function buildBookingBoxCalcs(
  booking: LogisticsBooking,
  volumetricDivisor: number | null,
): LogisticsFreightBoxCalc[] {
  const isEnvelope = booking.shipmentMode === 'envelope';
  const boxes = booking.boxes.length
    ? booking.boxes
    : [{
      id: 'box-fallback',
      lengthCm: null as number | null,
      widthCm: null as number | null,
      heightCm: null as number | null,
      weightKg: booking.actualWeightKg || 0,
      volumetricWeightKg: booking.volumetricWeightKg || 0,
      photos: [],
    }];

  return boxes.map((box, index) => {
    const actualKg = Number(box.weightKg) || 0;
    const volumetricKg = isEnvelope
      ? 0
      : (volumetricDivisor != null && volumetricDivisor > 0
        ? stCourierVolumetricKg({
          lengthCm: box.lengthCm,
          widthCm: box.widthCm,
          heightCm: box.heightCm,
        }, volumetricDivisor)
        : (Number(box.volumetricWeightKg) || computeVolumetricWeight(
          box.lengthCm,
          box.widthCm,
          box.heightCm,
          booking.partnerId,
        )));
    const chargeableKg = isEnvelope
      ? 0
      : boxChargeableWeight(
        { weightKg: actualKg, volumetricWeightKg: volumetricKg },
        booking.partnerId,
      );
    return {
      index: index + 1,
      label: isEnvelope ? 'Envelope' : `Box ${index + 1}`,
      lengthCm: box.lengthCm,
      widthCm: box.widthCm,
      heightCm: box.heightCm,
      dimensionsLabel: isEnvelope ? 'Envelope' : boxDimensionsLabel(box),
      actualKg,
      volumetricKg,
      chargeableKg,
    };
  });
}

function emptyCalcBase(booking: LogisticsBooking): Omit<
  LogisticsFreightCalcDetails,
  | 'boxes'
  | 'totalActualKg'
  | 'totalVolumetricKg'
  | 'totalChargeableKg'
  | 'volumetricDivisor'
  | 'boxPerKgInr'
  | 'envelopeFixedInr'
  | 'fuelSurchargePercent'
  | 'freightInr'
  | 'fuelSurchargeInr'
  | 'totalInr'
  | 'zoneLabel'
> & { zoneLabel: string | null } {
  const destination = destinationFromLogisticsBooking(booking);
  const zone = inferStCourierZone(destination);
  return {
    partnerLabel: logisticsPartnerLabel(booking.partnerId),
    shipmentMode: booking.shipmentMode,
    boxCount: Math.max(1, booking.numberOfBoxes || booking.boxes.length || 1),
    shipFromLabel: STAFF_LOGISTICS_SITE_LABELS[booking.shipFromSite] || booking.shipFromSite,
    zoneLabel: zone ? ST_COURIER_ZONE_LABELS[zone] : null,
    destinationLabel: resolveDestinationPlace(booking.dealer, booking.deliveryAddress),
  };
}

function finalizeCalc(
  base: ReturnType<typeof emptyCalcBase>,
  boxes: LogisticsFreightBoxCalc[],
  extras: Partial<LogisticsFreightCalcDetails>,
): LogisticsFreightCalcDetails {
  return {
    ...base,
    boxes,
    totalActualKg: extras.totalActualKg
      ?? boxes.reduce((sum, box) => sum + box.actualKg, 0),
    totalVolumetricKg: extras.totalVolumetricKg
      ?? boxes.reduce((sum, box) => sum + box.volumetricKg, 0),
    totalChargeableKg: extras.totalChargeableKg
      ?? boxes.reduce((sum, box) => sum + box.chargeableKg, 0),
    volumetricDivisor: extras.volumetricDivisor ?? null,
    boxPerKgInr: extras.boxPerKgInr ?? null,
    envelopeFixedInr: extras.envelopeFixedInr ?? null,
    fuelSurchargePercent: extras.fuelSurchargePercent ?? null,
    freightInr: extras.freightInr ?? null,
    fuelSurchargeInr: extras.fuelSurchargeInr ?? null,
    totalInr: extras.totalInr ?? null,
    zoneLabel: extras.zoneLabel ?? base.zoneLabel,
  };
}

/**
 * Quote courier cost from the booking’s boxes/weights and current rate cards.
 */
export function quoteActualFreightFromBooking(
  booking: LogisticsBooking,
  rates: LogisticsCourierRates,
): {
  totalInr: number | null;
  chargeableKg: number | null;
  note: string | null;
  calc: LogisticsFreightCalcDetails;
} {
  const partnerId = booking.partnerId;
  const base = emptyCalcBase(booking);
  const destination = destinationFromLogisticsBooking(booking);
  const zone = inferStCourierZone(destination);
  const site = originSite(booking);
  const parcels = bookingParcels(booking);

  if (partnerId === 'personal_collection') {
    const boxes = buildBookingBoxCalcs(booking, null);
    return {
      totalInr: 0,
      chargeableKg: 0,
      note: 'Personal collection — no courier freight',
      calc: finalizeCalc(base, boxes, { totalInr: 0 }),
    };
  }

  if (isBlueDartLogisticsPartnerId(partnerId)) {
    const service = blueDartServiceForPartner(partnerId);
    const divisor = service
      ? (service === 'domestic_priority'
        ? rates.bluedart.domestic_priority.volumetricDivisor
        : rates.bluedart[service].volumetricDivisor)
      : null;
    const boxes = buildBookingBoxCalcs(booking, divisor);
    if (!service) {
      return {
        totalInr: null,
        chargeableKg: null,
        note: 'Blue Dart service unavailable',
        calc: finalizeCalc(base, boxes, { volumetricDivisor: divisor }),
      };
    }
    const quoted = quoteBlueDartParcels({
      config: rates.bluedart,
      service,
      destState: destination.state,
      pin: null,
      parcels: parcels.map(p => ({
        actualKg: p.actualKg,
        dims: {
          lengthCm: Number(p.dims.lengthCm) || 0,
          widthCm: Number(p.dims.widthCm) || 0,
          heightCm: Number(p.dims.heightCm) || 0,
        },
      })),
      invoiceValueInr: 0,
    });
    if (quoted.notServiceable) {
      return {
        totalInr: null,
        chargeableKg: null,
        note: quoted.notServiceableReason || 'Not serviceable',
        calc: finalizeCalc(base, boxes, {
          volumetricDivisor: divisor,
          zoneLabel: quoted.zoneLabel || base.zoneLabel,
        }),
      };
    }
    if (quoted.rateMissing) {
      return {
        totalInr: null,
        chargeableKg: quoted.chargeableKg,
        note: 'Rate card missing for Blue Dart',
        calc: finalizeCalc(base, boxes, {
          volumetricDivisor: divisor,
          zoneLabel: quoted.zoneLabel || base.zoneLabel,
          totalChargeableKg: quoted.chargeableKg,
        }),
      };
    }
    return {
      totalInr: quoted.totalInr,
      chargeableKg: quoted.chargeableKg,
      note: null,
      calc: finalizeCalc(base, boxes, {
        volumetricDivisor: divisor,
        zoneLabel: quoted.zoneLabel || base.zoneLabel,
        freightInr: quoted.baseFreightInr,
        fuelSurchargeInr: quoted.fuelSurchargeInr,
        totalInr: quoted.totalInr,
        totalChargeableKg: quoted.chargeableKg,
      }),
    };
  }

  if (isTrackonLogisticsPartnerId(partnerId)) {
    const service = trackonServiceForPartner(partnerId);
    const divisor = rates.trackon.shared.volumetricDivisor || 5000;
    const boxes = buildBookingBoxCalcs(booking, divisor);
    if (!service) {
      return {
        totalInr: null,
        chargeableKg: null,
        note: 'Trackon service unavailable',
        calc: finalizeCalc(base, boxes, { volumetricDivisor: divisor }),
      };
    }
    const quoted = quoteTrackonParcels({
      config: rates.trackon,
      service,
      destination,
      parcels: parcels.map(p => ({
        actualKg: p.actualKg,
        dims: {
          lengthCm: Number(p.dims.lengthCm) || 0,
          widthCm: Number(p.dims.widthCm) || 0,
          heightCm: Number(p.dims.heightCm) || 0,
        },
      })),
    });
    if (quoted.notServiceable) {
      return {
        totalInr: null,
        chargeableKg: null,
        note: 'Trackon not serviceable for destination',
        calc: finalizeCalc(base, boxes, { volumetricDivisor: divisor }),
      };
    }
    if (quoted.rateMissing) {
      return {
        totalInr: null,
        chargeableKg: quoted.chargeableKg,
        note: 'Rate card missing for Trackon',
        calc: finalizeCalc(base, boxes, {
          volumetricDivisor: divisor,
          totalChargeableKg: quoted.chargeableKg,
        }),
      };
    }
    return {
      totalInr: quoted.totalInr,
      chargeableKg: quoted.chargeableKg,
      note: null,
      calc: finalizeCalc(base, boxes, {
        volumetricDivisor: divisor,
        freightInr: quoted.freightInr,
        fuelSurchargeInr: quoted.fuelSurchargeInr,
        totalInr: quoted.totalInr,
        totalChargeableKg: quoted.chargeableKg,
      }),
    };
  }

  if (!isCourierRatePartnerId(partnerId)) {
    const boxes = buildBookingBoxCalcs(booking, null);
    return {
      totalInr: null,
      chargeableKg: null,
      note: 'No rate card for this courier',
      calc: finalizeCalc(base, boxes, {}),
    };
  }

  if (!zone) {
    const boxes = buildBookingBoxCalcs(booking, null);
    return {
      totalInr: null,
      chargeableKg: null,
      note: 'Could not infer destination zone',
      calc: finalizeCalc(base, boxes, {}),
    };
  }

  const originRates = partnerId === 'st_courier'
    ? rates.st_courier[site]
    : partnerId === 'delhivery'
      ? rates.delhivery
      : null;
  if (!originRates) {
    const boxes = buildBookingBoxCalcs(booking, null);
    return {
      totalInr: null,
      chargeableKg: null,
      note: 'Rate card missing',
      calc: finalizeCalc(base, boxes, {}),
    };
  }

  const divisor = originRates.volumetricDivisor > 0 ? originRates.volumetricDivisor : 5000;
  const fuelPct = Number(originRates.fuelSurchargePercent) || 0;

  if (booking.shipmentMode === 'envelope') {
    const boxes = buildBookingBoxCalcs(booking, divisor);
    const quoted = computeStCourierQuote({
      mode: 'envelope',
      zone,
      rates: originRates,
      actualKg: booking.actualWeightKg || 0,
    });
    const fixed = originRates.zones[zone]?.envelopeFixedInr || 0;
    if (!(fixed > 0) && !(quoted.totalInr > 0)) {
      return {
        totalInr: null,
        chargeableKg: 0,
        note: 'Envelope rate missing for zone',
        calc: finalizeCalc(base, boxes, {
          volumetricDivisor: divisor,
          envelopeFixedInr: fixed,
          fuelSurchargePercent: fuelPct,
        }),
      };
    }
    return {
      totalInr: quoted.totalInr,
      chargeableKg: 0,
      note: null,
      calc: finalizeCalc(base, boxes, {
        volumetricDivisor: divisor,
        envelopeFixedInr: quoted.envelopeFixedInr,
        fuelSurchargePercent: fuelPct,
        freightInr: quoted.freightInr,
        fuelSurchargeInr: quoted.fuelSurchargeInr,
        totalInr: quoted.totalInr,
      }),
    };
  }

  if (!parcels.length) {
    const boxes = buildBookingBoxCalcs(booking, divisor);
    return {
      totalInr: null,
      chargeableKg: null,
      note: 'No boxes to quote',
      calc: finalizeCalc(base, boxes, { volumetricDivisor: divisor }),
    };
  }

  const quoted = quoteStCourierParcels({
    zone,
    rates: originRates,
    parcels,
  });
  const boxes = buildBookingBoxCalcs(booking, divisor).map((box, index) => ({
    ...box,
    chargeableKg: quoted.perParcelChargeableKg[index] ?? box.chargeableKg,
    volumetricKg: stCourierVolumetricKg({
      lengthCm: box.lengthCm,
      widthCm: box.widthCm,
      heightCm: box.heightCm,
    }, divisor) || box.volumetricKg,
  }));

  if (quoted.rateMissing) {
    return {
      totalInr: null,
      chargeableKg: quoted.chargeableKg,
      note: 'Per-kg rate missing for zone',
      calc: finalizeCalc(base, boxes, {
        volumetricDivisor: divisor,
        boxPerKgInr: quoted.quote.boxPerKgInr,
        fuelSurchargePercent: fuelPct,
        totalChargeableKg: quoted.chargeableKg,
      }),
    };
  }

  return {
    totalInr: quoted.quote.totalInr,
    chargeableKg: quoted.chargeableKg,
    note: null,
    calc: finalizeCalc(base, boxes, {
      volumetricDivisor: divisor,
      boxPerKgInr: quoted.quote.boxPerKgInr,
      fuelSurchargePercent: fuelPct,
      freightInr: quoted.quote.freightInr,
      fuelSurchargeInr: quoted.quote.fuelSurchargeInr,
      totalInr: quoted.quote.totalInr,
      totalChargeableKg: quoted.chargeableKg,
      totalActualKg: quoted.actualKg,
      totalVolumetricKg: quoted.volumetricKg,
    }),
  };
}

function shipmentBoxesFromDrafts(drafts: ShipmentBoxDraft[]): ShipmentBox[] {
  return drafts.map((draft, index) => {
    const lengthCm = Number(draft.lengthCm);
    const widthCm = Number(draft.widthCm);
    const heightCm = Number(draft.heightCm);
    const weightKg = Number(draft.weightKg);
    return {
      id: draft.id || `box-${index + 1}`,
      lengthCm: Number.isFinite(lengthCm) && lengthCm > 0 ? lengthCm : null,
      widthCm: Number.isFinite(widthCm) && widthCm > 0 ? widthCm : null,
      heightCm: Number.isFinite(heightCm) && heightCm > 0 ? heightCm : null,
      weightKg: Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0,
      volumetricWeightKg: 0,
      photos: [],
    };
  });
}

function bookingStubForInvoiceQuote(input: {
  partnerId: LogisticsPartnerId;
  invoice: Pick<DealerInvoiceDetail, 'id' | 'invoiceNumber' | 'customerName' | 'shippingAddress' | 'billingAddress' | 'total'>;
  boxes: ShipmentBox[];
  shipFromSite: StaffLogisticsSite;
}): LogisticsBooking {
  const { partnerId, invoice, boxes, shipFromSite } = input;
  const deliveryAddress = invoice.shippingAddress?.trim() || invoice.billingAddress?.trim() || '';
  const actualWeightKg = boxes.reduce((sum, box) => sum + (Number(box.weightKg) || 0), 0);
  return {
    id: 'invoice-freight-quote',
    orderRef: invoice.invoiceNumber || invoice.id || '',
    source: 'invoice',
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber ?? null,
    invoiceValueInr: Number(invoice.total) || null,
    supportRequestId: null,
    supportRequestNumber: null,
    partnerId,
    consignmentNo: '',
    trackingNo: '',
    branch: '',
    serviceType: '',
    bookingDate: '',
    dealer: {
      zohoCustomerId: '',
      dealerId: '',
      name: invoice.customerName || '',
      code: '',
      contactPerson: '',
      mobile: '',
      shippingAddress: invoice.shippingAddress || '',
      billingAddress: invoice.billingAddress || '',
    },
    deliveryAddressKind: 'shipping',
    deliveryAddress,
    shipFromSite,
    shipFromAddress: '',
    shipmentMode: 'box',
    boxes,
    numberOfBoxes: boxes.length,
    actualWeightKg,
    volumetricWeightKg: 0,
    finalPackagePhoto: null,
    finalPackagePhotoStoragePath: null,
    labelGenerated: false,
    courierSlipGenerated: false,
    shippingLabelGenerated: false,
    status: 'label_generated',
    createdAt: '',
    updatedAt: '',
    createdByUid: '',
    createdByName: '',
  };
}

/**
 * Rate-card actual for a partner using catalog carton sizes on the invoice.
 * Used to preview Paid vs Actual before booking after a local courier switch.
 */
export function quoteActualFreightForInvoicePartner(input: {
  invoice: DealerInvoiceDetail;
  partnerId: LogisticsPartnerId;
  rates: LogisticsCourierRates;
  productsById: Map<string, CatalogProduct>;
  shipFromSite: StaffLogisticsSite;
}): {
  totalInr: number | null;
  chargeableKg: number | null;
  note: string | null;
  calc: LogisticsFreightCalcDetails;
} {
  const boxes = shipmentBoxesFromDrafts(
    buildInvoiceBookingBoxes(input.invoice, input.productsById),
  );
  if (!boxes.length) {
    const booking = bookingStubForInvoiceQuote({
      partnerId: input.partnerId,
      invoice: input.invoice,
      boxes: [],
      shipFromSite: input.shipFromSite,
    });
    const quoted = quoteActualFreightFromBooking(booking, input.rates);
    return {
      ...quoted,
      totalInr: null,
      note: quoted.note || 'Add package sizes to estimate actual freight',
    };
  }
  return quoteActualFreightFromBooking(
    bookingStubForInvoiceQuote({
      partnerId: input.partnerId,
      invoice: input.invoice,
      boxes,
      shipFromSite: input.shipFromSite,
    }),
    input.rates,
  );
}

function delhiveryQuoteDimensionsFromBoxes(
  boxes: ReadonlyArray<Pick<ShipmentBox, 'lengthCm' | 'widthCm' | 'heightCm'>>,
): DelhiveryQuoteDimension[] {
  const byKey = new Map<string, DelhiveryQuoteDimension>();
  for (const box of boxes) {
    const length = Math.round(Number(box.lengthCm) || 0);
    const width = Math.round(Number(box.widthCm) || 0);
    const height = Math.round(Number(box.heightCm) || 0);
    if (!(length > 0 && width > 0 && height > 0)) continue;
    const key = `${length}x${width}x${height}`;
    const prev = byKey.get(key);
    byKey.set(key, {
      box_count: (prev?.box_count || 0) + 1,
      length_cm: length,
      width_cm: width,
      height_cm: height,
    });
  }
  return [...byKey.values()];
}

/**
 * Live Delhivery B2B estimate for the invoice expander.
 * Rate-card Delhivery is unused — Est. must come from the lane API.
 */
export async function quoteLiveDelhiveryFreightForInvoice(input: {
  invoice: DealerInvoiceDetail;
  productsById: Map<string, CatalogProduct>;
  originAddress?: string | null;
}): Promise<{
  totalInr: number | null;
  chargeableKg: number | null;
  note: string | null;
}> {
  const destPin = pinFromText(
    input.invoice.shippingAddress || input.invoice.billingAddress,
  );
  const originPin = pinFromText(input.originAddress);
  if (destPin.length !== 6) {
    return {
      totalInr: null,
      chargeableKg: null,
      note: 'Destination PIN missing for Delhivery estimate',
    };
  }
  if (originPin.length !== 6) {
    return {
      totalInr: null,
      chargeableKg: null,
      note: 'Origin PIN missing for Delhivery estimate',
    };
  }
  const boxes = shipmentBoxesFromDrafts(
    buildInvoiceBookingBoxes(input.invoice, input.productsById),
  );
  const weightKg = boxes.reduce((sum, box) => sum + (Number(box.weightKg) || 0), 0);
  const weightG = weightKg > 0 ? Math.max(1, Math.round(weightKg * 1000)) : 5000;
  const dimensions = delhiveryQuoteDimensionsFromBoxes(boxes);
  const invAmount = Number(input.invoice.total);
  const freightBillingMode = resolveInvoiceFreightBillingMode(input.invoice) || 'btc';
  try {
    const quote = await quoteDelhiveryLane({
      originPin,
      destinationPin: destPin,
      weightG,
      invAmount: Number.isFinite(invAmount) && invAmount > 0
        ? Math.round(invAmount)
        : 1000,
      dimensions: dimensions.length ? dimensions : undefined,
      freightBillingMode,
      includeEstimate: true,
    });
    if (delhiveryServiceabilityIsNsz(quote.serviceability)) {
      return {
        totalInr: null,
        chargeableKg: weightKg || null,
        note: quote.serviceability.error || 'Delhivery not serviceable for this PIN',
      };
    }
    const preTax = quote.estimate.preTaxInr ?? quote.estimate.totalInr;
    if (quote.estimate.ok && preTax != null && Number.isFinite(preTax) && preTax > 0) {
      return {
        totalInr: Math.round(preTax * 100) / 100,
        chargeableKg: quote.estimate.chargedWeightKg ?? (weightKg || null),
        note: null,
      };
    }
    return {
      totalInr: null,
      chargeableKg: weightKg || null,
      note: quote.estimate.error || 'Delhivery estimate unavailable',
    };
  } catch (err) {
    return {
      totalInr: null,
      chargeableKg: null,
      note: err instanceof Error ? err.message : 'Could not quote Delhivery',
    };
  }
}

function freightBillingModeFromInvoices(
  invoices: ReadonlyArray<Pick<DealerInvoiceDetail, 'lineItems'>>,
): 'fod' | 'btc' | null {
  if (invoices.some(invoice => resolveInvoiceFreightBillingMode(invoice) === 'btc')) return 'btc';
  if (invoices.some(invoice => resolveInvoiceFreightBillingMode(invoice) === 'fod')) return 'fod';
  return null;
}

export function buildLogisticsFreightCompare(input: {
  booking: LogisticsBooking;
  invoice: DealerInvoiceDetail | null;
  invoices?: readonly DealerInvoiceDetail[] | null;
  rates: LogisticsCourierRates | null;
  gatcLines?: readonly GatcReportLineItem[] | null;
  gatcLinesByInvoiceId?: ReadonlyMap<string, readonly GatcReportLineItem[]>;
}): LogisticsFreightCompare {
  const { booking, invoice, rates } = input;
  const allInvoices = (input.invoices?.length
    ? [...input.invoices]
    : (invoice ? [invoice] : [])
  );
  if (invoice && !allInvoices.some(row => row.id === invoice.id)) {
    allInvoices.unshift(invoice);
  }
  const items = allInvoices.flatMap((row) => {
    const gatc = input.gatcLinesByInvoiceId?.get(row.id)
      ?? (invoice && row.id === invoice.id ? (input.gatcLines ?? []) : []);
    return invoiceItemsForLogistics(row.lineItems ?? [], gatc).map(item => ({
      ...item,
      id: `${row.id}:${item.id}`,
    }));
  });
  const paidFreightInr = allInvoices.length
    ? sumPaidFreightAcrossInvoices(allInvoices)
    : null;

  let actualFreightInr: number | null = null;
  let chargeableKg: number | null = null;
  let actualNote: string | null = null;
  let calc: LogisticsFreightCalcDetails | null = null;

  if (!rates) {
    actualNote = 'Rate cards not loaded';
    calc = finalizeCalc(
      emptyCalcBase(booking),
      buildBookingBoxCalcs(booking, null),
      {},
    );
  } else {
    const quoted = quoteActualFreightFromBooking(booking, rates);
    actualFreightInr = quoted.totalInr;
    chargeableKg = quoted.chargeableKg;
    actualNote = quoted.note;
    calc = quoted.calc;
  }

  // Prefer Delhivery freight-breakup API once weight is captured (excl. GST).
  const apiFreight = booking.courierFreight;
  const apiFreightExclGst = (() => {
    if (booking.partnerId !== 'delhivery' || !apiFreight?.ok) return null;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const preTax = apiFreight.breakup?.preTaxFreight;
    if (typeof preTax === 'number' && Number.isFinite(preTax)) return round2(preTax);
    if (
      typeof apiFreight.totalInr === 'number'
      && Number.isFinite(apiFreight.totalInr)
      && typeof apiFreight.breakup?.gst === 'number'
      && Number.isFinite(apiFreight.breakup.gst)
    ) {
      return round2(apiFreight.totalInr - apiFreight.breakup.gst);
    }
    return typeof apiFreight.totalInr === 'number' && Number.isFinite(apiFreight.totalInr)
      ? round2(apiFreight.totalInr)
      : null;
  })();
  if (apiFreightExclGst != null) {
    actualFreightInr = apiFreightExclGst;
    if (typeof apiFreight?.chargedWeightKg === 'number') {
      chargeableKg = apiFreight.chargedWeightKg;
    }
    actualNote = 'Delhivery freight charges excl. GST (after weight captured)';
    if (calc) {
      calc = {
        ...calc,
        totalInr: apiFreightExclGst,
        totalChargeableKg: apiFreight?.chargedWeightKg ?? calc.totalChargeableKg,
        freightInr: apiFreight?.breakup?.baseFreightCharge ?? calc.freightInr,
        fuelSurchargeInr: apiFreight?.breakup?.fuelSurcharge ?? calc.fuelSurchargeInr,
      };
    }
  } else if (
    booking.partnerId === 'delhivery'
    && apiFreight
    && !apiFreight.ok
    && apiFreight.error
  ) {
    actualNote = actualNote || `Delhivery freight: ${apiFreight.error}`;
  }

  const invoiceDerivedMode = (
    allInvoices.length
    && booking.invoiceId?.trim()
    && booking.partnerId === 'delhivery'
      ? (freightBillingModeFromInvoices(allInvoices) || 'btc')
      : null
  );
  const freightBillingMode = invoiceDerivedMode ?? (
    booking.freightBillingMode === 'fod' || booking.freightBillingMode === 'btc'
      ? booking.freightBillingMode
      : (booking.courierFreight?.billingMode === 'fod' || booking.courierFreight?.billingMode === 'btc'
        ? booking.courierFreight.billingMode
        : null)
  );
  const isFod = freightBillingMode === 'fod';
  const differenceInr = (
    !isFod
    && paidFreightInr != null
    && actualFreightInr != null
      ? actualFreightInr - paidFreightInr
      : null
  );

  const invoiceStatus = invoice?.status != null ? String(invoice.status) : (
    allInvoices[0]?.status != null ? String(allInvoices[0].status) : null
  );
  const billingModeLocked = booking.partnerId === 'delhivery'
    && (
      isDelhiveryFreightBillingModeLocked(booking)
      || isInvoicePaidStatus(invoiceStatus)
      || allInvoices.some(row => isInvoicePaidStatus(row.status))
    );
  const clubbedInvoiceTotal = allInvoices.reduce((sum, row) => {
    const total = invoiceTotalInclGst(row);
    return sum + (Number.isFinite(total) ? Number(total) : 0);
  }, 0);
  const bookingInvoiceTotal = Number(booking.invoiceValueInr);

  return {
    invoiceId: invoice?.id ?? booking.invoiceId,
    invoiceNumber: invoice?.invoiceNumber ?? booking.invoiceNumber,
    invoiceStatus,
    billingModeLocked,
    invoiceTotalInclGst: clubbedInvoiceTotal > 0
      ? clubbedInvoiceTotal
      : (Number.isFinite(bookingInvoiceTotal) && bookingInvoiceTotal > 0 ? bookingInvoiceTotal : null),
    salespersonName: invoice?.salespersonName?.trim() || null,
    items,
    paidFreightInr,
    actualFreightInr,
    differenceInr,
    isFod,
    freightBillingMode,
    actualNote: isFod
      ? (actualNote ? `${actualNote} · FOD (consignee pays freight)` : 'FOD — consignee pays freight')
      : actualNote,
    chargeableKg,
    calc,
  };
}

async function fetchInvoiceDetailById(
  invoiceId: string,
  customerId: string,
  isOps: boolean,
): Promise<DealerInvoiceDetail | null> {
  const id = invoiceId.trim();
  if (!id) return null;
  try {
    if (isOps && customerId) {
      return await fetchAdminInvoiceDetail(customerId, id);
    }
    return await fetchDealerInvoiceDetail(id, {
      customerId: customerId || undefined,
    });
  } catch {
    if (isOps && customerId) {
      try {
        return await fetchDealerInvoiceDetail(id, { customerId });
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function fetchInvoiceForLogisticsBooking(
  booking: LogisticsBooking,
  options: { isOps: boolean },
): Promise<DealerInvoiceDetail | null> {
  const invoiceId = booking.invoiceId?.trim();
  if (!invoiceId) return null;
  return fetchInvoiceDetailById(
    invoiceId,
    booking.dealer.zohoCustomerId?.trim() || '',
    options.isOps,
  );
}

export async function fetchInvoicesForLogisticsBooking(
  booking: LogisticsBooking,
  options: { isOps: boolean },
): Promise<DealerInvoiceDetail[]> {
  const customerId = booking.dealer.zohoCustomerId?.trim() || '';
  const ids = linkedInvoiceIdsForBooking(booking);
  if (!ids.length) return [];
  const rows = await Promise.all(
    ids.map(id => fetchInvoiceDetailById(id, customerId, options.isOps)),
  );
  return rows.filter((row): row is DealerInvoiceDetail => Boolean(row));
}

/** Load invoice + rate cards and build the compare model for one booking. */
export async function loadLogisticsFreightCompare(
  booking: LogisticsBooking,
  options: { isOps: boolean; rates?: LogisticsCourierRates | null },
): Promise<LogisticsFreightCompare> {
  const invoiceIds = linkedInvoiceIdsForBooking(booking);
  const [invoices, rates, gatcReports] = await Promise.all([
    fetchInvoicesForLogisticsBooking(booking, { isOps: options.isOps }),
    options.rates
      ? Promise.resolve(options.rates)
      : loadLogisticsCourierRates().catch(() => null),
    Promise.all(invoiceIds.map(id => fetchGatcReportForInvoice(id).catch(() => null))),
  ]);
  const primaryId = booking.invoiceId?.trim() || '';
  const invoice = invoices.find(row => row.id === primaryId) ?? invoices[0] ?? null;
  const gatcLinesByInvoiceId = new Map<string, GatcReportLineItem[]>();
  invoiceIds.forEach((id, index) => {
    const lines = gatcReports[index]?.lineItems;
    if (lines?.length) gatcLinesByInvoiceId.set(id, lines);
  });
  return buildLogisticsFreightCompare({
    booking,
    invoice,
    invoices,
    rates,
    gatcLines: (invoice && gatcLinesByInvoiceId.get(invoice.id)) || [],
    gatcLinesByInvoiceId,
  });
}

export function formatFreightDiffLabel(differenceInr: number): string {
  if (differenceInr === 0) return 'Matched';
  if (differenceInr > 0) return 'Under-billed';
  return 'Over-billed';
}
