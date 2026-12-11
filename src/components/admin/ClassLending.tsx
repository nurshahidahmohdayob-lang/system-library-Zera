import React, { useRef, useState } from 'react';
import { Loader2, X, CheckCircle2, AlertCircle, BookOpen, Users } from 'lucide-react';
import { UserProfile } from '@/src/types';
import { issueBook, LendingError } from '@/src/services/lendingService';
import { STUDENT_LOAN_LIMIT } from '@/src/lib/borrowingPolicy';
import { useClassGroups, ClassGroupPicker, groupLabel } from './classGroups';

/**
 * Issue books to a whole class in one pass.
 *
 * The lending terminal is built for one borrower at a time: choose a member,
 * scan, then clear and choose the next. With a class queueing at the desk that
 * is thirty round trips through the member picker. Here the register is already
 * on screen and each child has their own box, so the librarian scans down the
 * list and never selects anybody.
 */

interface RowState {
  issuing: boolean;
  error: string | null;
  issued: { title: string; barcode: string }[];
}

export const ClassLending: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { loans: existingLoans, loading, groupBy, setGroupBy, selected, setSelected, groups, classList } =
    useClassGroups('Class lending');
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  /** Books this student already had out before this session began. */
  const heldBefore = (uid: string) =>
    existingLoans.filter(l => l.userId === uid && l.status === 'active').length;

  const issue = async (member: UserProfile) => {
    const code = (codes[member.uid] || '').trim();
    if (!code) return;

    setRows(prev => ({ ...prev, [member.uid]: { ...(prev[member.uid] || { issued: [] }), issuing: true, error: null } as RowState }));
    try {
      // The limit counts what they already held plus anything issued here, so a
      // class session cannot quietly push a child past it one scan at a time.
      const alreadyIssuedHere = rows[member.uid]?.issued.length || 0;
      const { book } = await issueBook(member, code, {
        limit: Math.max(0, STUDENT_LOAN_LIMIT - alreadyIssuedHere),
      });
      setRows(prev => ({
        ...prev,
        [member.uid]: {
          issuing: false,
          error: null,
          issued: [...(prev[member.uid]?.issued || []), { title: book.title, barcode: book.barcode || '' }],
        },
      }));
      setCodes(prev => ({ ...prev, [member.uid]: '' }));
      inputs.current[member.uid]?.focus();
    } catch (err) {
      setRows(prev => ({
        ...prev,
        [member.uid]: {
          issuing: false,
          error: err instanceof LendingError ? err.message : 'Could not issue this book.',
          issued: prev[member.uid]?.issued || [],
        },
      }));
      if (!(err instanceof LendingError)) console.error('Issue failed:', err);
    }
  };

  const issuedTotal = Object.keys(rows).reduce((n, k) => n + (rows[k]?.issued.length || 0), 0);

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-8">
      <div className="absolute inset-0 bg-zera-emerald/40 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full max-w-3xl bg-white rounded-[32px] shadow-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        <div className="p-6 border-b border-natural-border space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-zera-emerald uppercase tracking-tight">Class Lending</h3>
              <p className="text-[10px] font-bold text-natural-muted uppercase tracking-widest mt-0.5">
                Scan a book beside each name — no need to pick a member
              </p>
            </div>
            <button type="button" onClick={onClose} title="Close"
              className="shrink-0 p-2 rounded-xl border border-natural-border text-natural-muted hover:text-rose-500 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ClassGroupPicker groupBy={groupBy} setGroupBy={setGroupBy} selected={selected} setSelected={setSelected} groups={groups} />
            {selected && (
              <div className="ml-auto flex gap-2">
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-zera-emerald/10 text-zera-emerald border border-zera-emerald/20">
                  <Users className="w-3 h-3" /> {classList.length} students
                </span>
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-zera-yellow/25 text-zera-emerald-dark border border-zera-yellow/40">
                  <BookOpen className="w-3 h-3" /> {issuedTotal} issued now
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="py-20 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-zera-emerald" /></div>
          ) : !selected ? (
            <p className="py-20 text-center text-natural-muted font-serif italic text-lg">
              Choose a {groupLabel(groupBy).toLowerCase()} to bring up the register.
            </p>
          ) : classList.length === 0 ? (
            <p className="py-20 text-center text-natural-muted font-serif italic text-lg">No students in this group.</p>
          ) : (
            <div className="space-y-2">
              {classList.map(m => {
                const row = rows[m.uid];
                const before = heldBefore(m.uid);
                const now = row?.issued.length || 0;
                const atLimit = before + now >= STUDENT_LOAN_LIMIT;
                return (
                  <div key={m.uid} className="rounded-2xl border border-natural-border p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="sm:w-1/3 min-w-0">
                      <p className="text-sm font-black text-natural-text truncate">{m.name}</p>
                      <p className="text-[10px] font-bold text-natural-muted uppercase tracking-widest truncate">
                        {m.studentId || '—'}
                        {before > 0 && ` · ${before} already out`}
                      </p>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex gap-2">
                        <input
                          ref={el => { inputs.current[m.uid] = el; }}
                          value={codes[m.uid] || ''}
                          onChange={e => setCodes(prev => ({ ...prev, [m.uid]: e.target.value }))}
                          onKeyDown={e => {
                            // Scanners finish with Enter; this form has no submit,
                            // so Enter is the natural "issue this one" key.
                            if (e.key === 'Enter') { e.preventDefault(); issue(m); }
                          }}
                          disabled={row?.issuing || atLimit}
                          placeholder={atLimit ? `Limit of ${STUDENT_LOAN_LIMIT} reached` : 'Scan or type accession no. / ISBN'}
                          className="flex-1 min-w-0 px-3 py-2 bg-natural-bg border border-natural-border rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-zera-emerald disabled:opacity-50"
                        />
                        <button type="button" onClick={() => issue(m)}
                          disabled={row?.issuing || atLimit || !(codes[m.uid] || '').trim()}
                          className="shrink-0 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-zera-emerald text-white hover:bg-zera-emerald-dark transition-all disabled:opacity-40">
                          {row?.issuing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Issue'}
                        </button>
                      </div>

                      {row?.error && (
                        <p className="text-[10px] font-bold text-rose-600 flex items-start gap-1.5 leading-snug">
                          <AlertCircle className="w-3 h-3 shrink-0 mt-px" /> {row.error}
                        </p>
                      )}
                      {row?.issued.map((b, i) => (
                        <p key={i} className="text-[10px] font-bold text-emerald-700 flex items-start gap-1.5 leading-snug">
                          <CheckCircle2 className="w-3 h-3 shrink-0 mt-px" />
                          {b.title}{b.barcode && ` · ${b.barcode}`}
                        </p>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-natural-border bg-natural-bg/50">
          <p className="text-[10px] font-bold text-natural-muted leading-relaxed">
            Each book is issued the moment you press Enter — there is no save step. Due dates and the
            {` ${STUDENT_LOAN_LIMIT}-book `} limit follow the library policy, counting what a student already had out.
          </p>
        </div>
      </div>
    </div>
  );
};
