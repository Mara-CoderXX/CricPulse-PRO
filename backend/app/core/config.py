from functools import lru_cache
from pathlib import Path
from typing import List, Optional
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent.parent

WEAK_DEFAULT_SECRETS = {
    "dev-super-secret-key-change-in-production-cricpulse-2026",
    "cricpulse-prod-change-me-please",
    "change-this-to-a-long-random-secret-string-before-production",
    "secret",
    "changeme",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CricPulse Pro"
    APP_VERSION: str = "3.0.0"
    ENVIRONMENT: str = "development"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    APP_PUBLIC_URL: str = "http://localhost:8000"

    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'auction.db'}"

    SECRET_KEY: str = "dev-super-secret-key-change-in-production-cricpulse-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    CORS_ORIGINS: List[str] = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:8000", "http://127.0.0.1:8000"]
    TRUSTED_PROXIES: List[str] = ["127.0.0.1", "::1"]
    REDIS_URL: str = ""

    UPLOAD_DIR: Path = BASE_DIR / "uploads"
    BACKUP_DIR: Path = BASE_DIR / "backups"
    MAX_UPLOAD_SIZE_BYTES: int = 5 * 1024 * 1024  # 5 MB
    MAX_CSV_UPLOAD_BYTES: int = 2 * 1024 * 1024  # 2 MB

    RATE_LIMIT_LOGIN_PER_MIN: int = 30
    RATE_LIMIT_RESET_PER_MIN: int = 5
    RATE_LIMIT_BID_PER_SEC: int = 10

    AUTO_SEED_DEMO: Optional[bool] = None
    RUN_CREATE_ALL: Optional[bool] = None
    ALLOW_OFFLINE_RESET_TOKEN_RESPONSE: bool = False
    COOKIE_SECURE: Optional[bool] = None

    # WebSocket & Broadcast Relay Safeguards
    MAX_WS_CONNECTIONS_PER_ROOM: int = 250
    MAX_WS_MESSAGE_BYTES: int = 32768
    MAX_BROADCAST_PROCESSES: int = 2
    MAX_BROADCAST_DURATION_SECONDS: int = 14400  # 4 hours
    MAX_BROADCAST_CHUNK_BYTES: int = 2 * 1024 * 1024  # 2 MB per chunk
    ALLOW_PRIVATE_RTMP_TARGETS: bool = False

    # Transactional Email Integrations (Resend API and/or Standard SMTP)
    RESEND_API_KEY: str = ""
    EMAIL_FROM: str = "CricPulse Pro <onboarding@resend.dev>"
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_USE_TLS: bool = True
    SELLER_ALERT_EMAIL: str = ""

    # Google OAuth 2.0 (Optional Social Sign-In for Customer Accounts)
    GOOGLE_OAUTH_CLIENT_ID: str = ""
    GOOGLE_OAUTH_CLIENT_SECRET: str = ""
    GOOGLE_OAUTH_REDIRECT_URI: str = ""

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.GOOGLE_OAUTH_CLIENT_ID.strip() and self.GOOGLE_OAUTH_CLIENT_SECRET.strip())

    def get_google_redirect_uri(self) -> str:
        if self.GOOGLE_OAUTH_REDIRECT_URI.strip():
            return self.GOOGLE_OAUTH_REDIRECT_URI.strip()
        return f"{self.APP_PUBLIC_URL.rstrip('/')}/api/auth/oauth/google/callback"

    # Payment Gateways (Razorpay & Stripe)
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""

    @property
    def razorpay_configured(self) -> bool:
        return bool(self.RAZORPAY_KEY_ID.strip() and self.RAZORPAY_KEY_SECRET.strip())

    @property
    def stripe_configured(self) -> bool:
        return bool(self.STRIPE_SECRET_KEY.strip())

    @property
    def any_payment_gateway_configured(self) -> bool:
        return self.razorpay_configured or self.stripe_configured

    # Remote Seller / License Server URL (optional for standalone LAN)
    LICENSE_SERVER_URL: str = "http://127.0.0.1:8100"

    @model_validator(mode="after")
    def _apply_environment_defaults(self) -> "Settings":
        env_lower = self.ENVIRONMENT.strip().lower()
        if self.AUTO_SEED_DEMO is None:
            self.AUTO_SEED_DEMO = env_lower != "production"
        if self.RUN_CREATE_ALL is None:
            self.RUN_CREATE_ALL = env_lower != "production"
        if self.COOKIE_SECURE is None:
            self.COOKIE_SECURE = self.APP_PUBLIC_URL.startswith("https://") and env_lower == "production"
        return self

    def validate_production_security(self) -> None:
        if self.ENVIRONMENT.strip().lower() != "production":
            return
        if not self.SECRET_KEY or self.SECRET_KEY in WEAK_DEFAULT_SECRETS or len(self.SECRET_KEY) < 32:
            raise RuntimeError(
                "SECURITY ERROR: Production mode requires a strong unique SECRET_KEY (>= 32 characters). "
                "Refusing to start with a default or weak secret."
            )
        if self.AUTO_SEED_DEMO:
            raise RuntimeError(
                "SECURITY ERROR: AUTO_SEED_DEMO must be disabled in production."
            )


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    (settings.UPLOAD_DIR / "logos").mkdir(parents=True, exist_ok=True)
    (settings.UPLOAD_DIR / "players").mkdir(parents=True, exist_ok=True)
    (settings.UPLOAD_DIR / "docs").mkdir(parents=True, exist_ok=True)
    (settings.UPLOAD_DIR / "qrcodes").mkdir(parents=True, exist_ok=True)
    settings.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    return settings
