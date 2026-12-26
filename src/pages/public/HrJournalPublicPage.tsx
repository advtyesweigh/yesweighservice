import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Plus, Trash2 } from 'lucide-react';
import { APP_NAME } from '../../constants/brand';
import { daysInMonth } from '../../lib/hrSalary';
import {
  salarySharePublicPath,
  subscribeSalaryShare,
  switchPublicSalarySharePeriodViaCallable,
  updatePublicJournalPlansViaCallable,
} from '../../lib/hrSalaryShares';
import {
  HR_JOURNAL_PLAN_TEXT_MAX,
  salaryPeriodKey,
  salaryPeriodLabel,
} from '../../types/hr-salary';
import type { HrJournalPlan, HrSalaryProject, HrWorklogEntry } from '../../types/hr-salary';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SAVE_MS = 600;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function newPlanId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `plan_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function formatDayHeading(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
}

function formatShortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

type ParsedNote = {
  when: string | null;
  project: string | null;
  body: string;
};

function parseWorklog(text: string, projects: HrSalaryProject[]): ParsedNote {
  const match = text.match(
    /^(OT\s+)?(\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2})?)\s+([A-Za-z][\w-]*)\s*:\s*([\s\S]+)$/,
  );
  if (!match) return { when: null, project: null, body: text };
  const name = match[3];
  const known = projects.some(project => project.name.toLowerCase() === name.toLowerCase());
  if (!known) return { when: null, project: null, body: text };
  return {
    when: `${match[1] ? 'OT ' : ''}${match[2].replace(/\s+/g, '')}`,
    project: projects.find(project => project.name.toLowerCase() === name.toLowerCase())?.name ?? name,
    body: match[4].trim(),
  };
}

function groupWorklogs(entries: HrWorklogEntry[]): Array<{ date: string; notes: HrWorklogEntry[] }> {
  const byDate = new Map<string, HrWorklogEntry[]>();
  for (const entry of entries) {
    if (!entry.text.trim()) continue;
    const list = byDate.get(entry.date) ?? [];
    list.push(entry);
    byDate.set(entry.date, list);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, notes]) => ({ date, notes: notes.slice().reverse() }));
}

function callableErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: string }).message)
      .replace(/^Firebase:\s*/i, '')
      .replace(/\s*\([^)]*\)\s*$/, '');
  }
  return 'Could not save plans.';
}

export const HrJournalPublicPage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();
  const [displayName, setDisplayName] = useState('');
  const [year, setYear] = useState(0);
  const [month, setMonth] = useState(0);
  const [projects, setProjects] = useState<HrSalaryProject[]>([]);
  const [worklogs, setWorklogs] = useState<HrWorklogEntry[]>([]);
  const [plans, setPlans] = useState<HrJournalPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [focusDate, setFocusDate] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');
  const [switching, setSwitching] = useState(false);
  const plansRef = useRef<HrJournalPlan[]>([]);
  const dirtyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    plansRef.current = plans;
  }, [plans]);

  useEffect(() => {
    setLoading(true);
    setError('');
    dirtyRef.current = false;
    const unsub = subscribeSalaryShare(
      token,
      next => {
        setLoading(false);
        if (!next) {
          setError('This journal link is invalid or has been removed.');
          return;
        }
        setError('');
        setDisplayName(next.displayName);
        setYear(next.year);
        setMonth(next.month);
        setProjects(next.projects);
        setWorklogs(next.worklogEntries ?? []);
        if (!dirtyRef.current) setPlans(next.planEntries ?? []);
      },
      err => {
        setLoading(false);
        setError(err.message || 'Unable to load this journal.');
      },
    );
    return () => unsub();
  }, [token]);

  useEffect(() => {
    if (!displayName) return;
    document.title = `${displayName} · journal · ${APP_NAME}`;
  }, [displayName]);

  const queueSave = (next: HrJournalPlan[]) => {
    dirtyRef.current = true;
    plansRef.current = next;
    setPlans(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void flushSave();
    }, SAVE_MS);
  };

  const flushSave = async () => {
    setSaveStatus('saving');
    setSaveError('');
    const snapshot = plansRef.current;
    try {
      await updatePublicJournalPlansViaCallable(token, snapshot);
      if (plansRef.current === snapshot) {
        dirtyRef.current = false;
        setSaveStatus('saved');
        window.setTimeout(() => {
          setSaveStatus(prev => (prev === 'saved' ? 'idle' : prev));
        }, 1400);
      } else {
        void flushSave();
      }
    } catch (err) {
      setSaveStatus('error');
      setSaveError(callableErrorMessage(err));
    }
  };

  const addPlan = () => {
    const text = draftText.trim();
    if (!text) return;
    const plan: HrJournalPlan = {
      id: newPlanId(),
      text: text.slice(0, HR_JOURNAL_PLAN_TEXT_MAX),
      targetDate: /^\d{4}-\d{2}-\d{2}$/.test(draftDate) ? draftDate : null,
      createdAt: new Date().toISOString(),
      done: false,
    };
    setDraftText('');
    setDraftDate('');
    queueSave([plan, ...plansRef.current]);
  };

  const groups = useMemo(() => groupWorklogs(worklogs), [worklogs]);
  const noteDates = useMemo(() => new Set(groups.map(group => group.date)), [groups]);
  const openPlans = plans.filter(plan => !plan.done);
  const donePlans = plans.filter(plan => plan.done);
  const period = year && month ? { year, month } : null;

  const calendar = useMemo(() => {
    if (!period) return null;
    const total = daysInMonth(period.year, period.month);
    const leadingPads = new Date(period.year, period.month - 1, 1).getDay();
    const dates = Array.from({ length: total }, (_, i) => (
      `${period.year}-${pad2(period.month)}-${pad2(i + 1)}`
    ));
    return { leadingPads, dates };
  }, [period]);

  const jumpToDate = (date: string) => {
    if (!noteDates.has(date)) return;
    setFocusDate(date);
    document.getElementById(`journal-day-${date}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const changeMonth = async (value: string) => {
    const [y, m] = value.split('-').map(Number);
    if (!y || !m) return;
    setSwitching(true);
    setSaveError('');
    try {
      await switchPublicSalarySharePeriodViaCallable({ token, year: y, month: m });
    } catch (err) {
      setSaveError(callableErrorMessage(err));
    } finally {
      setSwitching(false);
    }
  };

  if (loading) {
    return (
      <div className="hr-journal">
        <div className="hr-salary-public__state">
          <div className="loader-ring" />
          <p>Loading journal…</p>
        </div>
      </div>
    );
  }

  if (error || !period) {
    return (
      <div className="hr-journal">
        <div className="hr-salary-public__state">
          <h1>Link unavailable</h1>
          <p>{error || 'This journal link is invalid or has been removed.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="hr-journal">
      <div className="hr-journal__glow" aria-hidden />
      <div className="hr-journal__shell">
        <header className="hr-journal__header">
          <div>
            <p className="hr-journal__kicker">Journal</p>
            <h1>{displayName}</h1>
            <p className="hr-journal__lede">
              Write what comes next. The work already done stays below.
            </p>
          </div>
          <div className="hr-journal__header-side">
            <Link className="hr-journal__salary-link" to={salarySharePublicPath(token)}>
              Salary
            </Link>
            <p className="hr-journal__save" aria-live="polite">
              {saveStatus === 'saving'
                ? 'Saving…'
                : saveStatus === 'saved'
                  ? 'Saved'
                  : saveStatus === 'error'
                    ? (saveError || 'Save failed')
                    : null}
            </p>
          </div>
        </header>

        <div className="hr-journal__layout">
          <section className="hr-journal__plans" aria-label="Future plans">
            <div className="hr-journal__section-head">
              <h2>Plans</h2>
              <span>{openPlans.length === 1 ? '1 open' : `${openPlans.length} open`}</span>
            </div>
            <form
              className="hr-journal__composer"
              onSubmit={event => {
                event.preventDefault();
                addPlan();
              }}
            >
              <label>
                <span>Next</span>
                <textarea
                  className="input-field"
                  rows={3}
                  maxLength={HR_JOURNAL_PLAN_TEXT_MAX}
                  placeholder="What do you want to do next?"
                  value={draftText}
                  onChange={event => setDraftText(event.target.value)}
                />
              </label>
              <div className="hr-journal__composer-row">
                <label>
                  <span>When</span>
                  <input
                    type="date"
                    className="input-field"
                    value={draftDate}
                    onChange={event => setDraftDate(event.target.value)}
                  />
                </label>
                <button type="submit" className="hr-journal__add" disabled={!draftText.trim()}>
                  <Plus size={16} aria-hidden />
                  Add plan
                </button>
              </div>
            </form>

            {openPlans.length === 0 ? (
              <p className="hr-journal__empty">No open plans yet.</p>
            ) : (
              <ul className="hr-journal__plan-list">
                {openPlans.map(plan => (
                  <li key={plan.id}>
                    <button
                      type="button"
                      className="hr-journal__check"
                      aria-label="Mark plan done"
                      onClick={() => queueSave(plans.map(row => (
                        row.id === plan.id ? { ...row, done: true } : row
                      )))}
                    >
                      <Check size={14} aria-hidden />
                    </button>
                    <div>
                      <p>{plan.text}</p>
                      {plan.targetDate ? (
                        <span>{formatShortDate(plan.targetDate)}</span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="hr-journal__remove"
                      aria-label="Remove plan"
                      onClick={() => queueSave(plans.filter(row => row.id !== plan.id))}
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {donePlans.length > 0 ? (
              <details className="hr-journal__done">
                <summary>Done · {donePlans.length}</summary>
                <ul>
                  {donePlans.map(plan => (
                    <li key={plan.id}>
                      <button
                        type="button"
                        onClick={() => queueSave(plans.map(row => (
                          row.id === plan.id ? { ...row, done: false } : row
                        )))}
                      >
                        {plan.text}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>

          <section className="hr-journal__log" aria-label="Worklog">
            <div className="hr-journal__section-head">
              <h2>Worklog</h2>
              <label className="hr-journal__month">
                <span className="sr-only">Worklog month</span>
                <input
                  type="month"
                  className="input-field"
                  value={salaryPeriodKey(period)}
                  disabled={switching}
                  onChange={event => {
                    void changeMonth(event.target.value);
                  }}
                />
              </label>
            </div>
            <p className="hr-journal__period">{salaryPeriodLabel(period)}</p>

            {calendar ? (
              <div className="hr-journal__cal" aria-label="Days with worklogs">
                <div className="hr-journal__cal-week" aria-hidden>
                  {WEEKDAYS.map(label => <span key={label}>{label.slice(0, 1)}</span>)}
                </div>
                <div className="hr-journal__cal-days">
                  {Array.from({ length: calendar.leadingPads }, (_, i) => (
                    <span key={`pad-${i}`} />
                  ))}
                  {calendar.dates.map(date => {
                    const hasNotes = noteDates.has(date);
                    return (
                      <button
                        key={date}
                        type="button"
                        disabled={!hasNotes}
                        className={[
                          hasNotes ? 'has-notes' : '',
                          focusDate === date ? 'is-selected' : '',
                        ].filter(Boolean).join(' ')}
                        onClick={() => jumpToDate(date)}
                      >
                        {Number(date.slice(-2))}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {groups.length === 0 ? (
              <p className="hr-journal__empty">No worklogs for {salaryPeriodLabel(period)}.</p>
            ) : (
              <ol className="hr-journal__days">
                {groups.map(group => (
                  <li key={group.date} id={`journal-day-${group.date}`}>
                    <header>
                      <h3>{formatDayHeading(group.date)}</h3>
                      <span>{group.notes.length}</span>
                    </header>
                    <ul>
                      {group.notes.map(note => {
                        const parsed = parseWorklog(note.text, projects);
                        const color = projects.find(
                          project => project.name.toLowerCase() === parsed.project?.toLowerCase(),
                        )?.color;
                        return (
                          <li key={note.id}>
                            {parsed.project ? (
                              <div className="hr-journal__meta">
                                <i style={{ background: color || '#94a3b8' }} />
                                <strong>{parsed.project}</strong>
                                {parsed.when ? <span>{parsed.when}</span> : null}
                              </div>
                            ) : null}
                            <p>{parsed.body}</p>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
