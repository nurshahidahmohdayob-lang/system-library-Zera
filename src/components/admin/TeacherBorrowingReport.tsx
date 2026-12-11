import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, X, Download, FileText, Mail, Search, GraduationCap, BookOpen, AlertTriangle } from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { UserProfile, Loan, Book } from '@/src/types';
import { cn } from '@/src/lib/utils';
import { fmtDate, fileSlug, downloadFile } from '@/src/lib/reportFormat';
import {
  Scope, TeacherRow, isOut, dueOrReturned, statusText, buildHtml, buildPdf, emailBody, outlookComposeUrl,
} from './teacherReportDocs';

/**
 * Books borrowed by each teacher, as a list the librarian can send to them:
 * a PDF or HTML file per teacher (or one for everyone), and a ready-written
 * email in Outlook (the school's mail is Microsoft 365).
 */

export const TeacherBorrowingReport: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [books, setBooks] = useState<Map<string, Book>>(new Map());
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<Scope>('out');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [u, l, b] = await Promise.all([
          getDocs(collection(db, 'users')), getDocs(collection(db, 'loans')), getDocs(collection(db, 'books')),
        ]);
        setTeachers(u.docs.map(d => ({ ...d.data(), uid: d.id } as UserProfile)).filter(m => m.role === 'teacher'));
        setLoans(l.docs.map(d => ({ ...d.data(), id: d.id } as Loan)));
        setBooks(new Map(b.docs.map(d => [d.id, { ...d.data(), id: d.id } as Book])));
      } catch (err) {
        console.error('Teacher borrowing report load failed:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const asOf = fmtDate(new Date().toISOString());

  /** Teachers with at least one book in scope, by name; their books newest first. */
  const rows: TeacherRow[] = useMemo(() => {
    const now = Date.now();
    const byTeacher = new Map<string, Loan[]>();
    loans.forEach(l => {
      if (scope === 'out' && !isOut(l)) return;
      byTeacher.set(l.userId, [...(byTeacher.get(l.userId) || []), l]);
    });
    const q = search.trim().toLowerCase();
    return teachers
      .filter(t => byTeacher.has(t.uid))
      .filter(t => !q || [t.name, t.email, t.department].some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      .map(teacher => ({
        teacher,
        lines: byTeacher.get(teacher.uid)!
          .sort((a, b) => String(b.checkoutDate || '').localeCompare(String(a.checkoutDate || '')))
          .map(loan => {
            const book = books.get(loan.bookId);
            const due = new Date(loan.dueDate).getTime();
            return {
              loan,
              author: book?.author || '',
              accession: book?.barcode || '',
              overdue: loan.status === 'overdue' || (loan.status === 'active' && !isNaN(due) && due < now),
            };
          }),
      }));
  }, [teachers, loans, books, scope, search]);

  const totalBooks = rows.reduce((n, r) => n + r.lines.length, 0);
  const totalOverdue = rows.reduce((n, r) => n + r.lines.filter(x => x.overdue).length, 0);

  const stem = (subset: TeacherRow[]) =>
    subset.length === 1 ? `${fileSlug(subset[0].teacher.name || 'teacher')}-library-books` : `teacher-borrowing-${scope === 'out' ? 'on-loan' : 'history'}`;

  const saveHtml = (subset: TeacherRow[]) =>
    downloadFile(buildHtml(subset, scope, asOf), `${stem(subset)}.html`, 'text/html');

  const savePdf = async (subset: TeacherRow[], key: string) => {
    setBusy(key);
    try {
      downloadFile(await buildPdf(subset, scope, asOf), `${stem(subset)}.pdf`);
    } catch (err) {
      console.error('PDF build failed:', err);
      alert('Could not build the PDF. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const email = (r: TeacherRow) => {
    const subject = scope === 'out' ? 'Your library books on loan' : 'Your library borrowing history';
    window.open(outlookComposeUrl(r.teacher.email, subject, emailBody(r, scope, asOf)), '_blank', 'noopener');
  };

  const pill = 'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-8">
      <div className="absolute inset-0 bg-zera-emerald/40 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full max-w-4xl bg-white rounded-[32px] shadow-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        <div className="p-6 border-b border-natural-border space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-zera-emerald uppercase tracking-tight">Teacher Borrowing</h3>
              <p className="text-[10px] font-bold text-natural-muted uppercase tracking-widest mt-0.5">
                Each teacher's books — download as PDF or HTML, or email it to them
              </p>
            </div>
            <button type="button" onClick={onClose} title="Close"
              className="shrink-0 p-2 rounded-xl border border-natural-border text-natural-muted hover:text-rose-500 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-natural-border overflow-hidden">
              {([['out', 'On loan now'], ['all', 'Full history']] as [Scope, string][]).map(([s, label]) => (
                <button key={s} type="button" onClick={() => setScope(s)}
                  className={cn('px-4 py-2 text-[10px] font-black uppercase tracking-widest transition-colors',
                    scope === s ? 'bg-zera-emerald text-white' : 'bg-white text-natural-muted hover:bg-natural-bg')}>
                  {label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-natural-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a teacher…"
                className="pl-8 pr-4 py-2 bg-natural-bg border border-natural-border rounded-full text-xs font-bold text-natural-text focus:outline-none focus:ring-2 focus:ring-zera-emerald w-48" />
            </div>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => savePdf(rows, 'all')} disabled={rows.length === 0 || busy !== null}
                className={cn(pill, 'px-4 py-2 bg-zera-emerald text-white hover:bg-zera-emerald-dark shadow-sm')}>
                {busy === 'all' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} All as PDF
              </button>
              <button type="button" onClick={() => saveHtml(rows)} disabled={rows.length === 0}
                className={cn(pill, 'px-4 py-2 bg-zera-yellow text-zera-emerald-dark hover:brightness-95 shadow-sm')}>
                <FileText className="w-3.5 h-3.5" /> All as HTML
              </button>
            </div>
          </div>

          {!loading && (
            <div className="flex flex-wrap gap-2">
              {[[`${rows.length} teachers`, GraduationCap], [`${totalBooks} books`, BookOpen]].map(([text, Icon]: any, i) => (
                <span key={i} className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-zera-emerald/10 text-zera-emerald border border-zera-emerald/20">
                  <Icon className="w-3 h-3" /> {text}
                </span>
              ))}
              {totalOverdue > 0 && (
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-red-50 text-red-600 border border-red-200">
                  <AlertTriangle className="w-3 h-3" /> {totalOverdue} overdue
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="py-20 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-zera-emerald" /></div>
          ) : rows.length === 0 ? (
            <p className="py-20 text-center text-natural-muted font-serif italic text-lg">
              {search ? 'No teacher matches that search.' : scope === 'out' ? 'No teacher has a book out right now.' : 'No teacher has borrowed a book yet.'}
            </p>
          ) : (
            <div className="space-y-5">
              {rows.map(r => (
                <div key={r.teacher.uid} className="rounded-2xl border border-natural-border overflow-hidden">
                  <div className="px-4 py-2.5 bg-natural-bg flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-black text-natural-text truncate">{r.teacher.name}</p>
                      <p className="text-[10px] font-bold text-natural-muted truncate">
                        {[r.teacher.department, r.teacher.email || 'No email on record'].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => savePdf([r], r.teacher.uid)} disabled={busy !== null}
                        className={cn(pill, 'bg-white border border-natural-border text-zera-emerald hover:bg-zera-emerald hover:text-white')}>
                        {busy === r.teacher.uid ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />} PDF
                      </button>
                      <button type="button" onClick={() => saveHtml([r])}
                        className={cn(pill, 'bg-white border border-natural-border text-zera-emerald hover:bg-zera-emerald hover:text-white')}>
                        <FileText className="w-3 h-3" /> HTML
                      </button>
                      <button type="button" onClick={() => email(r)} disabled={!r.teacher.email}
                        title={r.teacher.email ? `Write to ${r.teacher.email} in Outlook` : 'No email on record'}
                        className={cn(pill, 'bg-zera-emerald text-white hover:bg-zera-emerald-dark')}>
                        <Mail className="w-3 h-3" /> Email
                      </button>
                    </div>
                  </div>
                  <table className="w-full text-left">
                    <thead>
                      <tr className="text-[9px] font-black uppercase tracking-widest text-natural-muted border-b border-natural-border">
                        <th className="px-3 py-2">Book</th>
                        <th className="px-3 py-2">Accession</th>
                        <th className="px-3 py-2">Borrowed</th>
                        <th className="px-3 py-2">{scope === 'out' ? 'Due' : 'Due / Returned'}</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.lines.map(x => (
                        <tr key={x.loan.id} className="border-b border-natural-border last:border-0">
                          <td className="px-3 py-2.5">
                            <p className="text-xs font-bold text-natural-text">{x.loan.bookTitle}</p>
                            {x.author && <p className="text-[10px] text-natural-muted">{x.author}</p>}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-natural-muted whitespace-nowrap">{x.accession || '—'}</td>
                          <td className="px-3 py-2.5 text-xs text-natural-muted whitespace-nowrap">{fmtDate(x.loan.checkoutDate) || '—'}</td>
                          <td className="px-3 py-2.5 text-xs text-natural-muted whitespace-nowrap">{dueOrReturned(x.loan) || '—'}</td>
                          <td className="px-3 py-2.5">
                            <span className={cn('px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest',
                              x.loan.status === 'returned' ? 'bg-natural-bg text-natural-muted'
                                : x.overdue ? 'bg-red-50 text-red-600' : 'bg-zera-emerald/10 text-zera-emerald')}>
                              {statusText(x)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
