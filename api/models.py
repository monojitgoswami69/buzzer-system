"""Data models for the buzzer system"""
from typing import Optional, Dict, List
from dataclasses import dataclass, asdict


@dataclass
class BuzzEntry:
    """Represents a single buzz entry"""
    client_id: str
    team_name: str
    timestamp: float
    delay_ms: float = 0.0  # Delay from first buzz in milliseconds
    
    def to_dict(self) -> Dict:
        return asdict(self)


@dataclass
class ClientInfo:
    """Represents a connected client"""
    client_id: str
    team_name: str
    connected_at: float
    
    def to_dict(self) -> Dict:
        return asdict(self)


@dataclass
class BuzzerState:
    """Represents the current state of the buzzer system"""
    enabled: bool
    buzz_results: List[Dict]  # All buzzes in order
    connected_clients: int = 0
    
    def to_dict(self) -> Dict:
        return {
            "enabled": self.enabled,
            "buzz_results": self.buzz_results,
            "connected_clients": self.connected_clients
        }
