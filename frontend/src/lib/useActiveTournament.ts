import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { Tournament } from "@/types";

/**
 * Resolves the signed-in customer's organisation tournaments dynamically
 * instead of defaulting to hardcoded tournament ID 1 (which causes cross-org 403s).
 */
export function useActiveTournament(enabled = true) {
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: tournaments = [], isLoading, refetch } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
    enabled,
  });

  const activeTournament =
    (selectedId !== null ? tournaments.find((t) => t.id === selectedId) : undefined) ||
    tournaments[0] ||
    null;

  return {
    tournaments,
    activeTournament,
    tournamentId: activeTournament?.id ?? null,
    setTournamentId: setSelectedId,
    isLoading,
    refetchTournaments: refetch,
  };
}
