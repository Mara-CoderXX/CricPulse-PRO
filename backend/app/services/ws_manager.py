import asyncio
from collections import defaultdict
import json
from typing import Any, Dict, Optional, Set
from fastapi import WebSocket

from app.core.config import get_settings

settings = get_settings()


class ConnectionManager:
    """Authoritative WebSocket broadcast hub supporting operational & sanitized public rooms."""

    def __init__(self) -> None:
        self._rooms: Dict[str, Set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    @staticmethod
    def _room_key(channel: str, entity_id: int) -> str:
        return f"{channel}:{entity_id}"

    async def connect(self, room_key_or_id: str | int, websocket: WebSocket, channel: str = "auction") -> bool:
        key = (
            self._room_key(channel, room_key_or_id)
            if isinstance(room_key_or_id, int)
            else room_key_or_id
        )
        async with self._lock:
            if len(self._rooms[key]) >= settings.MAX_WS_CONNECTIONS_PER_ROOM:
                return False
            await websocket.accept()
            self._rooms[key].add(websocket)
        return True

    async def disconnect(self, room_key_or_id: str | int, websocket: WebSocket, channel: str = "auction") -> None:
        key = (
            self._room_key(channel, room_key_or_id)
            if isinstance(room_key_or_id, int)
            else room_key_or_id
        )
        async with self._lock:
            self._rooms[key].discard(websocket)

    async def broadcast_room(self, room_key: str, event_type: str, data: Dict[str, Any]) -> None:
        message = json.dumps({"event": event_type, "data": data}, default=str)
        async with self._lock:
            targets = list(self._rooms.get(room_key, set()))

        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                for ws in dead:
                    self._rooms[room_key].discard(ws)

    async def broadcast(
        self,
        tournament_id: int,
        event_type: str,
        data: Dict[str, Any],
        public_data: Optional[Dict[str, Any]] = None,
    ) -> None:
        await self.broadcast_room(self._room_key("auction", tournament_id), event_type, data)
        await self.broadcast_room(
            self._room_key("public_auction", tournament_id),
            event_type,
            public_data if public_data is not None else data,
        )

    def client_count(self, tournament_id: int) -> int:
        return len(self._rooms.get(self._room_key("auction", tournament_id), set())) + len(
            self._rooms.get(self._room_key("public_auction", tournament_id), set())
        )

    def total_connections(self) -> int:
        return sum(len(clients) for clients in self._rooms.values())


ws_manager = ConnectionManager()
