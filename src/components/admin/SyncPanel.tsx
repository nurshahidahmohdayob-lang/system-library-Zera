import React from 'react';
import { RefreshCw, Settings, Database, CheckCircle, AlertTriangle, Calendar, Server } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format } from 'date-fns';
import { cn } from '@/src/lib/utils';
import type { SyncSummary } from './directorySync';

interface SyncPanelProps {
  label: string;          // "Student" | "Staff"
  endpoint: string;       // registry route shown in the config hint
  createdNoun: string;    // what newly created accounts are called in the summary
  useEmulator: boolean;
  setUseEmulator: (v: boolean) => void;
  apiBaseUrl: string;
  setApiBaseUrl: (v: string) => void;
  apiKey: string;
  setApiKey: (v: string) => void;
  showConfig: boolean;
  setShowConfig: (v: boolean) => void;
  isSyncing: boolean;
  lastSyncDate: Date | null;
  syncSummary: SyncSummary | null;
  errorMessage: string | null;
  syncLogs: string[];
  onSync: () => void;
  onSaveSettings: () => void;
}

/** Header, settings drawer, summary and log console shared by the directory sync screens. */
export const SyncPanel: React.FC<SyncPanelProps> = ({
  label, endpoint, createdNoun,
  useEmulator, setUseEmulator, apiBaseUrl, setApiBaseUrl, apiKey, setApiKey,
  showConfig, setShowConfig, isSyncing, lastSyncDate, syncSummary, errorMessage, syncLogs,
  onSync, onSaveSettings,
}) => {
  return (
    <div className="w-full bg-white border-2 border-natural-border p-6 rounded-[36px] shadow-sm mb-8 relative overflow-hidden">
      {/* Background aesthetics */}
      <div className="absolute right-0 top-0 w-32 h-32 bg-zera-emerald/5 rounded-full blur-2xl pointer-events-none" />
      
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-zera-emerald/10 border border-zera-emerald/20 flex items-center justify-center text-zera-emerald">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-zera-emerald">Official School Integration</p>
              <h4 className="font-serif text-lg font-black text-natural-text">{label} Directory Sync Engine</h4>
            </div>
          </div>
          
          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs font-bold text-natural-muted">
            <span className="flex items-center gap-1.5 bg-natural-bg px-2.5 py-1 rounded-lg border border-natural-border">
              <Server className="w-3.5 h-3.5 text-natural-muted" />
              Source: <span className="font-black text-natural-text">{useEmulator ? "API Sandbox Emulator" : "School REST API"}</span>
            </span>
            
            <span className="flex items-center gap-1.5 bg-natural-bg px-2.5 py-1 rounded-lg border border-natural-border">
              <Calendar className="w-3.5 h-3.5 text-natural-muted" />
              Sync Mode: <span className="font-black text-zera-emerald uppercase text-[10px] tracking-wide">Strictly Manual (Routine/Action)</span>
            </span>

            {lastSyncDate && (
              <span className="flex items-center gap-1 bg-natural-bg px-2.5 py-1 rounded-lg border border-natural-border leading-none">
                Last Synced: <span className="font-extrabold text-natural-text">{format(lastSyncDate, 'MMM d, h:mm a')}</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowConfig(!showConfig)}
            className="p-3 bg-natural-bg hover:bg-natural-border rounded-2xl cursor-pointer transition-colors border border-natural-border hover:shadow-inner"
            title="Configure API Settings"
          >
            <Settings className="w-4 h-4 text-natural-text" />
          </button>
          
          <button
            onClick={onSync}
            disabled={isSyncing}
            className={cn(
              "px-5 py-3 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center gap-2 cursor-pointer transition-all shadow-md active:scale-95 disabled:opacity-50",
              isSyncing ? "bg-natural-bg text-natural-muted border border-natural-border" : "bg-zera-emerald text-white hover:bg-zera-emerald-dark"
            )}
          >
            <RefreshCw className={cn("w-4 h-4", isSyncing && "animate-spin")} />
            {isSyncing ? "Syncing..." : "Sync Directory"}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {/* Setup and Configuration Menu */}
        {showConfig && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="border-t border-natural-border mt-6 pt-6 overflow-hidden"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-natural-bg/50 p-6 rounded-3xl border border-natural-border mb-4">
              <div className="space-y-4">
                <h5 className="font-serif font-black text-sm text-natural-text">Integration Mode Selection:</h5>
                
                <div className="flex gap-4">
                  <button 
                    onClick={() => setUseEmulator(true)}
                    className={cn(
                      "flex-1 p-4 rounded-2xl border-2 text-left cursor-pointer transition-all",
                      useEmulator 
                        ? "bg-white border-zera-emerald text-zera-emerald shadow-sm"
                        : "bg-white border-natural-border text-natural-muted"
                    )}
                  >
                    <p className="font-black text-xs uppercase tracking-wider mb-0.5">Sandbox Emulator</p>
                    <p className="text-[10px] font-bold leading-normal">Simulate the official school {label.toLowerCase()} REST API with secure authentic presets.</p>
                  </button>
                  <button 
                    onClick={() => setUseEmulator(false)}
                    className={cn(
                      "flex-1 p-4 rounded-2xl border-2 text-left cursor-pointer transition-all",
                      !useEmulator 
                        ? "bg-white border-zera-emerald text-zera-emerald shadow-sm"
                        : "bg-white border-natural-border text-natural-muted"
                    )}
                  >
                    <p className="font-black text-xs uppercase tracking-wider mb-0.5">Live Connection</p>
                    <p className="text-[10px] font-bold leading-normal">Connect via HTTPS to your pre-authorized server endpoints directly.</p>
                  </button>
                </div>

                <div className="flex flex-col gap-1.5 bg-white p-4 rounded-2xl border border-natural-border">
                  <span className="text-xs font-black text-natural-text">Manual Action-Driven Pipeline Only</span>
                  <span className="text-[10px] font-bold text-natural-muted leading-relaxed">
                    Automated background timers and idle sync-on-mount triggers have been disabled to prevent overwriting of library records during concurrent administrator sessions. Directory updates will execute strictly upon clicking "Sync Directory".
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                <h5 className="font-serif font-black text-sm text-natural-text">Live Server Endpoint Settings:</h5>
                
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-natural-muted block pl-1">API Base URL</label>
                  <input
                    type="text"
                    disabled={useEmulator}
                    placeholder="https://your-school.org"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    className="w-full p-3.5 bg-white border border-natural-border rounded-xl text-xs font-bold focus:ring-2 focus:ring-zera-emerald outline-none disabled:opacity-50"
                  />
                  <p className="text-[9px] text-natural-muted italic leading-normal px-1">Defaults to current domain routing of {endpoint}.</p>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-natural-muted block pl-1">Authorization Bearer Token / API Key</label>
                  <input
                    type="password"
                    disabled={useEmulator}
                    placeholder="eyJhbGciOiJIUzI1Ni..."
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="w-full p-3.5 bg-white border border-natural-border rounded-xl text-xs font-bold focus:ring-2 focus:ring-zera-emerald outline-none disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3.5">
              <button 
                onClick={() => setShowConfig(false)}
                className="px-5 py-2.5 bg-white hover:bg-natural-bg rounded-xl text-xs font-bold text-natural-muted border border-natural-border cursor-pointer"
              >
                Dismiss
              </button>
              <button 
                onClick={onSaveSettings}
                className="px-5 py-2.5 bg-zera-emerald hover:bg-zera-emerald-dark rounded-xl text-xs font-black text-white hover:shadow-md cursor-pointer uppercase tracking-wider"
              >
                Apply Configurations
              </button>
            </div>
          </motion.div>
        )}

        {/* Sync Progress Logs / Summaries */}
        {(isSyncing || syncSummary || errorMessage) && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="border-t border-natural-border mt-5 pt-5 space-y-4"
          >
            {/* Sync Summary Banner */}
            {syncSummary && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-3xl flex items-start gap-3 text-xs text-emerald-800 font-medium">
                <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-extrabold text-emerald-950 mb-1">{label} Sync Database Update Complete!</p>
                  <p className="leading-relaxed text-emerald-900">
                    Processed <span className="font-bold text-emerald-950">{syncSummary.processed}</span> profiles from the {label.toLowerCase()} registry list: 
                    added <span className="font-black text-emerald-950">+{syncSummary.created} new {createdNoun}</span> to library custody and 
                    updated details for <span className="font-black text-emerald-950">{syncSummary.updated} matched records</span>.
                  </p>
                </div>
              </div>
            )}

            {/* Error Message */}
            {errorMessage && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-3xl flex items-start gap-3 text-xs text-amber-800 font-medium">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-extrabold text-amber-950 mb-1">Synchronization Interrupted</p>
                  <p className="leading-relaxed text-amber-900">{errorMessage}</p>
                </div>
              </div>
            )}

            {/* Simulated scroll logs console */}
            <div className="bg-neutral-text text-white/90 p-4 rounded-3xl font-mono text-[10px] space-y-1.5 max-h-[160px] overflow-y-auto shadow-inner leading-relaxed">
              {syncLogs.map((log, index) => (
                <div key={index} className={cn(
                  "truncate",
                  log.includes('✓') && "text-emerald-400",
                  log.includes('+') && "text-blue-300",
                  log.includes('❌') && "text-red-400"
                )}>
                  {log}
                </div>
              ))}
              {isSyncing && (
                <div className="flex items-center gap-1.5 text-zera-yellow mt-2 font-black">
                  <div className="w-1.5 h-1.5 bg-zera-yellow rounded-full animate-ping" />
                  Writing transaction logs sequence...
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
