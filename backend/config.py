import os
from pathlib import Path
from dotenv import load_dotenv

# Base paths
BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent

# Load environment variables from .env in project root or backend
env_project_root = PROJECT_ROOT / ".env"
env_backend = BASE_DIR / ".env"
if env_project_root.exists():
    load_dotenv(dotenv_path=env_project_root, override=True)
elif env_backend.exists():
    load_dotenv(dotenv_path=env_backend, override=True)
else:
    load_dotenv(override=True)

# App Settings
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = (os.getenv("GEMINI_MODEL", "") or "gemini-3.1-flash-lite").strip()
_DEFAULT_GEMINI_FALLBACK_MODELS = [
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash-lite",
]
_fallback_env = os.getenv("GEMINI_FALLBACK_MODELS")
if _fallback_env is None:
    GEMINI_FALLBACK_MODELS = list(_DEFAULT_GEMINI_FALLBACK_MODELS)
else:
    GEMINI_FALLBACK_MODELS = [
        m.strip() for m in _fallback_env.split(",") if m.strip()
    ]
GEMINI_TIMEOUT_SEC = float(os.getenv("GEMINI_TIMEOUT_SEC", "15"))
GEMINI_MAX_RETRIES = int(os.getenv("GEMINI_MAX_RETRIES", "1"))
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "tiny").strip()
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8").strip()
WHISPER_CPU_THREADS = int(os.getenv("WHISPER_CPU_THREADS", "1"))
WHISPER_BEAM_SIZE = int(os.getenv("WHISPER_BEAM_SIZE", "1"))

MAX_FILE_SIZE_BYTES = int(os.getenv("MAX_FILE_SIZE_MB", "25")) * 1024 * 1024
ALLOWED_AUDIO_EXTENSIONS = {
    ".wav", ".mp3", ".m4a", ".aac", ".ogg", ".webm", ".flac", ".mp4"
}

# Default speech metrics targets
DEFAULT_TARGET_WPM_MIN = 130
DEFAULT_TARGET_WPM_MAX = 160
DEFAULT_PAUSE_THRESHOLD_SEC = 0.5

DEFAULT_FILLER_WORDS = [
    "um", "uh", "erm", "er", "hmm", "basically", "actually",
    "literally", "you know", "i mean", "sort of", "kind of",
    "like", "ah", "honestly", "right", "so to speak", "to be honest"
]

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://mini-project-omega-blue.vercel.app",
]

_extra_origins_raw = os.getenv("CORS_ORIGINS", "").strip()
_extra_origins = [
    origin.strip().rstrip("/")
    for origin in _extra_origins_raw.split(",")
    if origin.strip() and origin.strip() != "*"
]

CORS_ORIGINS = list(dict.fromkeys(DEFAULT_CORS_ORIGINS + _extra_origins))
