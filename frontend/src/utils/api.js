const ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim();
const DEFAULT_API_BASE = import.meta.env.DEV
  ? 'http://127.0.0.1:8000'
  : 'https://mini-project-0wvr.onrender.com';

export const API_BASE = (ENV_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '');

/**
 * Performs a fetch request with timeout and actionable network/CORS error messages.
 */
async function fetchWithContext(path, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${API_BASE}${path}`;

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        `Request to ${API_BASE} timed out after ${Math.round(timeoutMs / 1000)}s. ` +
        'If using a hosted backend, it may be waking up or overloaded.'
      );
    }
    throw new Error(
      `Cannot reach SpeakSense backend at ${API_BASE}. ` +
      `Ensure the FastAPI server is running and allows this origin; if hosted on Render Free, the instance may be waking up or restarting after a memory limit crash (${err.message}).`
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Safely parses JSON responses and surfaces HTTP errors cleanly even for non-JSON error bodies.
 */
async function parseJsonResponse(res, fallbackMessage) {
  const rawText = await res.text();
  let data = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const serverMsg = data?.detail || data?.error;
    if (serverMsg) {
      throw new Error(serverMsg);
    }
    const statusLabel = res.statusText ? ` ${res.statusText}` : '';
    throw new Error(`${fallbackMessage} (HTTP ${res.status}${statusLabel})`);
  }

  if (data === null) {
    throw new Error('Backend returned an unexpected non-JSON response.');
  }

  return data;
}

/**
 * Checks backend health and config status
 */
export async function fetchHealth() {
  try {
    // Allow up to 65s for hosted free-tier cold starts (Render spin-up takes ~50s)
    const res = await fetchWithContext('/api/health', {}, 65000);
    return await parseJsonResponse(res, 'Backend health check failed');
  } catch (err) {
    console.warn('Health check failed:', err);
    return { status: 'offline', gemini_configured: false, error: err.message };
  }
}

/**
 * Uploads audio file and initiates transcription, analysis, and AI coaching
 */
export async function analyzeAudioFile({ file, customFillers = [] }) {
  const formData = new FormData();
  formData.append('file', file);

  if (customFillers && customFillers.length > 0) {
    formData.append('custom_fillers', JSON.stringify(customFillers));
  }

  const res = await fetchWithContext(
    '/api/analyze',
    {
      method: 'POST',
      body: formData,
    },
    180000
  );

  return await parseJsonResponse(res, 'Failed to analyze speech recording');
}

/**
 * Fetches bundled sample speech recordings
 */
export async function fetchSampleList() {
  try {
    const res = await fetchWithContext('/api/samples', {}, 65000);
    return await parseJsonResponse(res, 'Could not fetch sample list');
  } catch (err) {
    console.warn('Could not fetch sample list:', err);
    return { samples: [] };
  }
}

/**
 * Downloads a sample audio file as a Blob/File to pass to analyzer
 */
export async function downloadSampleFile(filename) {
  const res = await fetchWithContext(
    `/api/samples/${encodeURIComponent(filename)}`,
    {},
    30000
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch sample audio (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const ext = '.' + filename.split('.').pop().toLowerCase();
  const mimeMap = {
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.webm': 'audio/webm',
    '.flac': 'audio/flac',
  };
  const mimeType = blob.type && blob.type !== 'application/octet-stream'
    ? blob.type
    : (mimeMap[ext] || 'audio/mpeg');
  return new File([blob], filename, { type: mimeType });
}

/**
 * Regenerates AI feedback
 */
export async function regenerateAIFeedback(transcript, analysis) {
  const formData = new FormData();
  formData.append('transcript', transcript);
  formData.append('analysis_json', JSON.stringify(analysis));

  const res = await fetchWithContext(
    '/api/feedback/regenerate',
    {
      method: 'POST',
      body: formData,
    },
    60000
  );

  const data = await parseJsonResponse(res, 'Failed to regenerate feedback');
  return data.feedback;
}
