from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class SellerSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CricPulse Pro · Seller & License Server"
    ENVIRONMENT: str = "development"
    PORT: int = 8100
    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'seller_platform.db'}"
    SECRET_KEY: str = "seller-platform-secret-change-in-production-2026"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480
    CORS_ORIGINS: List[str] = ["http://localhost:5174", "http://127.0.0.1:5174", "http://localhost:8100", "http://127.0.0.1:8100"]
    ALLOW_SANDBOX_CHECKOUT: bool = True

    # Vendor default credentials (change in .env!)
    DEFAULT_VENDOR_EMAIL: str = "vendor@cricpulse.in"
    DEFAULT_VENDOR_USERNAME: str = "vendor"
    DEFAULT_VENDOR_PASSWORD: str = "Vendor@2026"

    # Optional initial env keys (can also be configured in /vendor UI)
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RESEND_API_KEY: str = ""
    EMAIL_FROM: str = "CricPulse Store <onboarding@resend.dev>"


@lru_cache
def get_seller_settings() -> SellerSettings:
    return SellerSettings()
