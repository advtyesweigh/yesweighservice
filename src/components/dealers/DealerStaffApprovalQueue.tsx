import React from 'react';
import { Check, Package, X } from 'lucide-react';
import { classifyOrderLineSegment } from '../../lib/salesOrderSegments';
import type { SpareOrderSalespersonChoice } from '../../lib/spareIncharge';
import type { DealerStaffOrderApproval } from '../../types/dealer-staff-orders';

export function approvalNeedsSpareSalesperson(row: DealerStaffOrderApproval): boolean {
  if (String(row.spareSalespersonId ?? '').trim()) return false;
  return row.displayLines.some(line => classifyOrderLineSegment({
    categoryId: line.categoryId,
    categoryName: line.categoryName,
    productId: line.productId,
    sku: line.sku,
  }) === 'spare');
}

export const DealerStaffApprovalQueue: React.FC<{
  approvals: DealerStaffOrderApproval[];
  busyId: string | null;
  spareChoices?: SpareOrderSalespersonChoice[];
  spareSalespersonById?: Record<string, string>;
  onSpareSalespersonChange?: (approvalId: string, salespersonId: string) => void;
  onApprove: (id: string) => void;
  onReject: (id: string) => void;
}> = ({
  approvals,
  busyId,
  spareChoices = [],
  spareSalespersonById = {},
  onSpareSalespersonChange,
  onApprove,
  onReject,
}) => {
  if (approvals.length === 0) return null;

  return (
    <section className="orders-page__pending" aria-label="Team orders awaiting approval">
      <h3 className="orders-page__section-title">Awaiting your approval</h3>
      <ul className="orders-page__pending-list">
        {approvals.map(row => {
          const qty = row.displayLines.reduce((sum, line) => sum + (line.quantity || 0), 0);
          const busy = busyId === row.id;
          const needsSpareSalesperson = approvalNeedsSpareSalesperson(row);
          const spareSalespersonId = spareSalespersonById[row.id] ?? '';
          return (
            <li key={row.id} className="orders-page__pending-card panel glass">
              <div className="orders-page__pending-head">
                <div>
                  <p className="orders-page__pending-name">{row.submittedByName}</p>
                  <p className="orders-page__pending-meta">
                    <span className={`dealer-team__badge dealer-team__badge--${row.submittedByTeam}`}>
                      {row.submittedByTeam === 'service' ? 'Service' : 'Sales'}
                    </span>
                    <span>
                      {qty} {qty === 1 ? 'item' : 'items'}
                      {row.kind === 'service' ? ' · Spare order' : ''}
                    </span>
                  </p>
                </div>
                <div className="orders-page__pending-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => onReject(row.id)}
                  >
                    <X size={14} />
                    Reject
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy || (needsSpareSalesperson && !spareSalespersonId.trim())}
                    onClick={() => onApprove(row.id)}
                  >
                    <Check size={14} />
                    {busy ? 'Approving…' : 'Approve'}
                  </button>
                </div>
              </div>
              {needsSpareSalesperson ? (
                <label className="orders-page__spare-sp">
                  <span>Spare salesperson</span>
                  <select
                    className="input-field"
                    aria-label="Spare salesperson"
                    value={spareSalespersonId}
                    disabled={busy}
                    onChange={e => onSpareSalespersonChange?.(row.id, e.target.value)}
                  >
                    <option value="">Choose Shibin or Farook…</option>
                    {spareChoices.map(choice => (
                      <option key={choice.salespersonId} value={choice.salespersonId}>
                        {choice.salespersonName}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <ul className="orders-page__pending-lines">
                {row.displayLines.map(line => (
                  <li key={line.cartLineId || `${line.productId}-${line.quantity}`}>
                    <Package size={14} aria-hidden />
                    <span>
                      {line.name}
                      {line.quantity > 1 ? ` × ${line.quantity}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
