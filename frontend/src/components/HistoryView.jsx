import React, { useMemo, useState } from 'react';
import {
  History,
  Search,
  Trash2,
  Pencil,
  Check,
  X,
  Clock,
  Gauge,
  ShieldAlert,
  Calendar,
  ArrowUpDown,
  ChevronRight,
  Sparkles,
  AlertTriangle,
  Mic,
} from 'lucide-react';

function formatSessionDate(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Unknown date';
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function matchesDateFilter(iso, filterValue) {
  if (filterValue === 'all') return true;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return false;
  const now = new Date();

  if (filterValue === 'today') {
    return (
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate()
    );
  }

  const diffDays = (now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24);
  if (filterValue === '7days') return diffDays <= 7;
  if (filterValue === '30days') return diffDays <= 30;
  return true;
}

export default function HistoryView({
  sessions = [],
  isLoading = false,
  error = '',
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onClearAll,
  onStartPractice,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('newest'); // 'newest' | 'oldest'
  const [dateFilter, setDateFilter] = useState('all'); // 'all' | 'today' | '7days' | '30days'

  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmState, setConfirmState] = useState(null); // { type: 'single' | 'all', id?, title? }
  const [actionError, setActionError] = useState('');

  const filteredSessions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = sessions.filter((s) => {
      const matchesTitle = !query || (s.title || '').toLowerCase().includes(query);
      const matchesDate = matchesDateFilter(s.createdAt, dateFilter);
      return matchesTitle && matchesDate;
    });

    list.sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime() || 0;
      const timeB = new Date(b.createdAt).getTime() || 0;
      return sortOrder === 'oldest' ? timeA - timeB : timeB - timeA;
    });

    return list;
  }, [sessions, searchQuery, sortOrder, dateFilter]);

  const startRename = (e, session) => {
    e.stopPropagation();
    setActionError('');
    setEditingId(session.id);
    setEditingTitle(session.title);
  };

  const cancelRename = (e) => {
    e?.stopPropagation();
    setEditingId(null);
    setEditingTitle('');
  };

  const commitRename = async (e, id) => {
    e?.stopPropagation();
    e?.preventDefault();
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setActionError('Session title cannot be empty.');
      return;
    }
    try {
      setActionError('');
      await onRenameSession(id, trimmed);
      setEditingId(null);
      setEditingTitle('');
    } catch (err) {
      setActionError(err.message || 'Failed to rename session.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmState) return;
    setActionError('');
    try {
      if (confirmState.type === 'single' && confirmState.id) {
        await onDeleteSession(confirmState.id);
      } else if (confirmState.type === 'all') {
        await onClearAll();
      }
    } catch (err) {
      setActionError(err.message || 'Failed to update history.');
    } finally {
      setConfirmState(null);
    }
  };

  const hasActiveFilters = searchQuery.trim() !== '' || dateFilter !== 'all';

  return (
    <div className="history-page">
      {/* Page Header */}
      <div className="history-header">
        <div>
          <div className="hero-tag" style={{ marginBottom: '10px' }}>
            <History size={14} />
            <span>Saved Practice Sessions</span>
          </div>
          <h1 className="history-title">Speech History</h1>
          <p className="history-subtitle">
            Review past transcripts, measured delivery metrics, and saved AI coaching reports without re-running analysis.
          </p>
        </div>

        <div className="history-header-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onStartPractice}
          >
            <Mic size={16} />
            <span>New Practice</span>
          </button>

          {sessions.length > 0 && (
            <button
              type="button"
              className="btn btn-danger-ghost btn-sm"
              onClick={() => setConfirmState({ type: 'all' })}
            >
              <Trash2 size={15} />
              <span>Clear All History</span>
            </button>
          )}
        </div>
      </div>

      {(error || actionError) && (
        <div className="alert-banner alert-danger" style={{ marginBottom: '20px' }}>
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span>{actionError || error}</span>
        </div>
      )}

      {/* Search, Sort & Date Filters */}
      {sessions.length > 0 && (
        <div className="glass-card history-toolbar">
          <div className="history-search-wrap">
            <Search size={16} className="history-search-icon" />
            <input
              type="text"
              className="form-input history-search-input"
              placeholder="Search by session title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search sessions by title"
            />
            {searchQuery && (
              <button
                type="button"
                className="history-clear-search"
                onClick={() => setSearchQuery('')}
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="history-filters-row">
            <label className="history-select-wrap">
              <Calendar size={14} />
              <select
                className="form-select"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter sessions by date"
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="7days">Last 7 Days</option>
                <option value="30days">Last 30 Days</option>
              </select>
            </label>

            <label className="history-select-wrap">
              <ArrowUpDown size={14} />
              <select
                className="form-select"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                aria-label="Sort sessions"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </label>
          </div>
        </div>
      )}

      {/* Content States */}
      {isLoading ? (
        <div className="glass-card history-empty-state">
          <div className="loader-circle" style={{ width: '40px', height: '40px', margin: '0 auto 14px' }} />
          <p style={{ color: 'var(--text-secondary)' }}>Loading saved speech sessions...</p>
        </div>
      ) : sessions.length === 0 ? (
        <div className="glass-card history-empty-state">
          <div className="dropzone-icon" style={{ marginBottom: '16px' }}>
            <History size={30} />
          </div>
          <h3 style={{ fontSize: '1.3rem', marginBottom: '8px' }}>No saved sessions yet</h3>
          <p style={{ color: 'var(--text-secondary)', maxWidth: '460px', margin: '0 auto 22px', fontSize: '0.95rem' }}>
            Complete a speech analysis in Practice mode and your transcript, metrics, and coaching report will be automatically saved here.
          </p>
          <button type="button" className="btn btn-primary" onClick={onStartPractice}>
            <Sparkles size={18} />
            <span>Analyze Your First Speech</span>
          </button>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="glass-card history-empty-state">
          <h3 style={{ fontSize: '1.15rem', marginBottom: '8px' }}>No matching sessions</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '16px', fontSize: '0.9rem' }}>
            No saved speech reports match your current title search or date filter.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSearchQuery('');
                setDateFilter('all');
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="history-grid">
          {filteredSessions.map((session) => {
            const wpm = session.analysis?.pacing?.wpm ?? 0;
            const fillerCount = session.analysis?.fillers?.total_fillers ?? 0;
            const scoreValue = session.analysis?.score?.score;
            const scoreColor = session.analysis?.score?.color || 'info';
            const isAI =
              session.feedback?.source === 'gemini_ai' &&
              session.feedback?.is_ai_available === true;
            const isEditing = editingId === session.id;

            return (
              <div
                key={session.id}
                className="glass-card history-card"
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!isEditing) onSelectSession(session);
                }}
                onKeyDown={(e) => {
                  if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectSession(session);
                  }
                }}
              >
                <div className="history-card-top">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {isEditing ? (
                      <form
                        className="history-rename-form"
                        onSubmit={(e) => commitRename(e, session.id)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          className="form-input"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          autoFocus
                          aria-label="Edit session title"
                        />
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          title="Save title"
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={cancelRename}
                          title="Cancel"
                        >
                          <X size={14} />
                        </button>
                      </form>
                    ) : (
                      <h3 className="history-card-title">{session.title}</h3>
                    )}

                    <div className="history-card-date">
                      {formatSessionDate(session.createdAt)}
                    </div>
                  </div>

                  {typeof scoreValue === 'number' && (
                    <span className={`badge badge-${scoreColor}`}>
                      {scoreValue}/100
                    </span>
                  )}
                </div>

                <div className="history-card-metrics">
                  <div className="history-metric-chip">
                    <Clock size={14} />
                    <span>{session.durationFormatted || '0s'}</span>
                  </div>
                  <div className="history-metric-chip">
                    <Gauge size={14} />
                    <span>{wpm} WPM</span>
                  </div>
                  <div className="history-metric-chip">
                    <ShieldAlert size={14} />
                    <span>
                      {fillerCount} filler{fillerCount === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                <p className="history-card-excerpt">
                  {session.transcript}
                </p>

                <div className="history-card-footer">
                  <span className={`badge ${isAI ? 'badge-success' : 'badge-info'}`}>
                    {isAI ? 'Gemini AI' : 'Heuristic Engine'}
                  </span>

                  <div className="history-card-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={(e) => startRename(e, session)}
                      title="Rename session"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmState({
                          type: 'single',
                          id: session.id,
                          title: session.title,
                        });
                      }}
                      title="Delete session"
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSession(session);
                      }}
                    >
                      <span>View</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmState && (
        <div className="modal-overlay" onClick={() => setConfirmState(null)}>
          <div className="modal-content" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
              <div className="confirm-icon-wrap">
                <AlertTriangle size={20} />
              </div>
              <h3 style={{ fontSize: '1.2rem' }}>
                {confirmState.type === 'all' ? 'Clear All Speech History?' : 'Delete Speech Session?'}
              </h3>
            </div>

            <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', marginBottom: '22px', lineHeight: 1.6 }}>
              {confirmState.type === 'all'
                ? `This will permanently delete all ${sessions.length} saved speech session${sessions.length === 1 ? '' : 's'} from your browser storage.`
                : `This will permanently delete "${confirmState.title}" and its saved analysis report.`}
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmState(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleConfirmDelete}
              >
                <Trash2 size={14} />
                <span>{confirmState.type === 'all' ? 'Clear All' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
