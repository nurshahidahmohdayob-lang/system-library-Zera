import { UserProfile, Loan } from '@/src/types';
import { fmtDate, escHtml as esc } from '@/src/lib/reportFormat';

/** Documents for the Teacher Borrowing report: HTML page, PDF, and email text. */

export type Scope = 'out' | 'all';

export interface LoanLine {
  loan: Loan;
  author: string;
  accession: string;
  overdue: boolean;
}

export interface TeacherRow {
  teacher: UserProfile;
  lines: LoanLine[];
}

const LIBRARY = 'Zera International Library';

export const isOut = (l: Loan) => l.status === 'active' || l.status === 'overdue';

export const statusText = (line: LoanLine) =>
  line.loan.status === 'returned' ? 'Returned' : line.overdue ? 'Overdue' : 'On loan';

/** Due date while out; return date once back. */
export const dueOrReturned = (l: Loan) => fmtDate(l.status === 'returned' ? l.returnDate : l.dueDate);

const intro = (scope: Scope, asOf: string) =>
  scope === 'out'
    ? `These are the library books currently on loan to you (as of ${asOf}).`
    : `These are all the library books you have borrowed (as of ${asOf}).`;

// ---- HTML ----

const HTML_STYLE = `
  body{font-family:Georgia,'Times New Roman',serif;color:#1f2a24;margin:36px;max-width:880px}
  h1{color:#1e6b52;font-size:22px;margin:0 0 4px}
  .meta{font-size:12px;color:#5b6b63;margin-bottom:18px}
  .teacher{margin-top:28px}
  .teacher + .teacher{page-break-before:always}
  h2{font-size:16px;color:#1e6b52;margin:0 0 2px;border-left:4px solid #f2c14e;padding-left:8px}
  .sub{font-size:12px;color:#5b6b63;margin:0 0 10px 12px}
  p.note{font-size:13px;margin:6px 0 10px}
  table{width:100%;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:12px}
  th{background:#1e6b52;color:#fff;text-align:left;padding:7px 10px;font-size:10px;text-transform:uppercase;letter-spacing:.05em}
  td{padding:7px 10px;border-bottom:1px solid #e2e8e4;vertical-align:top}
  td.overdue{color:#b42318;font-weight:bold}
  td.nw{white-space:nowrap}
  .none{font-style:italic;color:#8a978f;font-size:12px}
  @media print{body{margin:12mm}}`;

const teacherHtml = (r: TeacherRow, scope: Scope, asOf: string) => `<section class="teacher">
<h2>${esc(r.teacher.name)}</h2>
<p class="sub">${[r.teacher.department, r.teacher.email].filter(Boolean).map(esc).join(' &middot; ')}</p>
<p class="note">${esc(intro(scope, asOf))}</p>
${r.lines.length === 0 ? '<p class="none">No books.</p>' : `<table><thead><tr><th>#</th><th>Book</th><th>Author</th><th>Accession No.</th><th>Borrowed</th><th>${scope === 'out' ? 'Due' : 'Due / Returned'}</th><th>Status</th></tr></thead><tbody>
${r.lines.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.loan.bookTitle)}</td><td>${esc(x.author)}</td><td class="nw">${esc(x.accession)}</td><td class="nw">${esc(fmtDate(x.loan.checkoutDate))}</td><td class="nw">${esc(dueOrReturned(x.loan))}</td><td class="nw${x.overdue ? ' overdue' : ''}">${statusText(x)}</td></tr>`).join('\n')}
</tbody></table>`}
</section>`;

export const buildHtml = (rows: TeacherRow[], scope: Scope, asOf: string) => {
  const title = rows.length === 1 ? `Library books — ${rows[0].teacher.name}` : 'Teacher borrowing report';
  const books = rows.reduce((n, r) => n + r.lines.length, 0);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><style>${HTML_STYLE}</style></head><body>
<h1>${LIBRARY} — ${esc(rows.length === 1 ? rows[0].teacher.name : 'Teacher Borrowing')}</h1>
<div class="meta">${scope === 'out' ? 'Books currently on loan' : 'Full borrowing history'} · <strong>${rows.length}</strong> teacher${rows.length === 1 ? '' : 's'} · <strong>${books}</strong> book${books === 1 ? '' : 's'} · generated ${esc(asOf)}</div>
${rows.map(r => teacherHtml(r, scope, asOf)).join('\n')}
</body></html>`;
};

// ---- PDF ----

const EMERALD: [number, number, number] = [30, 107, 82];

export async function buildPdf(rows: TeacherRow[], scope: Scope, asOf: string): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const margin = 40;

  rows.forEach((r, idx) => {
    if (idx > 0) pdf.addPage();

    pdf.setFillColor(...EMERALD);
    pdf.rect(0, 0, pageW, 56, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.text(LIBRARY, margin, 34);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(scope === 'out' ? 'Books currently on loan' : 'Borrowing history', pageW - margin, 34, { align: 'right' });

    pdf.setTextColor(31, 42, 36);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(r.teacher.name || 'Teacher', margin, 88);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(91, 107, 99);
    const sub = [r.teacher.department, r.teacher.email].filter(Boolean).join('  ·  ');
    if (sub) pdf.text(sub, margin, 103);
    pdf.setTextColor(31, 42, 36);
    pdf.setFontSize(10);
    pdf.text(intro(scope, asOf), margin, 124);

    if (r.lines.length === 0) {
      pdf.setFont('helvetica', 'italic');
      pdf.text('No books.', margin, 146);
      return;
    }

    autoTable(pdf, {
      startY: 136,
      margin: { left: margin, right: margin },
      head: [['#', 'Book', 'Author', 'Accession No.', 'Borrowed', scope === 'out' ? 'Due' : 'Due / Returned', 'Status']],
      body: r.lines.map((x, i) => [
        String(i + 1), x.loan.bookTitle || '', x.author, x.accession,
        fmtDate(x.loan.checkoutDate), dueOrReturned(x.loan), statusText(x),
      ]),
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 5, textColor: [31, 42, 36] },
      headStyles: { fillColor: EMERALD, textColor: 255, fontSize: 8 },
      alternateRowStyles: { fillColor: [246, 248, 247] },
      columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: 150 }, 4: { cellWidth: 62 }, 5: { cellWidth: 62 }, 6: { cellWidth: 52 } },
      didParseCell: (d) => {
        if (d.section === 'body' && d.column.index === 6 && r.lines[d.row.index]?.overdue) {
          d.cell.styles.textColor = [180, 35, 24];
          d.cell.styles.fontStyle = 'bold';
        }
      },
    });
  });

  // Footer on every page.
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(138, 151, 143);
    const y = pdf.internal.pageSize.getHeight() - 24;
    pdf.text(`Generated ${asOf}`, margin, y);
    pdf.text(`Page ${p} of ${pages}`, pageW - margin, y, { align: 'right' });
  }
  return pdf.output('blob');
}

// ---- Email ----

export const emailBody = (r: TeacherRow, scope: Scope, asOf: string) => {
  const first = (r.teacher.name || '').split(/\s+/)[0] || 'there';
  const list = r.lines.map((x, i) => {
    const bits = [x.author, x.accession && `Acc. ${x.accession}`].filter(Boolean).join(', ');
    const dates = x.loan.status === 'returned'
      ? `Borrowed ${fmtDate(x.loan.checkoutDate)}, returned ${fmtDate(x.loan.returnDate)}`
      : `Borrowed ${fmtDate(x.loan.checkoutDate)}, due ${fmtDate(x.loan.dueDate)}${x.overdue ? ' (OVERDUE)' : ''}`;
    return `${i + 1}. ${x.loan.bookTitle}${bits ? ` (${bits})` : ''}\n   ${dates}`;
  }).join('\n');
  const ask = scope === 'out'
    ? 'Please return any you have finished with. If anything on this list looks wrong, just reply to this email.'
    : 'If anything on this list looks wrong, just reply to this email.';
  return `Dear ${first},\n\n${intro(scope, asOf)}\n\n${list}\n\n${ask}\n\nThank you,\n${LIBRARY}`;
};

/** Outlook on the web, with the message written and addressed. */
export const outlookComposeUrl = (to: string, subject: string, body: string) =>
  `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
