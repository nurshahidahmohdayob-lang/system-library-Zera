import React, { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { auth } from '@/src/lib/firebase';
import { MOCK_STUDENTS } from '@/src/lib/mockRegistry';
import { SyncPanel } from './SyncPanel';
import {
  SyncSummary,
  pause,
  crawlSandbox,
  crawlRegistry,
  fetchRegistryDetail,
  findExistingUser,
  updateUser,
  createUser,
  removeMockAccounts,
  friendlySyncError,
} from './directorySync';

const ENDPOINT = '/api/v1/students';
const DEFAULT_API_KEY = '22|TApEAT8FlLmQw60Oy4Q4Ki9q1S0aRR3fimVs4tT34044fa2e';

export const StudentSync: React.FC = () => {
  // Sync States
  const [useEmulator, setUseEmulator] = useState<boolean>(false);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>('https://zera-education.commun.cloud/api/v1');
  const [apiKey, setApiKey] = useState<string>(DEFAULT_API_KEY);
  const [showConfig, setShowConfig] = useState<boolean>(false);

  // Realtime Status Details
  const [syncLogs, setSyncLogs] = useState<string[]>([]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncDate, setLastSyncDate] = useState<Date | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Load configuration and previous sync stats on mount
  useEffect(() => {
    const savedEmulator = localStorage.getItem('zera_students_api_use_emulator');
    const savedBaseUrl = localStorage.getItem('zera_students_api_base_url');
    const savedApiKey = localStorage.getItem('zera_students_api_key');
    const savedLastSync = localStorage.getItem('zera_students_api_last_sync_time');

    setUseEmulator(savedEmulator === 'true');
    if (savedBaseUrl !== null) setApiBaseUrl(savedBaseUrl);
    if (savedApiKey !== null) {
      setApiKey(savedApiKey);
    } else {
      localStorage.setItem('zera_students_api_key', DEFAULT_API_KEY);
    }
    if (savedLastSync !== null) setLastSyncDate(new Date(parseInt(savedLastSync, 10)));

    // Passive clean up of mock student accounts having 'ST-' prefix
    removeMockAccounts('student', 'ST-', 'student');
  }, []);

  const saveSettings = () => {
    localStorage.setItem('zera_students_api_use_emulator', String(useEmulator));
    localStorage.setItem('zera_students_api_base_url', apiBaseUrl);
    localStorage.setItem('zera_students_api_key', apiKey);
    setShowConfig(false);
  };

  const addLog = (msg: string) => {
    setSyncLogs(prev => [...prev, `[${format(new Date(), 'HH:mm:ss')}] ${msg}`]);
  };

  const logSession = () => {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      addLog(`Database Session: Authorized client connected as ${currentUser.email || 'Anonymous'}`);
      return;
    }
    try {
      const localCreds = localStorage.getItem('zera_active_local_credentials');
      if (localCreds) {
        const parsed = JSON.parse(localCreds);
        addLog(`⚠️ Database Session: Offline simulated login as ${parsed.email || 'Admin'} (Not connected to active Cloud instance).`);
        return;
      }
    } catch {
      // fall through to unauthenticated
    }
    addLog(`⚠️ Database Session: Unauthenticated.`);
  };

  // The actual Sync Engine
  const performSync = async () => {
    if (isSyncing) return;
    const emulatorMode = useEmulator;
    const customBase = apiBaseUrl;
    const customKey = apiKey;

    setIsSyncing(true);
    setSyncSummary(null);
    setErrorMessage(null);
    setSyncLogs([]);

    addLog(`Initiating Student Directory Sync...`);
    addLog(`Mode: ${emulatorMode ? 'Zera School API Sandbox Emulator' : 'External School API Client'}`);
    logSession();

    try {
      let studentsToProcess: any[];
      if (emulatorMode) {
        studentsToProcess = await crawlSandbox(MOCK_STUDENTS, 50, ENDPOINT, 'Student', addLog);
      } else {
        // Filter ONLY active student status (status === 1) from the raw result
        studentsToProcess = await crawlRegistry({
          endpoint: ENDPOINT, label: 'Student', base: customBase, key: customKey, bearer: false,
          isActive: (s) => s.status === 1, addLog,
        });
        addLog(`Successfully completed retrieving all student records (${studentsToProcess.length} total found).`);
      }

      let createdCount = 0;
      let updatedCount = 0;
      let failedCount = 0;

      addLog(`Reconciling Firestore library accounts & fetching detailed API records...`);

      for (const student of studentsToProcess) {
        // Per-record guard: a failure on one student (a Firestore error, a bad
        // record) must NOT abort the whole sync and drop every student processed
        // after it (e.g. those on the last page). Log and move on.
        try {
          // Fetch detailed profile GET /api/v1/students/{student} to get cohort & date_of_birth fields
          const detailed = await fetchRegistryDetail(ENDPOINT, student, customBase, customKey, false);

          // Commun/SSO nests the name under a `name` object ({ name: { first_name, ... } });
          // the mock/legacy shape puts those keys at the top level. Support both, and
          // mirror the SSO composeName() preference order so real names come through.
          const nm = (detailed.name && typeof detailed.name === 'object') ? detailed.name : detailed;
          const personName =
            nm.nric_name ||
            (nm.first_name && nm.last_name && `${nm.first_name} ${nm.last_name}`) ||
            nm.preferred_name || nm.first_name ||
            (typeof detailed.name === 'string' ? detailed.name : '') ||
            detailed.full_name ||
            (detailed.email ? detailed.email.split('@')[0] : '') ||
            'Unknown';
          const studentIdStr = detailed.id !== undefined && detailed.id !== null ? String(detailed.id).trim() : '';
          addLog(`Processing: [ID: ${studentIdStr}] ${personName}...`);

          // Match existing user by studentId (or fallback to email if studentId is not in the database)
          const existing = await findExistingUser(studentIdStr, detailed.email);
          const mappedGrade = detailed.class || detailed.grade || '';

          /**
           * Which class value survives this sync.
           *
           * Two ways the registry used to destroy a correct value. It sends a
           * teacher's name in the class field for some pupils ("Coach Xiaobai"),
           * so a librarian's correction was undone on the next run; and when it
           * sends nothing at all, writing that through blanked a class the school
           * had already recorded.
           *
           * So a class corrected in the app is kept (classOverride, set by the
           * member form), and an empty value from the registry never overwrites
           * one already stored. Everyone else still tracks Commun as before.
           */
          const resolvedGrade = existing?.data.classOverride
            ? (existing.data.grade ?? '')
            : (mappedGrade || existing?.data.grade || '');

          const profile = {
            name: personName,
            email: detailed.email || '',
            role: 'student',
            studentId: studentIdStr,
            grade: resolvedGrade,
            phoneNumber: detailed.phone || '',
            status: detailed.status || 'active',
            gender: detailed.gender || 'unspecified',
            cohort: detailed.cohort || '2025/2026',
            dateOfBirth: detailed.date_of_birth || '',
            syncSource: emulatorMode ? 'Sandbox Emulator' : 'School API Endpoint',
            lastSyncedAt: new Date().toISOString()
          };

          if (existing) {
            await updateUser(existing.id, profile);
            updatedCount++;
            addLog(`✓ Updated account database profile for STID ${studentIdStr}.`);
          } else {
            await createUser({
              ...profile,
              activeLoansCount: 0,
              createdAt: new Date().toISOString(),
              barcode: `ST-${studentIdStr.replace(/[^0-9a-zA-Z]/g, '')}` // unique serial
            });
            createdCount++;
            addLog(`+ Created brand new library profile for STID ${studentIdStr}.`);
          }
        } catch (recErr: any) {
          failedCount++;
          addLog(`⚠ Could not sync student [ID ${student.id}] — ${recErr?.message || 'unexpected error'}. Continuing with the rest.`);
        }

        // Brief timeout to let logs update nicely in real-time
        await pause(20);
      }

      const finishTime = Date.now();
      setLastSyncDate(new Date(finishTime));
      localStorage.setItem('zera_students_api_last_sync_time', String(finishTime));

      setSyncSummary({
        processed: studentsToProcess.length,
        created: createdCount,
        updated: updatedCount,
        skipped: failedCount
      });

      if (failedCount > 0) {
        addLog(`Note: ${failedCount} record(s) failed individually and were skipped (the rest synced).`);
      }
      addLog(`Student Directory Synchronization Completed Wisely!`);
    } catch (err: any) {
      console.error(err);
      const friendlyError = friendlySyncError(err, emulatorMode, "An unexpected error occurred during student API synchronization.");
      setErrorMessage(friendlyError);
      addLog(`❌ Sync Aborted: ${friendlyError}`);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <SyncPanel
      label="Student"
      endpoint={ENDPOINT}
      createdNoun="members"
      useEmulator={useEmulator}
      setUseEmulator={setUseEmulator}
      apiBaseUrl={apiBaseUrl}
      setApiBaseUrl={setApiBaseUrl}
      apiKey={apiKey}
      setApiKey={setApiKey}
      showConfig={showConfig}
      setShowConfig={setShowConfig}
      isSyncing={isSyncing}
      lastSyncDate={lastSyncDate}
      syncSummary={syncSummary}
      errorMessage={errorMessage}
      syncLogs={syncLogs}
      onSync={performSync}
      onSaveSettings={saveSettings}
    />
  );
};
