from contextlib import asynccontextmanager
from pathlib import Path
import time
import uuid
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.deps import require_roles
from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.core.logging_config import configure_logging, request_id_ctx
from app.models import Base
from app.models.auth import User
from app.services.feature_registry import ensure_commercial_catalogue
from app.services.seed import ensure_roles_and_permissions, seed_demo_data
from app.api.routes import auth, tournaments, teams, players, auction, reports, system, subscriptions, broadcast, matches, seller, settings as settings_routes, onboarding, snapshots, operations, payments

settings = get_settings()
configure_logging()


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.validate_production_security()
    if settings.RUN_CREATE_ALL:
        Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if settings.AUTO_SEED_DEMO:
            seed_demo_data(db)
        else:
            ensure_roles_and_permissions(db)
            ensure_commercial_catalogue(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    lifespan=lifespan,
)


@app.middleware("http")
async def correlation_id_middleware(request: Request, call_next):
    req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    token = request_id_ctx.set(req_id)
    start = time.monotonic()
    try:
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        return response
    finally:
        request_id_ctx.reset(token)


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Protected download endpoint for private documents (never exposed via unauthenticated StaticFiles)
@app.get("/uploads/docs/{file_path:path}")
def download_private_doc(
    file_path: str,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "registration_manager")),
):
    docs_root = (settings.UPLOAD_DIR / "docs").resolve()
    target = (docs_root / file_path).resolve()
    if not target.is_relative_to(docs_root) or not target.is_file():
        raise HTTPException(status_code=404, detail="Document not found")
    return FileResponse(target)


# Serve public media assets (logos, player photos, QR codes)
for public_folder in ("logos", "players", "qrcodes"):
    folder_path = settings.UPLOAD_DIR / public_folder
    folder_path.mkdir(parents=True, exist_ok=True)
    app.mount(f"/uploads/{public_folder}", StaticFiles(directory=str(folder_path)), name=f"uploads-{public_folder}")

# REST API routes
app.include_router(auth.router, prefix="/api")
app.include_router(tournaments.router, prefix="/api")
app.include_router(teams.router, prefix="/api")
app.include_router(players.router, prefix="/api")
app.include_router(auction.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(system.router, prefix="/api")
app.include_router(subscriptions.router, prefix="/api")
app.include_router(payments.router, prefix="/api")
app.include_router(settings_routes.router, prefix="/api")
app.include_router(onboarding.router, prefix="/api")
app.include_router(snapshots.customer_router, prefix="/api")
app.include_router(operations.router, prefix="/api")
app.include_router(seller.router)
app.include_router(snapshots.seller_router)
app.include_router(broadcast.router)
app.include_router(matches.router)
app.include_router(matches.ws_router)
app.include_router(auction.ws_router)

# Serve built React SPA if present (for single-command local LAN mode)
FRONTEND_DIST = (Path(__file__).resolve().parent.parent.parent / "frontend" / "dist").resolve()
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("ws/") or full_path.startswith("uploads/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if candidate.is_relative_to(FRONTEND_DIST) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
