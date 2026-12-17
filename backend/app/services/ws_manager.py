import asyncio
from collections import defaultdict
import json
from typing import Any, Dict, Set
from fastapi import WebSocket


class ConnectionManager:
    """Authoritative WebSocket broadcast hub grouped by tournament_id."""

    def __init__(self) -> None:
        self._rooms: Dict[int, Set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, tournament_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._rooms[tournament_id].add(websocket)

    async def disconnect(self, tournament_id: int, websocket: WebSocket) -> None:
        async with self._lock:
            self._rooms[tournament_id].discard(websocket)

    async def broadcast(self, tournament_id: int, event_type: str, data: Dict[str, Any]) -> None:
        message = json.dumps({"event": event_type, "data": data}, default=str)
        async with self._lock:
            targets = list(self._rooms.get(tournament_id, set()))

        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                for ws in dead:
                    self._rooms[tournament_id].discard(ws)

    def client_count(self, tournament_id: int) -> int:
        return len(self._rooms.get(tournament_id, set()))


ws_manager = ConnectionManager()
