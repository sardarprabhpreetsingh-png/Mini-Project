import gc
import subprocess
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
from faster_whisper import WhisperModel, decode_audio

from backend.config import (
    WHISPER_BEAM_SIZE,
    WHISPER_COMPUTE_TYPE,
    WHISPER_CPU_THREADS,
    WHISPER_MODEL,
)
from backend.utils.audio import ensure_ffmpeg_in_path

_cached_model: Optional[WhisperModel] = None
_model_lock = threading.Lock()

# Disfluency-preserving prompt to prevent Whisper from smoothing over spoken fillers and hesitations
DEFAULT_DISFLUENCY_PROMPT = (
    "Um, uh, erm, er, hmm, like, you know, I mean, actually, basically, sort of, ah. "
    "Transcribe all speech verbatim, including hesitations, pauses, stammering, and filler words."
)


def _decode_with_ffmpeg(audio_path: Path, sampling_rate: int = 16000) -> np.ndarray:
    """Decodes audio to a 16kHz mono float32 NumPy array via bundled FFmpeg."""
    ffmpeg_bin = ensure_ffmpeg_in_path()
    cmd = [
        ffmpeg_bin,
        "-nostdin",
        "-threads", "1",
        "-i", str(audio_path),
        "-f", "s16le",
        "-ac", "1",
        "-acodec", "pcm_s16le",
        "-ar", str(sampling_rate),
        "-",
    ]
    proc = subprocess.run(cmd, capture_output=True, check=False)
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg audio decode failed: {err or f'exit code {proc.returncode}'}")
    return np.frombuffer(proc.stdout, dtype=np.int16).flatten().astype(np.float32) / 32768.0


def load_audio_16k(audio_path: Path) -> np.ndarray:
    """
    Decodes an audio file to 16kHz mono float32 PCM.
    Uses faster-whisper's PyAV decoder first, falling back to FFmpeg if PyAV
    is an older version lacking `metadata_errors` or fails on a container.
    """
    try:
        return decode_audio(str(audio_path), sampling_rate=16000)
    except Exception as pyav_err:
        print(f"PyAV decode failed ({pyav_err}); falling back to FFmpeg decoder.")
        return _decode_with_ffmpeg(audio_path, sampling_rate=16000)


def get_whisper_model() -> WhisperModel:
    """Lazily load and cache a single CPU int8 faster-whisper model instance in memory."""
    global _cached_model
    ensure_ffmpeg_in_path()
    if _cached_model is None:
        with _model_lock:
            if _cached_model is None:
                print(
                    f"Loading faster-whisper model '{WHISPER_MODEL}' "
                    f"(device=cpu, compute_type={WHISPER_COMPUTE_TYPE}, cpu_threads={WHISPER_CPU_THREADS})..."
                )
                _cached_model = WhisperModel(
                    WHISPER_MODEL,
                    device="cpu",
                    compute_type=WHISPER_COMPUTE_TYPE,
                    cpu_threads=WHISPER_CPU_THREADS,
                    num_workers=1,
                )
                gc.collect()
                print("faster-whisper model loaded successfully.")
    return _cached_model


def transcribe_audio(audio_path: Path, prompt: Optional[str] = None) -> Dict[str, Any]:
    """
    Transcribes an audio file using faster-whisper (CPU int8).
    Preserves disfluencies and hesitations (um, uh, erm, etc.) using an initial prompt.
    Returns:
    {
        "text": full text transcript,
        "language": detected language,
        "duration": duration in seconds,
        "segments": [
            {"id": 0, "start": 0.0, "end": 2.5, "text": "..."}
        ],
        "disfluency_prompt_applied": True
    }
    """
    ensure_ffmpeg_in_path()
    model = get_whisper_model()
    prompt_to_use = prompt if (prompt and prompt.strip()) else DEFAULT_DISFLUENCY_PROMPT

    try:
        audio_data = load_audio_16k(audio_path)
        if audio_data.size == 0:
            return {
                "text": "",
                "language": "en",
                "duration": 0.0,
                "segments": [],
                "disfluency_prompt_applied": True,
                "initial_prompt_used": prompt_to_use,
            }

        segments_iter, info = model.transcribe(
            audio_data,
            beam_size=WHISPER_BEAM_SIZE,
            initial_prompt=prompt_to_use,
            condition_on_previous_text=True,
            vad_filter=False,
        )

        segments_data: List[Dict[str, Any]] = []
        text_parts: List[str] = []
        duration = 0.0

        for idx, seg in enumerate(segments_iter):
            start = round(float(getattr(seg, "start", 0.0) or 0.0), 2)
            end = round(float(getattr(seg, "end", 0.0) or 0.0), 2)
            seg_text = (getattr(seg, "text", "") or "").strip()
            if seg_text:
                text_parts.append(seg_text)
            segments_data.append({
                "id": getattr(seg, "id", idx),
                "start": start,
                "end": end,
                "text": seg_text,
            })
            if end > duration:
                duration = end

        if duration <= 0.0:
            duration = float(getattr(info, "duration", 0.0) or 0.0)

        full_text = " ".join(text_parts).strip()
        detected_language = getattr(info, "language", None) or "en"

        return {
            "text": full_text,
            "language": detected_language,
            "duration": round(duration, 2),
            "segments": segments_data,
            "disfluency_prompt_applied": True,
            "initial_prompt_used": prompt_to_use,
        }
    except Exception as e:
        print(f"Transcription error: {e}")
        raise RuntimeError(f"Speech-to-text transcription failed: {str(e)}")
    finally:
        gc.collect()
