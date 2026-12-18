import os
from pathlib import Path
import tempfile
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

_tmp_dir = tempfile.mkdtemp(prefix="cricpulse_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp_dir) / 'test_auction.db'}"
os.environ["AUTO_SEED_DEMO"] = "True"

from app.core.config import get_settings  # noqa: E402
get_settings.cache_clear()

import app.core.database as db_mod  # noqa: E402
import app.services.auction_engine as engine_mod  # noqa: E402
import app.api.routes.auction as auction_route_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402
from app.services.seed import seed_demo_data  # noqa: E402

test_engine = create_engine(
    os.environ["DATABASE_URL"],
    connect_args={"check_same_thread": False, "timeout": 30},
)


@event.listens_for(test_engine, "connect")
def _set_sqlite_pragma(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON;")
    cursor.close()


TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

# Ensure WebSocket / background tasks also share the test DB session factory
db_mod.engine = test_engine
db_mod.SessionLocal = TestingSessionLocal
engine_mod.SessionLocal = TestingSessionLocal
auction_route_mod.SessionLocal = TestingSessionLocal


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[db_mod.get_db] = override_get_db


@pytest.fixture(scope="module")
def client():
    from app.core.rate_limit import rate_limiter
    rate_limiter.reset_for_tests()
    engine_mod.stop_countdown(1)
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    db = TestingSessionLocal()
    try:
        seed_demo_data(db)
    finally:
        db.close()

    with TestClient(app) as c:
        yield c
    engine_mod.stop_countdown(1)
