const DB_NAME = 'speaksense_history_db';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';
const FALLBACK_STORAGE_KEY = 'speaksense_history_sessions_v1';

function generateSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function deriveSessionTitle(filename = '', createdAtIso = '') {
  const cleanName = (filename || '').trim();
  if (!cleanName || /^mic_recording_\d+/i.test(cleanName)) {
    const dt = createdAtIso ? new Date(createdAtIso) : new Date();
    const formatted = dt.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    return `Microphone Recording (${formatted})`;
  }

  const base = cleanName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return 'Speech Practice Session';
  return base.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function isValidSessionRecord(record) {
  return (
    record &&
    typeof record === 'object' &&
    typeof record.id === 'string' &&
    record.id.trim() !== '' &&
    typeof record.createdAt === 'string' &&
    typeof record.transcript === 'string' &&
    record.analysis &&
    typeof record.analysis === 'object' &&
    record.feedback &&
    typeof record.feedback === 'object'
  );
}

function sanitizeRecord(record) {
  if (!isValidSessionRecord(record)) return null;
  const createdAt = Number.isNaN(Date.parse(record.createdAt))
    ? new Date().toISOString()
    : record.createdAt;
  return {
    id: record.id,
    createdAt,
    title: (record.title || '').trim() || deriveSessionTitle(record.filename, createdAt),
    filename: record.filename || 'Speech Recording',
    language: record.language || 'en',
    durationSeconds: Number(record.durationSeconds ?? record.analysis?.duration_seconds ?? 0),
    durationFormatted: record.durationFormatted || record.analysis?.duration_formatted || '0s',
    transcript: record.transcript,
    segments: Array.isArray(record.segments) ? record.segments : [],
    analysis: record.analysis,
    feedback: record.feedback,
  };
}

export function buildHistoryEntry(result, existingId = null) {
  const createdAt = new Date().toISOString();
  const id = existingId || generateSessionId();
  const filename = result?.filename || 'Speech Recording';

  return {
    id,
    createdAt,
    title: deriveSessionTitle(filename, createdAt),
    filename,
    language: result?.language || 'en',
    durationSeconds: Number(result?.analysis?.duration_seconds ?? 0),
    durationFormatted: result?.analysis?.duration_formatted || '0s',
    transcript: result?.transcript || '',
    segments: Array.isArray(result?.segments) ? result.segments : [],
    analysis: result?.analysis || {},
    feedback: result?.feedback || {},
  };
}

function openHistoryDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

function readFallbackSessions() {
  try {
    const raw = window.localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeRecord).filter(Boolean);
  } catch {
    return [];
  }
}

function writeFallbackSessions(sessions) {
  try {
    window.localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(sessions));
  } catch (err) {
    console.warn('Unable to write fallback history storage:', err);
  }
}

export async function getAllSessions() {
  try {
    const db = await openHistoryDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const cleaned = (req.result || []).map(sanitizeRecord).filter(Boolean);
        cleaned.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        resolve(cleaned);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    const fallback = readFallbackSessions();
    fallback.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return fallback;
  }
}

export async function saveSession(entry) {
  const cleanEntry = sanitizeRecord(entry);
  if (!cleanEntry) {
    throw new Error('Cannot save an incomplete speech analysis session.');
  }

  try {
    const db = await openHistoryDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(cleanEntry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to save session'));
      };
    });
    return cleanEntry;
  } catch {
    const existing = readFallbackSessions().filter((s) => s.id !== cleanEntry.id);
    writeFallbackSessions([cleanEntry, ...existing]);
    return cleanEntry;
  }
}

export async function renameSession(id, newTitle) {
  const trimmed = (newTitle || '').trim();
  if (!trimmed) {
    throw new Error('Session title cannot be empty.');
  }

  const sessions = await getAllSessions();
  const target = sessions.find((s) => s.id === id);
  if (!target) {
    throw new Error('Session not found.');
  }

  return await saveSession({ ...target, title: trimmed });
}

export async function updateSessionFeedback(id, newFeedback) {
  if (!id || !newFeedback) return null;
  const sessions = await getAllSessions();
  const target = sessions.find((s) => s.id === id);
  if (!target) return null;
  return await saveSession({ ...target, feedback: newFeedback });
}

export async function deleteSession(id) {
  try {
    const db = await openHistoryDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to delete session'));
      };
    });
  } catch {
    const remaining = readFallbackSessions().filter((s) => s.id !== id);
    writeFallbackSessions(remaining);
  }
}

export async function clearAllSessions() {
  try {
    const db = await openHistoryDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to clear history'));
      };
    });
  } catch {
    writeFallbackSessions([]);
  }
}
