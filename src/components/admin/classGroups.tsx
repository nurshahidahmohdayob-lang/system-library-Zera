import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { UserProfile, Loan } from '@/src/types';
import { cn } from '@/src/lib/utils';

/**
 * Students grouped by year group or class, shared by Class Lending and the
 * Borrowing by Class report.
 *
 * Students are grouped by whichever field the school actually fills in, because
 * the two are used inconsistently: `cohort` carries the year group on nearly
 * every record, while `grade` holds the class name on about half. Neither alone
 * covers the school, so the grouping field is the librarian's choice rather than
 * something hardcoded here.
 *
 * Group names are used exactly as recorded.
 *
 * "Year 1" and "Year 1 2026" look like one group spelled two ways, and folding
 * them together seemed obviously right — but they are different children. The
 * two sets share no name and no student id, and their id ranges barely overlap
 * (3719-6120 against 6095-6488): the bare form is an earlier intake, the
 * suffixed one is the current year. Merging them put 33 students in a Year 1
 * report that has 13, silently mixing a cohort that has since moved up.
 *
 * So the suffix is meaningful and stays. Only the sort is adjusted, to keep
 * the two forms of a year adjacent and put Year 2 before Year 10.
 */

export type GroupField = 'cohort' | 'grade';

/** Shown for students whose grouping field is empty, so they stay reachable. */
const UNSET = '(No class recorded)';

const val = (u: UserProfile, f: GroupField) =>
  String((u as unknown as Record<string, unknown>)[f] ?? '').trim();

/**
 * Grouping key, with blanks folded into one visible bucket.
 *
 * 136 of 276 students have no class recorded — every student in Years 8, 9, 10
 * and 11, and all but three of Year 7. Dropping blanks would make those
 * children unreachable from this report entirely, and silently: the year simply
 * would not appear in the list, which reads as "no such class" rather than "no
 * class recorded".
 */
const groupKey = (u: UserProfile, f: GroupField) => val(u, f) || UNSET;

const byName = (a: UserProfile, b: UserProfile) => String(a.name || '').localeCompare(String(b.name || ''));

export const groupLabel = (f: GroupField) => (f === 'cohort' ? 'Year group' : 'Class');

/** Loads every student and loan, and tracks the chosen grouping and group. */
export function useClassGroups(context: string) {
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [groupBy, setGroupBy] = useState<GroupField>('cohort');
  const [selected, setSelected] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [u, l] = await Promise.all([getDocs(collection(db, 'users')), getDocs(collection(db, 'loans'))]);
        setMembers(u.docs.map(d => ({ ...d.data(), uid: d.id } as UserProfile)).filter(m => m.role === 'student'));
        setLoans(l.docs.map(d => ({ ...d.data(), id: d.id } as Loan)));
      } catch (err) {
        console.error(`${context} load failed:`, err);
      } finally {
        setLoading(false);
      }
    })();
  }, [context]);

  /** Every group value that has at least one student, with its size. */
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    members.forEach(m => {
      const v = groupKey(m, groupBy);
      counts.set(v, (counts.get(v) || 0) + 1);
    });
    // Year 2 before Year 10, and the two spellings of a year side by side;
    // anything without a year number sorts after them.
    const yearNum = (g: string) => {
      const m = g.match(/^year\s*(\d+)\b/i);
      return m ? parseInt(m[1], 10) : Number.POSITIVE_INFINITY;
    };
    return [...counts.entries()].sort((a, b) =>
      // The unset bucket sits last — it is a gap to fix, not a class.
      Number(a[0] === UNSET) - Number(b[0] === UNSET) ||
      yearNum(a[0]) - yearNum(b[0]) ||
      a[0].localeCompare(b[0], undefined, { numeric: true })
    );
  }, [members, groupBy]);

  // Reset the selection when the grouping changes — a class name is not a valid
  // year group, so carrying it across would silently produce an empty report.
  useEffect(() => { setSelected(''); }, [groupBy]);

  /** Students in the selected group, sorted by name. */
  const classList = useMemo(() =>
    selected ? members.filter(m => groupKey(m, groupBy) === selected).sort(byName) : [],
    [members, groupBy, selected]);

  return { loans, loading, groupBy, setGroupBy, selected, setSelected, groups, classList };
}

/** Year group / Class toggle plus the group dropdown. */
export const ClassGroupPicker: React.FC<{
  groupBy: GroupField;
  setGroupBy: (f: GroupField) => void;
  selected: string;
  setSelected: (g: string) => void;
  groups: [string, number][];
}> = ({ groupBy, setGroupBy, selected, setSelected, groups }) => (
  <>
    <div className="flex rounded-full border border-natural-border overflow-hidden">
      {(['cohort', 'grade'] as GroupField[]).map(f => (
        <button key={f} type="button" onClick={() => setGroupBy(f)}
          className={cn('px-4 py-2 text-[10px] font-black uppercase tracking-widest transition-colors',
            groupBy === f ? 'bg-zera-emerald text-white' : 'bg-white text-natural-muted hover:bg-natural-bg')}>
          {groupLabel(f)}
        </button>
      ))}
    </div>
    <select
      value={selected}
      onChange={e => setSelected(e.target.value)}
      className="px-4 py-2 bg-natural-bg border border-natural-border rounded-full text-xs font-bold text-natural-text focus:outline-none focus:ring-2 focus:ring-zera-emerald"
    >
      <option value="">Choose a {groupLabel(groupBy).toLowerCase()}…</option>
      {groups.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}
    </select>
  </>
);
