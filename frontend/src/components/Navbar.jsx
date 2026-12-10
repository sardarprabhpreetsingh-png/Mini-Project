import React from 'react';
import { Mic, Sliders, History, Sun, Moon } from 'lucide-react';

export default function Navbar({
  health,
  activeView = 'practice',
  onNavigate,
  historyCount = 0,
  theme = 'dark',
  onToggleTheme,
  onOpenSettings,
}) {
  const isOnline = health?.status === 'online';
  const hasGemini = health?.gemini_configured;
  const isLight = theme === 'light';

  return (
    <nav className="navbar">
      <div className="navbar-inner">
        <a
          href="/"
          className="brand-logo"
          onClick={(e) => {
            e.preventDefault();
            onNavigate?.('practice');
          }}
        >
          <div className="logo-icon-wrap">
            <Mic size={22} />
          </div>
          <div>
            <span className="brand-name">SpeakSense</span>
            <span className="brand-badge">AI COACH</span>
          </div>
        </a>

        {/* Main Navigation */}
        <div className="nav-links" role="navigation" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-link-btn ${activeView === 'practice' ? 'active' : ''}`}
            onClick={() => onNavigate?.('practice')}
          >
            <Mic size={15} />
            <span>Practice</span>
          </button>
          <button
            type="button"
            className={`nav-link-btn ${activeView === 'history' ? 'active' : ''}`}
            onClick={() => onNavigate?.('history')}
          >
            <History size={15} />
            <span>Speech History</span>
            {historyCount > 0 && (
              <span className="nav-count-pill">{historyCount}</span>
            )}
          </button>
        </div>

        <div className="nav-actions">
          <div
            className="api-status-pill"
            title={
              isOnline
                ? hasGemini
                  ? `Gemini AI (${health?.gemini_model || 'Active'}) & Whisper Ready`
                  : 'Whisper Ready (Heuristic Engine Active)'
                : 'Backend Offline'
            }
          >
            <span className={`status-dot ${isOnline ? '' : 'offline'}`} />
            <span className="api-status-label">
              {!isOnline
                ? 'Backend Offline'
                : hasGemini
                ? health?.gemini_model
                  ? `Gemini (${health.gemini_model})`
                  : 'Gemini AI Active'
                : 'Whisper STT Ready'}
            </span>
          </div>

          <button
            type="button"
            className="theme-toggle-btn"
            onClick={onToggleTheme}
            aria-label={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
          >
            {isLight ? <Moon size={16} /> : <Sun size={16} />}
            <span className="theme-toggle-label">{isLight ? 'Dark' : 'Light'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenSettings}
            title="Configure filler words and speech targets"
          >
            <Sliders size={15} />
            <span>Filler Settings</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
