from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    create_engine,
    event,
)
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import get_seller_settings

settings = get_seller_settings()
is_sqlite = settings.DATABASE_URL.startswith("sqlite")

engine_kwargs = {}
if is_sqlite:
    engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}
else:
    engine_kwargs["pool_pre_ping"] = True

engine = create_engine(settings.DATABASE_URL, **engine_kwargs)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _pragma(dbapi_conn, _):
        c = dbapi_conn.cursor()
        c.execute("PRAGMA journal_mode=WAL;")
        c.execute("PRAGMA foreign_keys=ON;")
        c.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def utcnow():
    return datetime.now(timezone.utc)


class VendorAdmin(Base):
    __tablename__ = "vendor_admins"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    username = Column(String(100), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(40), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    tagline = Column(String(255), nullable=True)
    price_inr = Column(Numeric(12, 2), nullable=False)
    duration_days = Column(Integer, nullable=False)
    max_tournaments = Column(Integer, nullable=False)
    max_teams = Column(Integer, nullable=False)
    max_players = Column(Integer, nullable=False)
    features_json = Column(JSON, nullable=False, default=list)
    is_popular = Column(Boolean, nullable=False, default=False)


class IssuedLicense(Base):
    __tablename__ = "issued_licenses"

    id = Column(Integer, primary_key=True, index=True)
    license_key = Column(String(64), unique=True, nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("subscription_plans.id"), nullable=False, index=True)
    buyer_name = Column(String(150), nullable=False)
    buyer_email = Column(String(255), nullable=False, index=True)
    organization_name = Column(String(200), nullable=False)
    payment_reference = Column(String(120), nullable=True)
    razorpay_order_id = Column(String(120), nullable=True)
    amount_paid_inr = Column(Numeric(12, 2), nullable=False, default=0)
    status = Column(String(30), nullable=False, default="active", index=True)  # active, revoked, expired
    device_label = Column(String(120), nullable=True)
    activated_server_url = Column(String(300), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SellerConfig(Base):
    __tablename__ = "seller_configs"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True, nullable=False, index=True)
    value = Column(Text, nullable=False, default="")
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
