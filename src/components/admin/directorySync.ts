/**
 * Shared plumbing for the Student and Staff directory sync screens: crawling the
 * school registry (live via the server proxy, or the built-in sandbox), matching
 * registry records to library accounts, and turning failures into readable text.
 * Each screen keeps its own field mapping and matching rules.
 */
import {
  collection,
  getDocs,
  query,
  where,
  doc,
  updateDoc,
  addDoc,
  deleteDoc,
  QueryConstraint,
  DocumentData,
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { handleFirestoreError, OperationType } from '@/src/lib/firestoreErrors';

export type SyncSummary = { processed: number; created: number; updated: number; skipped: number };
export type AddLog = (msg: string) => void;

export const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Query string for the server's registry proxy (/api/v1/students|staff).
const proxyParams = (base: string, key: string, page?: number) => {
  const params = new URLSearchParams();
  if (base) params.append('api_url', base);
  if (key) params.append('key', key);
  if (page !== undefined) params.append('page', String(page));
  return params.toString();
};

const bearerHeaders = (key: string, bearer: boolean): Record<string, string> =>
  bearer && key ? { Authorization: `Bearer ${key}` } : {};

/** Page through the built-in sandbox registry, logging like a real crawl. */
export async function crawlSandbox<T>(items: T[], perPage: number, endpoint: string, label: string, addLog: AddLog): Promise<T[]> {
  const totalPages = Math.ceil(items.length / perPage);
  addLog(`Initiating emulated paginated crawl across ${totalPages} pages...`);
  const out: T[] = [];
  for (let page = 1; page <= totalPages; page++) {
    addLog(`Contacting GET ${endpoint}?page=${page}...`);
    await pause(150);
    const pageItems = items.slice((page - 1) * perPage, page * perPage);
    addLog(`Successfully retrieved ${label} Page ${page} list (${pageItems.length} records found).`);
    out.push(...pageItems);
  }
  return out;
}

/**
 * Page through the live registry via the server proxy, keeping only records
 * `isActive` accepts. Stops on an empty page, the last page, a null next link,
 * a short page with no pagination cues, or a 20-page safety ceiling.
 */
export async function crawlRegistry(opts: {
  endpoint: string;
  label: string;
  base: string;
  key: string;
  bearer: boolean;
  isActive: (record: any) => boolean;
  addLog: AddLog;
}): Promise<any[]> {
  const { endpoint, label, base, key, bearer, isActive, addLog } = opts;
  const out: any[] = [];
  let currentPage = 1;

  while (true) {
    const fetchUrl = `${window.location.origin}${endpoint}?${proxyParams(base, key, currentPage)}`;
    addLog(`Calling School Endpoint (Page ${currentPage}): ${base || window.location.origin}${endpoint}?page=${currentPage}...`);

    const response = await fetch(fetchUrl, {
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', ...bearerHeaders(key, bearer) },
    });
    if (!response.ok) {
      throw new Error(`Endpoint returned HTTP ${response.status} ${response.statusText} at page ${currentPage}`);
    }

    const payload = await response.json();
    if (!payload || !Array.isArray(payload.data)) {
      throw new Error(`Invalid API Response at page ${currentPage}. Payload must return an object with a 'data' array.`);
    }

    const active = payload.data.filter(isActive);
    addLog(`Successfully retrieved ${label} Page ${currentPage} list (${active.length} active/current profiles out of ${payload.data.length} records).`);
    if (payload.data.length === 0) break;
    out.push(...active);

    const lastPage = payload.last_page || payload.meta?.last_page;
    const nextPageUrl = payload.next_page_url || payload.links?.next;
    if (lastPage && currentPage >= lastPage) break;
    if (nextPageUrl === null || nextPageUrl === false) break;
    // A short page with no pagination cues is the only page.
    if (!lastPage && !nextPageUrl && payload.data.length < (payload.per_page || 15)) break;

    currentPage++;
    if (currentPage > 20) {
      addLog(`Pagination safety ceiling of 20 pages reached.`);
      break;
    }
  }
  return out;
}

/** GET {endpoint}/{id} for the full profile; falls back to the list record. */
export async function fetchRegistryDetail(endpoint: string, record: any, base: string, key: string, bearer: boolean): Promise<any> {
  try {
    const res = await fetch(`${window.location.origin}${endpoint}/${record.id}?${proxyParams(base, key)}`, {
      headers: bearerHeaders(key, bearer),
    });
    if (res.ok) {
      const rich = await res.json();
      if (rich && rich.id === record.id) return rich;
      if (rich?.data && rich.data.id === record.id) return rich.data;
    }
  } catch (err) {
    console.warn(`Enrichment failed for ${record.id}:`, err);
  }
  return { ...record };
}

/** Run a Firestore call, routing any failure through handleFirestoreError. */
async function guarded<T>(op: OperationType, path: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    handleFirestoreError(error, op, path);
    throw error;
  }
}

/** Find the library account for a registry record: by school ID first, then email. */
export async function findExistingUser(
  schoolId: string,
  email: string | undefined,
  extra: QueryConstraint[] = [],
): Promise<{ id: string; data: DocumentData } | null> {
  const users = collection(db, 'users');
  const idSnap = await guarded(OperationType.LIST, `users?studentId=${schoolId}`,
    () => getDocs(query(users, where('studentId', '==', schoolId), ...extra)));
  if (!idSnap.empty) return { id: idSnap.docs[0].id, data: idSnap.docs[0].data() };
  if (!email) return null;
  const emailSnap = await guarded(OperationType.LIST, `users?email=${email}`,
    () => getDocs(query(users, where('email', '==', email), ...extra)));
  return emailSnap.empty ? null : { id: emailSnap.docs[0].id, data: emailSnap.docs[0].data() };
}

export const updateUser = (id: string, payload: Record<string, any>) =>
  guarded(OperationType.UPDATE, `users/${id}`, () => updateDoc(doc(db, 'users', id), payload));

export const createUser = (payload: Record<string, any>) =>
  guarded(OperationType.CREATE, `users/new`, () => addDoc(collection(db, 'users'), payload));

/** Background cleanup of old sandbox accounts (school IDs like ST-/SF-). */
export async function removeMockAccounts(role: string, idPrefix: string, label: string) {
  try {
    const snap = await getDocs(query(collection(db, 'users'), where('role', '==', role)));
    const mocks = snap.docs.filter(d => {
      const id = d.data().studentId;
      return typeof id === 'string' && id.startsWith(idPrefix);
    });
    for (const d of mocks) {
      console.log(`[Mock Cleanup] Removing mock ${label} record ${d.id} (${d.data().name})`);
      await deleteDoc(d.ref);
    }
  } catch (err) {
    console.warn("[Mock Cleanup] Non-critical background cleanup task skipped/failed:", err);
  }
}

/** Turn a sync failure into a message an admin can act on. */
export function friendlySyncError(err: any, emulatorMode: boolean, fallback: string): string {
  const rawMsg: string = err?.message || fallback;
  let msg = rawMsg;
  if (rawMsg.trim().startsWith('{')) {
    try {
      msg = JSON.parse(rawMsg).error || msg;
    } catch {
      // not a JSON diagnostic; show as-is
    }
  }
  const permissionDenied = err?.code === 'permission-denied' || /permission|insufficient/i.test(rawMsg);

  if (!emulatorMode && (msg.includes('Failed to fetch') || msg.includes('NetworkError'))) {
    return "Network / CORS block detected on external Endpoint. We advise toggling back to 'Sandbox Emulator Mode' to experience the sync workflow live in the preview environment.";
  }
  if (permissionDenied) {
    return "Missing or insufficient permissions. Please verify that your Admin session is active (e.g. login with standard admin 'nurshahidahmohdayob@gmail.com') and that security rules and database are successfully deployed.";
  }
  return msg;
}
