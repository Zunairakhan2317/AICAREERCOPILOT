import os
from dotenv import load_dotenv
from pathlib import Path
from google import genai
from groq import Groq

# Always load .env from this file's directory (apps/api/.env), regardless of CWD
load_dotenv(dotenv_path=Path(__file__).parent / ".env")

# Initialize Clients
gemini_api_key = os.getenv("GEMINI_API_KEY")
groq_api_key = os.getenv("GROQ_API_KEY")

gemini_client = genai.Client(api_key=gemini_api_key) if gemini_api_key else None
groq_client = Groq(api_key=groq_api_key) if groq_api_key else None

print(f"[llm] GEMINI_API_KEY loaded: {bool(gemini_api_key)}, GROQ_API_KEY loaded: {bool(groq_api_key)}")

_GROQ_EXCLUDED_TOKENS = (
    "whisper",
    "orpheus",
    "prompt-guard",
    "safeguard",
    "guard",
    "tts",
    "audio",
    "transcribe",
    "embed",
    "moderation",
    "rerank",
)

_GROQ_PREFERRED_MODELS = [
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
]

_GROQ_RETIRED_MODELS = {
    "llama-3.1-70b-versatile",
}

_GEMINI_EXCLUDED_TOKENS = (
    "tts",
    "image",
    "audio",
    "transcribe",
    "embedding",
    "embed",
    "robotics",
    "computer-use",
    "banana",
    "omni",
    "live",
)

_GEMINI_PREFERRED_MODELS = [
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-pro",
]


def _is_excluded_model(model_name: str, excluded_tokens: tuple[str, ...]) -> bool:
    lowered = model_name.lower()
    return any(token in lowered for token in excluded_tokens)


def _rank_candidates(
    requested_model: str | None,
    preferred: list[str],
    available: list[str],
) -> list[str]:
    candidates: list[str] = []
    if requested_model:
        candidates.append(requested_model)

    if available:
        available_set = set(available)
        for name in preferred:
            if name in available_set and name not in candidates:
                candidates.append(name)
        for name in available:
            if name not in candidates:
                candidates.append(name)
    else:
        for name in preferred:
            if name not in candidates:
                candidates.append(name)

    return candidates


def call_llm(prompt: str, provider: str = "auto", model: str = None) -> str:
    """
    Unified LLM caller. Defaults to the first available provider:
    1. Groq (fast, free tier, open models) — preferred
    2. Gemini (fallback if no Groq key)

    Tries multiple model names per provider as fallbacks.
    """
    # Determine which provider to use
    use_groq = False
    use_gemini = False

    if provider == "auto":
        use_groq = bool(groq_client)
        use_gemini = bool(gemini_client) and not use_groq
    elif provider == "groq":
        use_groq = True
    elif provider == "gemini":
        use_gemini = True
    else:
        raise ValueError(f"Unsupported provider: {provider}")

    if use_groq:
        if not groq_client:
            raise ValueError("GROQ_API_KEY is not set.")

        # Discover chat-capable models enabled for this key so we avoid
        # 404s on unavailable models and skip audio/guard/decommissioned IDs.
        available_groq: list[str] = []
        if not model:
            try:
                for available in groq_client.models.list().data:
                    model_id = getattr(available, "id", "") or ""
                    if (
                        model_id
                        and model_id not in _GROQ_RETIRED_MODELS
                        and not _is_excluded_model(model_id, _GROQ_EXCLUDED_TOKENS)
                    ):
                        available_groq.append(model_id)
            except Exception as e:
                print(f"[llm] groq models.list() failed: {str(e)[:120]}")

        candidates = _rank_candidates(model, _GROQ_PREFERRED_MODELS, available_groq)

        last_error = None
        for model_name in candidates:
            if not model_name:
                continue
            try:
                chat_completion = groq_client.chat.completions.create(
                    messages=[{"role": "user", "content": prompt}],
                    model=model_name,
                )
                print(f"[llm] groq ok with model: {model_name}")
                return chat_completion.choices[0].message.content
            except Exception as e:
                last_error = e
                print(f"[llm] groq {model_name} failed: {str(e)[:120]}")
                continue
        # If groq fails entirely, try gemini as last resort
        if gemini_client:
            print("[llm] groq exhausted all models, falling back to gemini")
            return call_llm(prompt, provider="gemini", model=model)
        raise RuntimeError(
            f"Groq failed. Check that your API key has model access at "
            f"https://console.groq.com/keys. Last error: {last_error}"
        )

    if use_gemini:
        if not gemini_client:
            raise ValueError("GEMINI_API_KEY is not set.")

        # Use text-generation models enabled for this key, excluding TTS,
        # image, audio, embedding, and specialized non-text models.
        available_gemini: list[str] = []
        if not model:
            try:
                for available in gemini_client.models.list():
                    name = getattr(available, "name", "") or ""
                    actions = getattr(available, "supported_actions", None)
                    clean_name = name.removeprefix("models/")
                    if (
                        name.startswith("models/gemini")
                        and (not actions or "generateContent" in actions)
                        and not _is_excluded_model(clean_name, _GEMINI_EXCLUDED_TOKENS)
                    ):
                        available_gemini.append(clean_name)
            except Exception as e:
                print(f"[llm] gemini models.list() failed: {str(e)[:120]}")

        candidates = _rank_candidates(model, _GEMINI_PREFERRED_MODELS, available_gemini)
        last_error = None
        for model_name in candidates:
            if not model_name:
                continue
            try:
                response = gemini_client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                )
                print(f"[llm] gemini ok with model: {model_name}")
                return response.text
            except Exception as e:
                last_error = e
                print(f"[llm] gemini {model_name} failed: {str(e)[:120]}")
                continue
        raise RuntimeError(
            f"LLM failed. Last gemini error: {last_error}. "
            f"Get a valid key at https://aistudio.google.com/apikey (starts with AIzaSy...)"
        )

    raise ValueError("No LLM provider available. Set GROQ_API_KEY or GEMINI_API_KEY in .env")


# Alias exports to bridge differences across team services
llm_client = gemini_client or groq_client
generate_llm_response = call_llm
