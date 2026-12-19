# app/core/config.py

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Application
    APP_ENV: str = "development"
    APP_NAME: str = "Data Insight"
    APP_VERSION: str = "1.0.0"
    SECRET_KEY: str
    ALLOWED_ORIGINS: list[str] = ["http://localhost:3000", "https://localhost:3001", "http://localhost:3001"]

    # Master Database (Platform Registry)
    DATABASE_URL: str
    # Connections per API process. They stay open, because opening one is slow.
    # Supabase allows 15 in total on port 5432, and the worker needs a few.
    DB_POOL_SIZE: int = 10
    DB_ECHO: bool = False  # log every SQL statement (slow)

    # Supabase
    SUPABASE_URL: str
    SUPABASE_SERVICE_ROLE_KEY: str

    # Redis
    REDIS_URL: str = "redis://redis:6379/0"

    # AI Models
    OPENAI_API_KEY: str = ""
    ANTHROPIC_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GROQ_API_KEY: str = ""
    DEFAULT_AI_PROVIDER: str = "groq"  # "groq" | "gemini"
    # AI models. Check what an account can use with the providers' "list models" API
    # before changing these: a name that doesn't exist makes every request fail over.
    GROQ_DEFAULT_MODEL: str = "openai/gpt-oss-120b"
    GROQ_FALLBACK_MODEL: str = "openai/gpt-oss-20b"  # smaller model, used when the main one is rate limited
    GEMINI_DEFAULT_MODEL: str = "gemini-3.6-flash"
    GEMINI_FALLBACK_MODELS: list[str] = ["gemini-3.8-flash", "gemini-flash-latest"]

    # Email (SMTP)
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    EMAIL_FROM: str = "noreply@datainsight.ai"
    RESEND_API_KEY: str = ""  # Only used for report emails when SMTP is not set
    FRONTEND_URL: str = "http://localhost:3000"

    # Billing & Pricing
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    STRIPE_PRICE_STARTER: str = "price_starter_placeholder"
    STRIPE_PRICE_PROFESSIONAL: str = "price_professional_placeholder"
    STRIPE_PRICE_ENTERPRISE: str = "price_enterprise_placeholder"
    STORAGE_COST_PER_GB: float = 0.023
    DEFAULT_CONTRACT_BASE_MONTHLY: float = 12500.0

    # Platform Owner (seed account — never registerable via UI)
    OWNER_EMAIL: str = ""
    OWNER_PASSWORD: str = ""

    # Token Settings
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Backups older than this are deleted; the newest one is always kept
    BACKUP_RETENTION_DAYS: int = 30

    # Requests one API key may make per minute
    API_KEY_REQUESTS_PER_MINUTE: int = 60

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
    )


# Singleton instance — import this everywhere
# The required values come from the environment / .env, which the type checker cannot see
settings = Settings()  # pyright: ignore[reportCallIssue]
