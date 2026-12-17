from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CricPulse Pro League OS"
    APP_VERSION: str = "2.2.0"
    ENVIRONMENT: str = "development"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    APP_PUBLIC_URL: str = "http://localhost:8000"

    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'auction.db'}"

    SECRET_KEY: str = "dev-super-secret-key-change-in-production-cricpulse-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    CORS_ORIGINS: List[str] = ["*"]

    UPLOAD_DIR: Path = BASE_DIR / "uploads"
    BACKUP_DIR: Path = BASE_DIR / "backups"
    MAX_UPLOAD_SIZE_BYTES: int = 5 * 1024 * 1024  # 5 MB

    RATE_LIMIT_LOGIN_PER_MIN: int = 30
    RATE_LIMIT_BID_PER_SEC: int = 10

    AUTO_SEED_DEMO: bool = True

    # Resend Transactional Email Integration (Customer League Notifications)
    RESEND_API_KEY: str = ""
    EMAIL_FROM: str = "CricPulse League <onboarding@resend.dev>"

    # Remote Seller / License Server URL (completely separate seller_platform server)
    LICENSE_SERVER_URL: str = "http://127.0.0.1:8100"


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
