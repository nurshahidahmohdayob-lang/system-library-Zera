/** Small helpers shared by the downloadable borrowing reports. */

/** "05 Sep 2026" from an ISO string, epoch ms, or Firestore Timestamp; '' if unreadable. */
export const fmtDate = (v: unknown): string => {
  if (!v) return '';
  const d = typeof v === 'string' || typeof v === 'number'
    ? new Date(v)
    : (v as { toDate?: () => Date; seconds?: number })?.toDate?.()
      ?? (typeof (v as { seconds?: number })?.seconds === 'number' ? new Date((v as { seconds: number }).seconds * 1000) : null);
  return d && !isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
};

export const escHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Safe file-name stem: "Year 1 / 2026" -> "Year-1-2026". */
export const fileSlug = (s: string) =>
  s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'report';

/** Save a string or Blob as a file via a temporary link. */
export const downloadFile = (content: string | Blob, filename: string, type = 'text/plain') => {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
