import React, { useState, useEffect } from 'react';
import { where } from 'firebase/firestore';
import { format } from 'date-fns';
import { BarcodeService } from '@/src/services/BarcodeService';
import { MOCK_STAFF } from '@/src/lib/mockRegistry';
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

const ENDPOINT = '/api/v1/staff';

export const StaffSync: React.FC = () => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [useEmulator, setUseEmulator] = useState(false); // Default to live server as specified
  const [showConfig, setShowConfig] = useState(false);
  const [apiBaseUrl, setApiBaseUrl] = useState('https://zera-education.commun.cloud/api/v1');
  const [apiKey, setApiKey] = useState('23|IUgdvUdK3yUfa7IFGy3FC5ZkWAYc4E5uYYDTyTqV544970de');

  const [syncLogs, setSyncLogs] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(null);
  const [lastSyncDate, setLastSyncDate] = useState<Date | null>(null);

  useEffect(() => {
    // Load local settings if any
    const storedBase = localStorage.getItem('zera_staff_api_base');
    const storedKey = localStorage.getItem('zera_staff_api_key');
    const storedEmu = localStorage.getItem('zera_staff_api_use_emulator');
    const storedLastTime = localStorage.getItem('zera_staff_api_last_sync_time');

    if (storedBase) setApiBaseUrl(storedBase);
    if (storedKey) setApiKey(storedKey);
    if (storedEmu) setUseEmulator(storedEmu === 'true');
    if (storedLastTime) setLastSyncDate(new Date(parseInt(storedLastTime, 10)));

    // Passive clean up of mock teacher accounts having 'SF-' prefix
    removeMockAccounts('teacher', 'SF-', 'teacher');
  }, []);

  const addLog = (message: string) => {
    setSyncLogs(prev => [...prev, `[${format(new Date(), 'HH:mm:ss')}] ${message}`]);
  };

  const saveSettings = () => {
    localStorage.setItem('zera_staff_api_base', apiBaseUrl);
    localStorage.setItem('zera_staff_api_key', apiKey);
    localStorage.setItem('zera_staff_api_use_emulator', String(useEmulator));
    setShowConfig(false);
    addLog("✓ Synchronization channel configuration successfully saved locally.");
  };

  const performSync = async () => {
    if (isSyncing) return;

    setIsSyncing(true);
    setErrorMessage(null);
    setSyncSummary(null);
    setSyncLogs([]);

    const customBase = apiBaseUrl.trim();
    const customKey = apiKey.trim();
    const emulatorMode = useEmulator;

    addLog(`🔄 Staff Sync Engine Booting (API Version: v1)...`);
    addLog(`System Role: Faculty / Teacher directories synchronization.`);

    if (emulatorMode) {
      addLog(`Connecting with local Sandbox Emulator database...`);
    } else {
      addLog(`Locating authentication key headers...`);
      if (!customKey) {
        setErrorMessage("Setup Block: Requires authorization token keys to contact GET /api/v1/staff.");
        setIsSyncing(false);
        return;
      }
    }

    try {
      let staffToProcess: any[];
      if (emulatorMode) {
        staffToProcess = await crawlSandbox(MOCK_STAFF, 5, ENDPOINT, 'Staff', addLog);
      } else {
        staffToProcess = await crawlRegistry({
          endpoint: ENDPOINT, label: 'Staff', base: customBase, key: customKey, bearer: true,
          isActive: (s) => s.status === 'active', addLog,
        });
        addLog(`Successfully completed retrieving all staff records (${staffToProcess.length} total found).`);
      }

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;

      addLog(`Reconciling Firestore library accounts & fetching detailed API records...`);

      for (const staff of staffToProcess) {
        // Skip inactive staff — only import currently-active teachers.
        if (staff.status && String(staff.status).toLowerCase() !== 'active') {
          skippedCount++;
          addLog(`Skipping inactive staff [ID: ${staff.id}] ${(staff.nric_name || `${staff.first_name || ''} ${staff.last_name || ''}`).trim()}`);
          continue;
        }

        // Per-record guard: a failure on one staff member (a Firestore error,
        // a bad record) must NOT abort the whole sync and drop every teacher
        // processed after it (e.g. those on the last page). Log and move on.
        try {
          const detailed = await fetchRegistryDetail(ENDPOINT, staff, customBase, customKey, true);

          // Commun/SSO nests the name under a `name` object ({ name: { first_name, ... } });
          // the mock/legacy shape puts those keys at the top level. Support both, and
          // mirror the SSO composeName() preference order so real names come through.
          const nm = (detailed.name && typeof detailed.name === 'object') ? detailed.name : detailed;
          const personName =
            nm.preferred_name ||
            nm.nric_name ||
            (nm.first_name && nm.last_name && `${nm.first_name} ${nm.last_name}`) ||
            nm.first_name ||
            (typeof detailed.name === 'string' ? detailed.name : '') ||
            detailed.full_name ||
            (detailed.email ? detailed.email.split('@')[0] : '') ||
            'Unknown';
          const staffIdStr = detailed.id !== undefined && detailed.id !== null ? String(detailed.id).trim() : '';
          addLog(`Processing: [ID: ${staffIdStr}] ${personName}...`);

          // Match existing user by studentId (as unique school ID field) and role == teacher
          const existing = await findExistingUser(staffIdStr, detailed.email, [where('role', '==', 'teacher')]);

          const profile = {
            name: personName,
            email: detailed.email || '',
            role: 'teacher',
            studentId: staffIdStr,
            department: detailed.job_title || 'Faculty',
            phoneNumber: detailed.phone || '',
            status: detailed.status || 'active',
            syncSource: emulatorMode ? 'Sandbox Emulator' : 'School API Endpoint',
            lastSyncedAt: new Date().toISOString()
          };

          if (existing) {
            await updateUser(existing.id, profile);
            updatedCount++;
            addLog(`✓ Updated teacher database profile for SFID ${staffIdStr}.`);
          } else {
            // Generate sequence barcode if possible
            let assignedBarcode = `SF-${staffIdStr.replace(/[^0-9a-zA-Z]/g, '')}`;
            try {
              assignedBarcode = (await BarcodeService.generateNextBarcode('staff')) || assignedBarcode;
            } catch (barErr) {
              console.warn("Could not generate sequence barcode during sync, using safe defaults:", barErr);
            }

            await createUser({
              ...profile,
              activeLoansCount: 0,
              createdAt: new Date().toISOString(),
              barcode: assignedBarcode
            });
            createdCount++;
            addLog(`+ Created brand new library profile for SFID ${staffIdStr}.`);
          }
        } catch (recErr: any) {
          failedCount++;
          addLog(`⚠ Could not sync staff [ID ${staff.id}] — ${recErr?.message || 'unexpected error'}. Continuing with the rest.`);
        }

        await pause(20);
      }

      const finishTime = Date.now();
      setLastSyncDate(new Date(finishTime));
      localStorage.setItem('zera_staff_api_last_sync_time', String(finishTime));

      setSyncSummary({
        processed: staffToProcess.length,
        created: createdCount,
        updated: updatedCount,
        skipped: skippedCount + failedCount
      });

      if (failedCount > 0) {
        addLog(`Note: ${failedCount} record(s) failed individually and were skipped (the rest synced).`);
      }
      addLog(`Staff Directory Synchronization Completed Successfully!`);
    } catch (err: any) {
      console.error(err);
      const friendlyError = friendlySyncError(err, emulatorMode, "An unexpected error occurred during staff API synchronization.");
      setErrorMessage(friendlyError);
      addLog(`❌ Sync Aborted: ${friendlyError}`);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <SyncPanel
      label="Staff"
      endpoint={ENDPOINT}
      createdNoun="teachers"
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
