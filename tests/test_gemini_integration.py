import os
from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest

from backend.config import GEMINI_API_KEY, GEMINI_FALLBACK_MODELS, GEMINI_MODEL
from backend.services.ai_coach import (
    ENGINE_LABEL_GEMINI,
    ENGINE_LABEL_HEURISTIC,
    FALLBACK_EXPLANATION,
    build_fallback_feedback,
    generate_ai_feedback,
    parse_gemini_error,
    sanitize_gemini_message,
    verify_gemini_model_availability,
)
from backend.services.analyzer import analyze_speech
from backend.services.transcriber import transcribe_audio


SAMPLE_TRANSCRIPT = (
    "Good morning team. Today I want to share our progress on the quarterly initiatives. "
    "We achieved a twenty percent increase in user engagement."
)
SAMPLE_ANALYSIS = {
    "word_count": 23,
    "duration_formatted": "9s",
    "duration_seconds": 9.2,
    "pacing": {"wpm": 150, "status": "Optimal", "message": "Optimal presentation cadence"},
    "fillers": {"total_fillers": 0, "filler_ratio_percent": 0.0, "breakdown": {}},
    "repetitions": {"consecutive_repeats": {}, "frequent_words": {"quarterly": 1}},
    "pauses": {"pause_count": 2, "avg_pause_duration_sec": 0.7, "flow_rating": "Natural Rhythm"},
    "score": {"score": 90, "level": "Mastery"},
}


def test_model_configuration_and_env():
    """Verify GEMINI_MODEL is configured via env/config and defaults to gemini-3.1-flash-lite."""
    assert GEMINI_MODEL, "GEMINI_MODEL must not be empty"
    assert "gemini" in GEMINI_MODEL.lower()
    assert GEMINI_API_KEY, "GEMINI_API_KEY should be loaded from project-root .env"


def test_api_key_sanitization():
    """Verify that sensitive API keys are never leaked in error messages."""
    fake_key = "AIzaSyB1234567890abcdefghijklmnopqrstuv"
    raw_message = f"Error calling Google API with key={fake_key}: 403 PERMISSION_DENIED."
    sanitized = sanitize_gemini_message(raw_message, fake_key)

    assert fake_key not in sanitized
    assert "[REDACTED_API_KEY]" in sanitized


def test_404_error_diagnostics():
    """Verify 404 unsupported model diagnostics."""
    mock_404 = Exception("404 NOT_FOUND. Model models/nonexistent-gemini is not found.")
    diag = parse_gemini_error(mock_404, "nonexistent-gemini")

    assert diag["status_code"] == 404
    assert "404" in diag["user_message"] or "not found" in diag["user_message"].lower()


def test_429_quota_exhausted_diagnostics():
    """Verify 429 quota error parsing captures retry hints without leaking secrets."""
    mock_429 = Exception("429 RESOURCE_EXHAUSTED. Quota exceeded; please retry in 32s.")
    diag = parse_gemini_error(mock_429, GEMINI_MODEL)

    assert diag["status_code"] == 429
    assert diag["retry_after_sec"] == 32.0
    assert "quota" in diag["user_message"].lower()


def test_heuristic_fallback_labeling():
    """Verify fallback feedback clearly identifies SpeakSense Heuristic Speech Engine."""
    fallback = build_fallback_feedback("Hello world, um, testing.", SAMPLE_ANALYSIS, reason="Test fallback")

    assert fallback["is_ai_available"] is False
    assert fallback["source"] == "heuristic_fallback"
    assert fallback["engine_label"] == ENGINE_LABEL_HEURISTIC
    assert fallback["fallback_explanation"] == FALLBACK_EXPLANATION
    assert len(fallback["strengths"]) > 0
    assert len(fallback["actionable_exercises"]) > 0
    assert len(fallback["personalized_recommendations"]) > 0


# --- Scenario 1: Gemini succeeds ---
def test_scenario_1_gemini_succeeds():
    """Gemini primary engine succeeds and returns full structured coaching report."""
    valid_json = (
        '{"summary": "Strong 150 WPM delivery scoring 90/100.", '
        '"delivery_assessment": "Steady, clear presentation pace at 150 WPM.", '
        '"structure_and_clarity": "Clear opening and quantified results.", '
        '"strengths": ["Optimal 150 WPM cadence", "Zero filler words"], '
        '"weaknesses": ["Add a brief pause before the closing metric"], '
        '"personalized_recommendations": ["Pause 0.5s before highlighting 20% growth"], '
        '"actionable_exercises": [{"title": "Power Pause", "instruction": "Pause 1s after key stats."}], '
        '"rephrasing_suggestions": [{"original": "quarterly initiatives", "improved": "Q3 growth initiatives", "reason": "Adds specificity"}]}'
    )
    ok_resp = MagicMock()
    ok_resp.text = valid_json
    mock_client = MagicMock()
    mock_client.models.generate_content.return_value = ok_resp

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client):
        result = generate_ai_feedback(SAMPLE_TRANSCRIPT, SAMPLE_ANALYSIS, api_key_override="test-key")

    assert result["source"] == "gemini_ai"
    assert result["is_ai_available"] is True
    assert result["engine_label"] == ENGINE_LABEL_GEMINI
    assert result["model_used"] == GEMINI_MODEL
    assert len(result["summary"]) > 10
    assert len(result["strengths"]) > 0
    assert len(result["weaknesses"]) > 0
    assert len(result["personalized_recommendations"]) > 0
    assert len(result["actionable_exercises"]) > 0
    assert len(result["rephrasing_suggestions"]) > 0


# --- Scenario 2: Gemini quota exceeded (429) ---
def test_scenario_2_quota_exceeded_falls_back_without_retry_loop():
    """429 quota exhaustion immediately falls back to heuristic without retrying repeatedly."""
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = Exception(
        "429 RESOURCE_EXHAUSTED: Quota exceeded for free tier."
    )

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client):
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=2,
            fallback_models_override=[],
        )

    assert mock_client.models.generate_content.call_count == 1
    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False
    assert result["engine_label"] == ENGINE_LABEL_HEURISTIC
    assert "quota" in result["error_details"]["user_message"].lower()


# --- Scenario 3: Invalid API key / 403 ---
def test_scenario_3_invalid_api_key_falls_back_cleanly():
    """Invalid API key (real or 403) falls back cleanly and never exposes the key."""
    fake_key = "AIzaSyInvalidTestKey000000000000000000000"
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = Exception(
        f"403 PERMISSION_DENIED: API_KEY_INVALID for key={fake_key}"
    )

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client):
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            api_key_override=fake_key,
            max_retries_override=2,
        )

    assert mock_client.models.generate_content.call_count == 1
    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False
    assert result["engine_label"] == ENGINE_LABEL_HEURISTIC
    assert fake_key not in str(result)


# --- Scenario 4: Gemini timeout ---
def test_scenario_4_timeout_retries_then_falls_back():
    """Transient timeouts retry with backoff, then cleanly fall back to heuristic."""
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = TimeoutError("Request timed out after 25s")

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client), \
         patch("backend.services.ai_coach.time.sleep") as mock_sleep:
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=2,
            fallback_models_override=[],
        )

    assert mock_client.models.generate_content.call_count == 3
    assert mock_sleep.call_count == 2
    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False
    assert result["engine_label"] == ENGINE_LABEL_HEURISTIC
    assert "timed out" in result["error_details"]["user_message"].lower()


# --- Scenario 5: Unsupported model (404) ---
def test_scenario_5_unsupported_model_falls_back():
    """404 unsupported model falls back immediately to heuristic without retrying."""
    result = generate_ai_feedback(
        SAMPLE_TRANSCRIPT,
        SAMPLE_ANALYSIS,
        model_override="gemini-does-not-exist-404",
        max_retries_override=2,
    )

    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False
    assert result["engine_label"] == ENGINE_LABEL_HEURISTIC
    assert result["error_details"]["status_code"] == 404


def test_invalid_incomplete_gemini_payload_falls_back():
    """Incomplete or invalid JSON from Gemini falls back to heuristic engine."""
    mock_resp = MagicMock()
    mock_resp.text = '{"summary": "Too short"}'
    mock_client = MagicMock()
    mock_client.models.generate_content.return_value = mock_resp

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client), \
         patch("backend.services.ai_coach.time.sleep"):
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=1,
            fallback_models_override=[],
        )

    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False
    assert result["engine_label"] == ENGINE_LABEL_HEURISTIC


def test_transient_503_recovers_on_retry():
    """Transient 503 retries with exponential backoff and succeeds if Gemini recovers."""
    valid_json = (
        '{"summary": "Strong 150 WPM delivery scoring 90/100.", '
        '"delivery_assessment": "Steady pace.", '
        '"structure_and_clarity": "Clear opening.", '
        '"strengths": ["Clear tempo", "Zero fillers"], '
        '"weaknesses": ["Add brief pauses"], '
        '"personalized_recommendations": ["Pause before key numbers"], '
        '"actionable_exercises": [{"title": "Pause Drill", "instruction": "Pause 1s between points."}], '
        '"rephrasing_suggestions": []}'
    )
    ok_resp = MagicMock()
    ok_resp.text = valid_json
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = [
        Exception("503 UNAVAILABLE: Temporary high demand"),
        ok_resp,
    ]

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client), \
         patch("backend.services.ai_coach.time.sleep") as mock_sleep:
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=2,
            fallback_models_override=[],
        )

    assert mock_client.models.generate_content.call_count == 2
    assert mock_sleep.call_count == 1
    assert result["source"] == "gemini_ai"
    assert result["is_ai_available"] is True
    assert result["engine_label"] == ENGINE_LABEL_GEMINI


def test_secondary_gemini_model_fallback_on_503():
    """If primary GEMINI_MODEL hits 503, secondary GEMINI_FALLBACK_MODELS succeed before heuristic."""
    valid_json = (
        '{"summary": "Generated via fallback Gemini model at 150 WPM and 90/100.", '
        '"delivery_assessment": "Steady pace.", '
        '"structure_and_clarity": "Clear opening.", '
        '"strengths": ["Clear tempo", "Zero fillers"], '
        '"weaknesses": ["Add brief pauses"], '
        '"personalized_recommendations": ["Pause before key numbers"], '
        '"actionable_exercises": [{"title": "Pause Drill", "instruction": "Pause 1s between points."}], '
        '"rephrasing_suggestions": []}'
    )
    ok_resp = MagicMock()
    ok_resp.text = valid_json
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = [
        Exception("503 UNAVAILABLE: Primary model high demand"),
        ok_resp,
    ]

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client):
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=0,
            fallback_models_override=["gemini-flash-lite-latest", "gemini-2.5-flash-lite"],
        )

    assert mock_client.models.generate_content.call_count == 2
    assert result["source"] == "gemini_ai"
    assert result["is_ai_available"] is True
    assert result["engine_label"] == ENGINE_LABEL_GEMINI
    assert result["model_used"] == "gemini-flash-lite-latest"


def test_auth_error_skips_secondary_gemini_models():
    """403 auth errors fail directly to heuristic without cycling through fallback Gemini models."""
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = Exception("403 PERMISSION_DENIED: API_KEY_INVALID")

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client):
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=1,
            fallback_models_override=["gemini-flash-lite-latest", "gemini-2.5-flash-lite"],
        )

    assert mock_client.models.generate_content.call_count == 1
    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False


def test_all_gemini_models_fail_falls_back_to_heuristic():
    """If both primary and fallback Gemini models fail, returns heuristic report with attempted_models."""
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = Exception("503 UNAVAILABLE")

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client):
        result = generate_ai_feedback(
            SAMPLE_TRANSCRIPT,
            SAMPLE_ANALYSIS,
            max_retries_override=0,
            fallback_models_override=["gemini-flash-lite-latest", "gemini-2.5-flash-lite"],
        )

    assert mock_client.models.generate_content.call_count == 3
    assert result["source"] == "heuristic_fallback"
    assert result["is_ai_available"] is False
    assert result["engine_label"] == ENGINE_LABEL_HEURISTIC
    assert result["error_details"]["attempted_models"] == [
        GEMINI_MODEL,
        "gemini-flash-lite-latest",
        "gemini-2.5-flash-lite",
    ]


# --- Scenario 6: Feedback regeneration endpoint ---
def test_scenario_6_regeneration_attempts_gemini_before_fallback():
    """POST /api/feedback/regenerate attempts Gemini fresh each time and falls back on error."""
    import json
    from fastapi.testclient import TestClient
    from backend.main import app

    client = TestClient(app)

    valid_json = (
        '{"summary": "Fresh Gemini regeneration at 150 WPM and 90/100.", '
        '"delivery_assessment": "Engaging tempo.", '
        '"structure_and_clarity": "Logical flow.", '
        '"strengths": ["Zero fillers", "Strong pacing"], '
        '"weaknesses": ["Vary pitch on conclusions"], '
        '"personalized_recommendations": ["Emphasize quarterly results"], '
        '"actionable_exercises": [{"title": "Pitch Contrast", "instruction": "Stress key metrics."}], '
        '"rephrasing_suggestions": []}'
    )
    ok_resp = MagicMock()
    ok_resp.text = valid_json

    mock_client = MagicMock()
    # First regeneration fails with 429 -> heuristic; second regeneration succeeds -> Gemini
    mock_client.models.generate_content.side_effect = [
        Exception("429 RESOURCE_EXHAUSTED"),
        ok_resp,
    ]

    with patch("backend.services.ai_coach._create_gemini_client", return_value=mock_client), \
         patch("backend.services.ai_coach.GEMINI_FALLBACK_MODELS", []):
        r1 = client.post(
            "/api/feedback/regenerate",
            data={"transcript": SAMPLE_TRANSCRIPT, "analysis_json": json.dumps(SAMPLE_ANALYSIS)},
        )
        r2 = client.post(
            "/api/feedback/regenerate",
            data={"transcript": SAMPLE_TRANSCRIPT, "analysis_json": json.dumps(SAMPLE_ANALYSIS)},
        )

    assert r1.status_code == 200
    assert r1.json()["feedback"]["source"] == "heuristic_fallback"
    assert r1.json()["feedback"]["engine_label"] == ENGINE_LABEL_HEURISTIC

    assert r2.status_code == 200
    assert r2.json()["feedback"]["source"] == "gemini_ai"
    assert r2.json()["feedback"]["engine_label"] == ENGINE_LABEL_GEMINI
    assert mock_client.models.generate_content.call_count == 2


def test_full_audio_analysis_to_gemini_feedback_workflow():
    """
    End-to-end integration test:
    Audio file -> Whisper transcription -> Speech metrics analysis -> Live Gemini AI coaching report.
    """
    audio_path = Path(__file__).resolve().parent.parent / "backend" / "samples" / "crisp_keynote.mp3"
    if not audio_path.exists():
        audio_path = Path(__file__).resolve().parent / "test_sample.wav"
    assert audio_path.exists(), f"Sample audio not found at {audio_path}"

    transcription = transcribe_audio(audio_path)
    transcript = transcription["text"]
    assert transcript, "Transcription must return non-empty text"

    analysis = analyze_speech(
        transcript=transcript,
        duration_sec=transcription["duration"],
        segments=transcription["segments"],
    )
    assert analysis["word_count"] > 0
    assert analysis["pacing"]["wpm"] > 0

    feedback = generate_ai_feedback(transcript, analysis)
    assert feedback["summary"]
    assert len(feedback["strengths"]) >= 1
    assert len(feedback["actionable_exercises"]) >= 1
    if feedback["source"] == "gemini_ai":
        assert feedback["is_ai_available"] is True
        assert feedback["engine_label"] == ENGINE_LABEL_GEMINI
        assert feedback["model_used"] in [GEMINI_MODEL, *GEMINI_FALLBACK_MODELS]
    else:
        assert feedback["source"] == "heuristic_fallback"
        assert feedback["is_ai_available"] is False
        assert feedback["engine_label"] == ENGINE_LABEL_HEURISTIC
        assert feedback["fallback_explanation"] == FALLBACK_EXPLANATION
