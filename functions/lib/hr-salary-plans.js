/**
 * Token-gated future plans for a public salary link.
 * Plans live on the share (so the journal page can subscribe) and on the staff
 * journal doc so a month switch cannot drop them.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { randomUUID } from 'node:crypto';

const SHARE_COLLECTION = 'hrSalaryShares';
const JOURNAL_COLLECTION = 'hrStaffJournals';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PLANS = 200;
const TEXT_MAX = 500;

function normalizePlans(raw) {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_PLANS) {
    throw new HttpsError('invalid-argument', `At most ${MAX_PLANS} plans allowed.`);
  }
  const seen = new Set();
  const out = [];
  for (const row of raw) {
    const text = String(row?.text ?? '').trim().slice(0, TEXT_MAX);
    if (!text) continue;
    let id = String(row?.id ?? '').trim();
    if (!id || seen.has(id)) id = randomUUID();
    seen.add(id);
    const targetDate = String(row?.targetDate ?? '').trim();
    const createdAt = String(row?.createdAt ?? '').trim() || new Date().toISOString();
    out.push({
      id,
      text,
      targetDate: DATE_RE.test(targetDate) ? targetDate : null,
      createdAt,
      done: row?.done === true,
    });
  }
  return out;
}

/**
 * @param {object} payload
 */
export async function updatePublicJournalPlans(payload = {}) {
  const token = String(payload.token ?? '').trim();
  if (!token || token.length < 16 || token.length > 128) {
    throw new HttpsError('invalid-argument', 'Invalid share token.');
  }

  const db = getFirestore();
  const shareRef = db.collection(SHARE_COLLECTION).doc(token);
  const shareSnap = await shareRef.get();
  if (!shareSnap.exists) {
    throw new HttpsError('not-found', 'This salary link is invalid or has been removed.');
  }
  const existing = shareSnap.data() || {};
  if (String(existing.kind ?? '') === 'worklog') {
    throw new HttpsError('failed-precondition', 'This link is not a salary journal.');
  }
  const uid = String(existing.uid ?? '').trim();
  if (!uid) {
    throw new HttpsError('failed-precondition', 'Share document is incomplete.');
  }

  const planEntries = normalizePlans(payload.planEntries);
  const now = new Date().toISOString();

  await shareRef.set({
    planEntries,
    updatedAt: now,
  }, { merge: true });

  await db.collection(JOURNAL_COLLECTION).doc(uid).set({
    uid,
    displayName: String(existing.displayName ?? 'Staff').trim() || 'Staff',
    planEntries,
    salaryShareToken: token,
    updatedAt: now,
  }, { merge: true });

  return { token, updatedAt: now, planEntries };
}
