from datetime import date, datetime
from typing import Annotated, Any, Dict, List, Optional
from pydantic import BaseModel, Field

LocalEmail = Annotated[str, Field(..., pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]


# --- Auth & User Schemas ---
class UserRegister(BaseModel):
    email: LocalEmail
    username: str = Field(..., min_length=3, max_length=60)
    full_name: str = Field(..., min_length=2, max_length=150)
    phone: Optional[str] = None
    password: str = Field(..., min_length=6, max_length=128)
    role_name: str = "viewer"


class AdminUserCreate(BaseModel):
    email: LocalEmail
    username: str = Field(..., min_length=3, max_length=60)
    full_name: str = Field(..., min_length=2, max_length=150)
    phone: Optional[str] = None
    password: str = Field(..., min_length=6, max_length=128)
    role_name: str


class LoginRequest(BaseModel):
    identifier: str  # email or username
    password: str


class RefreshTokenRequest(BaseModel):
    refresh_token: Optional[str] = None


class PasswordResetRequest(BaseModel):
    email: LocalEmail


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str = Field(..., min_length=6, max_length=128)


class ProfileUpdate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    phone: Optional[str] = Field(None, max_length=30)
    locale: Optional[str] = Field(None, min_length=2, max_length=20)
    timezone: Optional[str] = Field(None, min_length=2, max_length=60)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    username: str
    full_name: str
    phone: Optional[str] = None
    role_name: str
    role_display_name: str
    permissions: List[str] = []
    is_active: bool
    is_verified: bool
    team_id: Optional[int] = None
    team_name: Optional[str] = None
    player_id: Optional[int] = None
    organisation_id: Optional[int] = None
    organisation_name: Optional[str] = None
    organisation_status: Optional[str] = None
    interface_mode: str = "simple"
    onboarding_completed: bool = True
    locale: str = "en-IN"
    timezone: str = "Asia/Kolkata"
    oauth_providers: List[str] = []
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserOut


# --- Tournament & Settings ---
class TournamentCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=200)
    short_name: str = Field(..., min_length=2, max_length=40)
    season: str = "2026"
    city: str = Field(..., min_length=2, max_length=120)
    venue: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    status: str = "registration_open"
    description: Optional[str] = None
    initial_purse: float = 10000000
    min_squad_size: int = 11
    max_squad_size: int = 18
    base_bid_increment: float = 50000
    countdown_seconds: int = 30


class TournamentUpdate(BaseModel):
    name: Optional[str] = None
    short_name: Optional[str] = None
    season: Optional[str] = None
    city: Optional[str] = None
    venue: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    status: Optional[str] = None
    description: Optional[str] = None


class AuctionSettingsUpdate(BaseModel):
    initial_purse: Optional[float] = Field(None, gt=0)
    min_squad_size: Optional[int] = Field(None, ge=1, le=30)
    max_squad_size: Optional[int] = Field(None, ge=1, le=35)
    base_bid_increment: Optional[float] = Field(None, gt=0)
    bid_increments_json: Optional[List[Dict[str, Any]]] = None
    countdown_seconds: Optional[int] = Field(None, ge=5, le=300)
    reset_countdown_on_bid: Optional[bool] = None
    allow_rtm: Optional[bool] = None
    currency_symbol: Optional[str] = None


class CategoryCreate(BaseModel):
    name: str
    code: str
    base_price: float = Field(..., ge=0)
    min_per_team: int = 0
    max_per_team: int = 25
    color: str = "#00D4FF"
    sort_order: int = 1


# --- Teams ---
class TeamRegisterRequest(BaseModel):
    tournament_id: int
    name: str = Field(..., min_length=2, max_length=150)
    short_name: str = Field(..., min_length=2, max_length=15)
    primary_color: str = "#00D4FF"
    secondary_color: str = "#7C3AED"
    owner_name: str
    owner_phone: str
    owner_email: LocalEmail
    city: str
    representative_name: Optional[str] = None
    representative_phone: Optional[str] = None
    logo_url: Optional[str] = None
    owner_password: Optional[str] = None  # optional if creating owner account simultaneously


class TeamUpdateRequest(BaseModel):
    name: Optional[str] = None
    short_name: Optional[str] = None
    primary_color: Optional[str] = None
    secondary_color: Optional[str] = None
    owner_name: Optional[str] = None
    owner_phone: Optional[str] = None
    city: Optional[str] = None
    representative_name: Optional[str] = None
    representative_phone: Optional[str] = None
    logo_url: Optional[str] = None


class ApprovalDecision(BaseModel):
    decision: str = Field(..., pattern="^(approved|rejected|under_review|correction_requested|withdrawn|draft|registered|suspended)$")
    reason: Optional[str] = None
    base_price: Optional[float] = None
    category_id: Optional[int] = None


class BidderNominateRequest(BaseModel):
    bidder_name: str = Field(..., min_length=2, max_length=150)
    email: LocalEmail
    phone: Optional[str] = None
    password: Optional[str] = Field(None, min_length=6)


# --- Players ---
class PlayerStats(BaseModel):
    matches: int = 0
    runs: int = 0
    wickets: int = 0
    batting_avg: float = 0.0
    strike_rate: float = 0.0
    economy: float = 0.0
    highest_score: str = "0"
    best_bowling: str = "0/0"


class PlayerRegisterRequest(BaseModel):
    tournament_id: int
    full_name: str = Field(..., min_length=2, max_length=150)
    date_of_birth: Optional[date] = None
    mobile: str
    email: LocalEmail
    city: str
    batting_style: str = "Right-hand bat"
    bowling_style: str = "Right-arm medium"
    primary_role: str = "Batsman"
    classification: str = "District"
    playing_experience: Optional[str] = None
    previous_teams: Optional[str] = None
    stats_json: PlayerStats = PlayerStats()
    achievements: Optional[str] = None
    preferred_category: Optional[str] = None
    photo_url: Optional[str] = None
    password: Optional[str] = None


class PlayerUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    date_of_birth: Optional[date] = None
    mobile: Optional[str] = None
    city: Optional[str] = None
    batting_style: Optional[str] = None
    bowling_style: Optional[str] = None
    primary_role: Optional[str] = None
    classification: Optional[str] = None
    playing_experience: Optional[str] = None
    previous_teams: Optional[str] = None
    stats_json: Optional[Dict[str, Any]] = None
    achievements: Optional[str] = None
    preferred_category: Optional[str] = None
    category_id: Optional[int] = None
    base_price: Optional[float] = None
    photo_url: Optional[str] = None


# --- Auction ---
class QueueBuildRequest(BaseModel):
    player_ids: Optional[List[int]] = None
    include_all_approved: bool = True


class SelectPlayerRequest(BaseModel):
    player_id: int


class BidPlaceRequest(BaseModel):
    team_id: Optional[int] = None  # optional for team_bidder (inferred from assignment), required for operator manual bid
    amount: Optional[float] = None  # if omitted, uses current_bid + increment (or base_price for opening)
    client_request_id: Optional[str] = None


class OverlayUpdateRequest(BaseModel):
    active_overlay: str  # intro, live, sold, unsold, team, summary
    overlay_team_id: Optional[int] = None


# --- Subscriptions & Seller ---
class PurchaseSubscriptionRequest(BaseModel):
    plan_code: str
    buyer_name: str = Field(..., min_length=2, max_length=150)
    buyer_email: LocalEmail
    organization_name: str = Field(..., min_length=2, max_length=200)
    payment_method: str = "upi_card"
    device_label: Optional[str] = "Primary Auction Server"


class ActivateLicenseRequest(BaseModel):
    license_key: str = Field(..., min_length=6, max_length=64)
    device_label: Optional[str] = "Primary Auction Server"


class CheckoutOrderVerifyRequest(BaseModel):
    plan_code: str
    buyer_name: str = Field(..., min_length=2, max_length=150)
    buyer_email: LocalEmail
    organization_name: str = Field(..., min_length=2, max_length=200)
    device_label: Optional[str] = "Oracle Cloud / Primary Server"
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class TestEmailRequest(BaseModel):
    to_email: LocalEmail


class IntegrationSettingsUpdate(BaseModel):
    razorpay_key_id: Optional[str] = None
    razorpay_key_secret: Optional[str] = None
    resend_api_key: Optional[str] = None
    email_from: Optional[str] = None


# --- Match Management & Live Commentary ---
class MatchCreateRequest(BaseModel):
    tournament_id: int
    team_a_id: int
    team_b_id: int
    venue: Optional[str] = None
    overs_limit: int = Field(20, ge=1, le=50)
    match_title: Optional[str] = None


class TossStartRequest(BaseModel):
    toss_winner_id: int
    toss_decision: str = Field(..., pattern="^(bat|bowl)$")
    striker_player_id: int
    non_striker_player_id: int
    bowler_player_id: int


class BallEventRequest(BaseModel):
    runs_off_bat: int = Field(0, ge=0, le=6)
    extra_type: str = Field("none", pattern="^(none|wide|noball|bye|legbye)$")
    extra_runs: int = Field(0, ge=0, le=7)
    is_wicket: bool = False
    wicket_type: Optional[str] = None
    dismissed_player_id: Optional[int] = None
    new_batsman_id: Optional[int] = None
    commentary_text: Optional[str] = None


class ChangeBowlerRequest(BaseModel):
    bowler_player_id: int


class StartSecondInningsRequest(BaseModel):
    striker_player_id: int
    non_striker_player_id: int
    bowler_player_id: int
