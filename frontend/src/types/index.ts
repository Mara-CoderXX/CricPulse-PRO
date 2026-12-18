export interface User {
  id: number;
  email: string;
  username: string;
  full_name: string;
  phone?: string;
  role_name: string;
  role_display_name: string;
  permissions: string[];
  is_active: boolean;
  is_verified: boolean;
  team_id?: number | null;
  team_name?: string | null;
  player_id?: number | null;
  organisation_id?: number | null;
  organisation_name?: string | null;
  organisation_status?: string | null;
  interface_mode?: "simple" | "advanced" | "professional";
  onboarding_completed?: boolean;
  locale?: string;
  timezone?: string;
  oauth_providers?: string[];
  created_at: string;
}

export interface PlayerCategory {
  id: number;
  name: string;
  code: string;
  base_price: number;
  min_per_team: number;
  max_per_team: number;
  color: string;
  sort_order: number;
}

export interface AuctionSettings {
  initial_purse: number;
  min_squad_size: number;
  max_squad_size: number;
  base_bid_increment?: number;
  bid_increments_json?: Array<{ up_to: number | null; increment: number }>;
  countdown_seconds: number;
  reset_countdown_on_bid?: boolean;
  allow_rtm?: boolean;
  currency_symbol: string;
}

export interface Tournament {
  id: number;
  name: string;
  short_name: string;
  season: string;
  city: string;
  venue?: string;
  start_date?: string;
  end_date?: string;
  status: string;
  description?: string;
  logo_url?: string;
  auction_settings: AuctionSettings;
  categories: PlayerCategory[];
}

export interface TeamBidder {
  id: number;
  user_id: number;
  bidder_name: string;
  email: string;
  phone?: string;
  is_active: boolean;
}

export interface SquadPlayer {
  squad_id: number;
  player_id: number;
  player_code: string;
  full_name: string;
  photo_url?: string;
  primary_role: string;
  classification: string;
  base_price: number;
  purchase_price: number;
  acquired_at: string;
}

export interface Team {
  id: number;
  tournament_id: number;
  team_code: string;
  registration_code?: string;
  name: string;
  short_name: string;
  logo_url?: string;
  primary_color: string;
  secondary_color: string;
  owner_user_id?: number;
  owner_name: string;
  owner_phone: string;
  owner_email: string;
  city: string;
  representative_name?: string;
  representative_phone?: string;
  qr_code_path?: string;
  status: string;
  rejection_reason?: string;
  initial_purse: number;
  spent_purse: number;
  remaining_purse: number;
  players_count: number;
  bidders?: TeamBidder[];
  squad?: SquadPlayer[];
}

export interface PlayerStats {
  matches: number;
  runs: number;
  wickets: number;
  batting_avg: number;
  strike_rate: number;
  economy: number;
  highest_score: string;
  best_bowling: string;
}

export interface Player {
  id: number;
  tournament_id: number;
  user_id?: number;
  player_code: string;
  registration_code?: string;
  full_name: string;
  photo_url?: string;
  date_of_birth?: string;
  mobile: string;
  email: string;
  city: string;
  batting_style: string;
  bowling_style: string;
  primary_role: string;
  classification: string;
  playing_experience?: string;
  previous_teams?: string;
  stats_json: PlayerStats;
  achievements?: string;
  preferred_category?: string;
  category_id?: number;
  category_name?: string;
  category_code?: string;
  category_color?: string;
  base_price: number;
  sold_price?: number | null;
  sold_team_id?: number | null;
  sold_team_name?: string | null;
  sold_team_short?: string | null;
  status: string;
  qr_code_path?: string;
}

export interface BidEntry {
  id: number;
  team_id: number;
  team_name: string;
  team_short: string;
  team_color: string;
  amount: number;
  bid_type: string;
  created_at: string;
}

export interface QueueItem {
  queue_id: number;
  player_id: number;
  player_code: string;
  full_name: string;
  primary_role: string;
  base_price: number;
  lot_number: string;
  queue_order: number;
  status: string;
  photo_url?: string;
}

export interface AuctionState {
  tournament_id: number;
  tournament_name: string;
  tournament_short_name: string;
  session_id: number;
  session_name: string;
  seq?: number;
  status: "idle" | "live" | "paused" | "completed";
  current_player: Player | null;
  current_bid: number | null;
  current_bidder_team: {
    id: number;
    name: string;
    short_name: string;
    logo_url?: string;
    primary_color: string;
    secondary_color: string;
    remaining_purse: number;
  } | null;
  next_bid_increment: number;
  next_bid_amount: number;
  countdown_remaining: number;
  countdown_total: number;
  active_overlay: "intro" | "live" | "sold" | "unsold" | "team" | "summary";
  overlay_team_id?: number | null;
  recent_bids: BidEntry[];
  teams: Array<{
    id: number;
    team_code: string;
    name: string;
    short_name: string;
    logo_url?: string;
    primary_color: string;
    secondary_color: string;
    initial_purse: number;
    spent_purse: number;
    remaining_purse: number;
    players_count: number;
  }>;
  queue: QueueItem[];
  last_result: {
    id: number;
    status: "sold" | "unsold";
    final_price: number;
    base_price: number;
    player: {
      id: number;
      player_code: string;
      full_name: string;
      photo_url?: string;
      primary_role: string;
    } | null;
    winning_team: {
      id: number;
      name: string;
      short_name: string;
      logo_url?: string;
      primary_color: string;
    } | null;
    created_at: string;
  } | null;
  stats: {
    sold_count: number;
    unsold_count: number;
    remaining_count: number;
    total_spent: number;
    connected_clients: number;
  };
  settings: AuctionSettings;
  server_time: string;
}

export type InterfaceMode = "simple" | "advanced" | "professional";

export interface OrganisationEntitlements {
  organisation_id: number;
  organisation_name: string;
  organisation_status: string;
  subscription_status: string;
  billing_cycle?: string;
  is_active: boolean;
  days_remaining: number;
  edition?: {
    code: string;
    name: string;
    support_level: string;
  } | null;
  active_addons: Array<{
    id: number;
    code: string;
    name: string;
    source: string;
    expires_at?: string | null;
  }>;
  enabled_features: string[];
  unavailable_features?: Record<string, { name: string; upgrade_suggestion?: string }>;
  limits: Record<string, number>;
  usage: Record<string, number>;
  warnings: Array<{
    metric: string;
    label: string;
    current: number;
    limit: number;
    percent: number;
    message: string;
  }>;
}

export interface ConfigurationSnapshotSummary {
  snapshot_uid: string;
  scope: "customer" | "platform";
  organisation_id?: number | null;
  name: string;
  description?: string | null;
  config_version: number;
  schema_version: string;
  change_summary?: string | null;
  is_auto_pre_restore: boolean;
  created_by_label: string;
  created_at: string;
  data_json?: Record<string, any>;
}
