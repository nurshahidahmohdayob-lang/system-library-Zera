import React, { useMemo, useState } from 'react';
import { Loader2, Printer, Download, X, Users, BookOpen } from 'lucide-react';
import { UserProfile, Loan } from '@/src/types';
import { cn } from '@/src/lib/utils';
import { useClassGroups, ClassGroupPicker, groupLabel } from './classGroups';

/**
 * "Who in this class has borrowed what" — the register a librarian needs when
 * chasing a year group before the holidays, or handing a class list to a form
 * teacher.
 * Grouping rules live in ./classGroups.
 */

interface Row {
  student: UserProfile;
  loans: Loan[];
}

const fmt = (v: unknown): string => {
  if (!v) return '';
  const d = typeof v === 'string' || typeof v === 'number'
    ? new Date(v)
    : (v as { toDate?: () => Date; seconds?: number })?.toDate?.()
      ?? (typeof (v as { seconds?: number })?.seconds === 'number' ? new Date((v as { seconds: number }).seconds * 1000) : null);
  return d && !isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
};

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export const ClassBorrowingReport: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { loans, loading, groupBy, setGroupBy, selected, setSelected, groups, classList } =
    useClassGroups('Report');
  const [onlyBorrowers, setOnlyBorrowers] = useState(false);

  const rows: Row[] = useMemo(() =>
    classList
      .map(student => ({
        student,
        loans: loans
          .filter(l => l.userId === student.uid)
          .sort((a, b) => String(b.checkoutDate || '').localeCompare(String(a.checkoutDate || ''))),
      }))
      .filter(r => (onlyBorrowers ? r.loans.length > 0 : true)),
    [classList, loans, onlyBorrowers]);

  const totalLoans = rows.reduce((n, r) => n + r.loans.length, 0);
  const totalOut = rows.reduce((n, r) => n + r.loans.filter(l => l.status === 'active').length, 0);
  const label = groupLabel(groupBy);

  const buildHtml = () => `<!doctype html><html><head><meta charset="utf-8">
<title>${esc(selected)} — Borrowing Report</title><style>
  body{font-family:Georgia,'Times New Roman',serif;color:#1f2a24;margin:36px}
  h1{color:#1e6b52;font-size:22px;margin:0 0 4px}
  .meta{font-size:12px;color:#5b6b63;margin-bottom:18px}
  h2{font-size:14px;color:#1e6b52;margin:22px 0 4px;border-left:4px solid #f2c14e;padding-left:8px}
  table{width:100%;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:12px;margin-top:4px}
  th{background:#1e6b52;color:#fff;text-align:left;padding:7px 10px;font-size:10px;text-transform:uppercase;letter-spacing:.05em}
  td{padding:7px 10px;border-bottom:1px solid #e2e8e4}
  .none{font-style:italic;color:#8a978f;font-size:12px;margin:4px 0 0}
  @media print{body{margin:12mm}}
</style></head><body>
<h1>Zera International Library — ${esc(label)}: ${esc(selected)}</h1>
<div class="meta"><strong>${rows.length}</strong> students · <strong>${totalLoans}</strong> books borrowed · <strong>${totalOut}</strong> still out · printed ${esc(fmt(new Date().toISOString()))}</div>
${rows.map(r => `<h2>${esc(r.student.name)}${r.student.studentId ? ` &middot; ${esc(r.student.studentId)}` : ''}</h2>
${r.loans.length === 0 ? '<p class="none">No books borrowed.</p>' : `<table><thead><tr><th>Book</th><th>Borrowed</th><th>Due / Returned</th><th>Status</th></tr></thead><tbody>
${r.loans.map(l => `<tr><td>${esc(l.bookTitle)}</td><td>${esc(fmt(l.checkoutDate))}</td><td>${esc(l.status === 'returned' ? fmt(l.returnDate) : fmt(l.dueDate))}</td><td>${l.status === 'returned' ? 'Returned' : 'Out'}</td></tr>`).join('')}
</tbody></table>`}`).join('')}
</body></html>`;

  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to print this report.'); return; }
    w.document.write(buildHtml());
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  const csv = () => {
    // One row per loan, with the student repeated — the shape a spreadsheet can
    // pivot, rather than the visually grouped layout used on screen.
    const lines = [['Student', 'Student ID', label, 'Book', 'Borrowed', 'Due / Returned', 'Status'].join(',')];
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    rows.forEach(r => {
      if (r.loans.length === 0) {
        lines.push([q(r.student.name), q(r.student.studentId), q(selected), q('(none)'), '', '', ''].join(','));
      }
      r.loans.forEach(l => lines.push([
        q(r.student.name), q(r.student.studentId), q(selected), q(l.bookTitle),
        q(fmt(l.checkoutDate)), q(l.status === 'returned' ? fmt(l.returnDate) : fmt(l.dueDate)),
        q(l.status === 'returned' ? 'Returned' : 'Out'),
      ].join(',')));
    });
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selected.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-')}-borrowing.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-8">
      <div className="absolute inset-0 bg-zera-emerald/40 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full max-w-4xl bg-white rounded-[32px] shadow-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        <div className="p-6 border-b border-natural-border space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-zera-emerald uppercase tracking-tight">Borrowing by Class</h3>
              <p className="text-[10px] font-bold text-natural-muted uppercase tracking-widest mt-0.5">
                Every student in a group and the books they borrowed
              </p>
            </div>
            <button type="button" onClick={onClose} title="Close"
              className="shrink-0 p-2 rounded-xl border border-natural-border text-natural-muted hover:text-rose-500 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ClassGroupPicker groupBy={groupBy} setGroupBy={setGroupBy} selected={selected} setSelected={setSelected} groups={groups} />

            <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-natural-muted cursor-pointer">
              <input type="checkbox" checked={onlyBorrowers} onChange={e => setOnlyBorrowers(e.target.checked)}
                className="accent-zera-emerald w-3.5 h-3.5" />
              Borrowers only
            </label>

            <div className="ml-auto flex gap-2">
              <button type="button" onClick={print} disabled={!selected || rows.length === 0}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest bg-zera-emerald text-white hover:bg-zera-emerald-dark shadow-sm transition-all disabled:opacity-40">
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              <button type="button" onClick={csv} disabled={!selected || rows.length === 0}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest bg-zera-yellow text-zera-emerald-dark hover:brightness-95 shadow-sm transition-all disabled:opacity-40">
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>

          {selected && (
            <div className="flex flex-wrap gap-2">
              {[[`${rows.length} students`, Users], [`${totalLoans} borrowed`, BookOpen], [`${totalOut} still out`, BookOpen]]
                .map(([text, Icon]: any, i) => (
                  <span key={i} className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-zera-emerald/10 text-zera-emerald border border-zera-emerald/20">
                    <Icon className="w-3 h-3" /> {text}
                  </span>
                ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="py-20 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-zera-emerald" /></div>
          ) : !selected ? (
            <p className="py-20 text-center text-natural-muted font-serif italic text-lg">
              Choose a {label.toLowerCase()} above to build the report.
            </p>
          ) : rows.length === 0 ? (
            <p className="py-20 text-center text-natural-muted font-serif italic text-lg">
              No students {onlyBorrowers ? 'in this group have borrowed anything' : 'found in this group'}.
            </p>
          ) : (
            <div className="space-y-5">
              {rows.map(r => (
                <div key={r.student.uid} className="rounded-2xl border border-natural-border overflow-hidden">
                  <div className="px-4 py-2.5 bg-natural-bg flex items-center justify-between gap-3">
                    <p className="text-sm font-black text-natural-text truncate">
                      {r.student.name}
                      {r.student.studentId && <span className="ml-2 text-[10px] font-bold text-natural-muted">{r.student.studentId}</span>}
                    </p>
                    <span className="shrink-0 text-[9px] font-black uppercase tracking-widest text-natural-muted">
                      {r.loans.length} book{r.loans.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                  {r.loans.length === 0 ? (
                    <p className="px-4 py-3 text-xs font-medium italic text-natural-muted">No books borrowed.</p>
                  ) : (
                    <table className="w-full text-left">
                      <tbody className="divide-y divide-natural-bg">
                        {r.loans.map(l => (
                          <tr key={l.id} className="text-sm">
                            <td className="px-4 py-2.5 font-bold text-natural-text">{l.bookTitle}</td>
                            <td className="px-3 py-2.5 text-xs text-natural-muted whitespace-nowrap">{fmt(l.checkoutDate) || '—'}</td>
                            <td className="px-3 py-2.5 text-xs text-natural-muted whitespace-nowrap">
                              {l.status === 'returned' ? (fmt(l.returnDate) || '—') : (fmt(l.dueDate) || '—')}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={cn('text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded-lg border whitespace-nowrap',
                                l.status === 'returned'
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-400 text-amber-900 border-amber-300')}>
                                {l.status === 'returned' ? 'Returned' : 'Out'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
