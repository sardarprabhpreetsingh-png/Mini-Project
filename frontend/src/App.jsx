import React, { useState, useEffect, useCallback } from 'react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import AudioUpload from './components/AudioUpload';
import ProcessingView from './components/ProcessingView';
import Dashboard from './components/Dashboard';
import HistoryView from './components/HistoryView';
import SettingsModal from './components/SettingsModal';
import Footer from './components/Footer';
import { fetchHealth, fetchSampleList, analyzeAudioFile, downloadSampleFile } from './utils/api';
import {
  buildHistoryEntry,
  clearAllSessions,
  deleteSession,
  getAllSessions,
  renameSession,
  saveSession,
  updateSessionFeedback,
} from './utils/historyStorage';
import { applyTheme, getInitialTheme } from './utils/theme';
import { AlertCircle, X } from 'lucide-react';

const INITIAL_FILLERS = [
  'um', 'uh', 'erm', 'er', 'hmm', 'basically', 'actually',
  'literally', 'you know', 'i mean', 'sort of', 'kind of',
  'like', 'ah', 'honestly', 'right', 'to be honest'
];

export default function App() {
  const [theme, setTheme] = useState(() => getInitialTheme());
  const [activeView, setActiveView] = useState('practice'); // 'practice' | 'history'

  const [health, setHealth] = useState(null);
  const [samples, setSamples] = useState([]);
  const [customFillers, setCustomFillers] = useState(INITIAL_FILLERS);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [activeAudioUrl, setActiveAudioUrl] = useState(null);
  const [globalError, setGlobalError] = useState('');

  // Speech History state
  const [sessions, setSessions] = useState([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [selectedHistorySession, setSelectedHistorySession] = useState(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Initial load: backend health, sample clips, and persisted speech history
  useEffect(() => {
    async function loadInitialData() {
      const [healthData, samplesData, savedSessions] = await Promise.all([
        fetchHealth(),
        fetchSampleList(),
        getAllSessions().catch((err) => {
          setHistoryError(err.message || 'Could not load saved history.');
          return [];
        }),
      ]);

      setHealth(healthData);
      if (healthData?.default_fillers && Array.isArray(healthData.default_fillers)) {
        setCustomFillers(healthData.default_fillers);
      }

      setSamples(samplesData?.samples || []);
      setSessions(savedSessions || []);
      setIsHistoryLoading(false);
    }
    loadInitialData();
  }, []);

  const handleAnalyze = async (file) => {
    setGlobalError('');
    setIsProcessing(true);
    setActiveView('practice');
    setSelectedHistorySession(null);

    try {
      if (activeAudioUrl) {
        URL.revokeObjectURL(activeAudioUrl);
      }
      const audioUrl = URL.createObjectURL(file);
      setActiveAudioUrl(audioUrl);

      const result = await analyzeAudioFile({
        file,
        customFillers,
      });

      setAnalysisResult(result);

      // Automatically persist completed analysis session once (without raw audio)
      try {
        const entry = buildHistoryEntry(result);
        const savedEntry = await saveSession(entry);
        setActiveSessionId(savedEntry.id);
        setSessions((prev) => [savedEntry, ...prev.filter((s) => s.id !== savedEntry.id)]);
      } catch (saveErr) {
        console.warn('Could not persist history session:', saveErr);
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Analysis error:', err);
      setGlobalError(err.message || 'An unexpected error occurred during speech analysis.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    if (activeAudioUrl) {
      URL.revokeObjectURL(activeAudioUrl);
      setActiveAudioUrl(null);
    }
    setAnalysisResult(null);
    setActiveSessionId(null);
    setSelectedHistorySession(null);
    setActiveView('practice');
    setGlobalError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (view) => {
    setGlobalError('');
    if (view === 'history') {
      setActiveView('history');
      setSelectedHistorySession(null);
    } else {
      setActiveView('practice');
      setSelectedHistorySession(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleQuickSample = async () => {
    if (samples && samples.length > 0) {
      try {
        const file = await downloadSampleFile(samples[0].filename);
        handleAnalyze(file);
      } catch (err) {
        setGlobalError('Failed to load demo recording: ' + err.message);
      }
    } else {
      handleScrollToUpload();
    }
  };

  const handleScrollToUpload = () => {
    const el = document.getElementById('upload-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleFeedbackUpdated = async (newFeedback) => {
    if (analysisResult) {
      setAnalysisResult({
        ...analysisResult,
        feedback: newFeedback,
      });
      if (activeSessionId) {
        const updated = await updateSessionFeedback(activeSessionId, newFeedback).catch(() => null);
        if (updated) {
          setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        }
      }
    }
  };

  const handleSelectHistorySession = useCallback((session) => {
    setSelectedHistorySession(session);
    setActiveView('history');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleRenameHistorySession = useCallback(async (id, newTitle) => {
    const updated = await renameSession(id, newTitle);
    setSessions((prev) => prev.map((s) => (s.id === id ? updated : s)));
    setSelectedHistorySession((prev) => (prev && prev.id === id ? updated : prev));
  }, []);

  const handleDeleteHistorySession = useCallback(async (id) => {
    await deleteSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
    setSelectedHistorySession((prev) => (prev && prev.id === id ? null : prev));
    if (activeSessionId === id) {
      setActiveSessionId(null);
    }
  }, [activeSessionId]);

  const handleClearAllHistory = useCallback(async () => {
    await clearAllSessions();
    setSessions([]);
    setSelectedHistorySession(null);
    setActiveSessionId(null);
  }, []);

  return (
    <div className="app-container">
      <Navbar
        health={health}
        activeView={activeView}
        onNavigate={handleNavigate}
        historyCount={sessions.length}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main className="content-wrapper">
        {globalError && (
          <div className="alert-banner alert-danger" style={{ margin: '24px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <AlertCircle size={20} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: '0.95rem' }}>{globalError}</span>
            </div>
            <button
              onClick={() => setGlobalError('')}
              style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
            >
              <X size={18} />
            </button>
          </div>
        )}

        {activeView === 'history' ? (
          selectedHistorySession ? (
            <Dashboard
              result={{
                filename: selectedHistorySession.filename,
                transcript: selectedHistorySession.transcript,
                language: selectedHistorySession.language,
                segments: selectedHistorySession.segments,
                analysis: selectedHistorySession.analysis,
                feedback: selectedHistorySession.feedback,
              }}
              audioUrl={null}
              historySession={selectedHistorySession}
              onBackToHistory={() => setSelectedHistorySession(null)}
              onRenameSession={handleRenameHistorySession}
              onDeleteSession={handleDeleteHistorySession}
              onReset={handleReset}
            />
          ) : (
            <HistoryView
              sessions={sessions}
              isLoading={isHistoryLoading}
              error={historyError}
              onSelectSession={handleSelectHistorySession}
              onRenameSession={handleRenameHistorySession}
              onDeleteSession={handleDeleteHistorySession}
              onClearAll={handleClearAllHistory}
              onStartPractice={handleReset}
            />
          )
        ) : isProcessing ? (
          <ProcessingView />
        ) : analysisResult ? (
          <Dashboard
            result={analysisResult}
            audioUrl={activeAudioUrl}
            onReset={handleReset}
            onFeedbackUpdated={handleFeedbackUpdated}
          />
        ) : (
          <>
            <Hero
              onScrollToUpload={handleScrollToUpload}
              onQuickSample={handleQuickSample}
            />
            <AudioUpload
              onAnalyze={handleAnalyze}
              samples={samples}
              customFillers={customFillers}
            />
          </>
        )}
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        activeFillers={customFillers}
        onSaveFillers={(newFillers) => setCustomFillers(newFillers)}
      />

      <Footer />
    </div>
  );
}
