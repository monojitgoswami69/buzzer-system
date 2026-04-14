"""Admin authentication helpers for the backend-new API."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hmac
import secrets
import time

import jwt


@dataclass(frozen=True)
class AuthResult:
    success: bool
    token: str | None = None
    session_id: str | None = None
    username: str | None = None
    error: str | None = None
    retry_after: int | None = None
    expires_at: float | None = None


@dataclass(frozen=True)
class TokenPayload:
    username: str
    exp: float
    iat: float
    jti: str


class RateLimiter:
    def __init__(self, max_attempts: int, window_seconds: int = 60) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, list[float]] = defaultdict(list)

    def is_allowed(self, key: str) -> tuple[bool, int]:
        now = time.time()
        window_start = now - self.window_seconds
        self._attempts[key] = [attempt for attempt in self._attempts[key] if attempt > window_start]

        if len(self._attempts[key]) >= self.max_attempts:
            oldest_attempt = min(self._attempts[key])
            retry_after = int(oldest_attempt + self.window_seconds - now) + 1
            return False, retry_after

        return True, 0

    def record_attempt(self, key: str) -> None:
        self._attempts[key].append(time.time())

    def reset(self, key: str) -> None:
        self._attempts.pop(key, None)


class AdminAuthManager:
    def __init__(
        self,
        username: str,
        password: str,
        jwt_secret: str,
        jwt_algorithm: str,
        token_bytes: int,
        max_login_attempts_per_minute: int,
        session_ttl_sec: int,
    ) -> None:
        self._username = username
        self._password = password
        self._jwt_secret = jwt_secret
        self._jwt_algorithm = jwt_algorithm
        self._token_bytes = token_bytes
        self._session_ttl_sec = session_ttl_sec
        self._login_limiter = RateLimiter(max_attempts=max_login_attempts_per_minute, window_seconds=60)

    def verify_credentials(
        self,
        username: str,
        password: str,
        client_ip: str = "unknown",
    ) -> AuthResult:
        allowed, retry_after = self._login_limiter.is_allowed(client_ip)
        if not allowed:
            return AuthResult(
                success=False,
                error="Too many login attempts. Please try again later.",
                retry_after=retry_after,
            )

        self._login_limiter.record_attempt(client_ip)

        if not self._username or not self._password:
            return AuthResult(success=False, error="Server configuration error")

        username_valid = hmac.compare_digest(username.encode(), self._username.encode())
        password_valid = hmac.compare_digest(password.encode(), self._password.encode())
        if not (username_valid and password_valid):
            return AuthResult(success=False, error="Invalid credentials")

        self._login_limiter.reset(client_ip)
        token, session_id, expires_at = self.issue_token(username)
        return AuthResult(
            success=True,
            token=token,
            session_id=session_id,
            username=username,
            expires_at=expires_at,
        )

    def issue_token(self, username: str) -> tuple[str, str, float]:
        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(seconds=self._session_ttl_sec)
        session_id = secrets.token_hex(self._token_bytes)
        payload = {
            "username": username,
            "iat": now.timestamp(),
            "exp": expires_at.timestamp(),
            "jti": session_id,
        }
        token = jwt.encode(payload, self._jwt_secret, algorithm=self._jwt_algorithm)
        return token, session_id, expires_at.timestamp()

    def verify_token(self, token: str) -> tuple[bool, str | None, TokenPayload | None]:
        try:
            payload = jwt.decode(
                token,
                self._jwt_secret,
                algorithms=[self._jwt_algorithm],
            )
            return True, None, TokenPayload(
                username=str(payload["username"]),
                exp=float(payload["exp"]),
                iat=float(payload["iat"]),
                jti=str(payload["jti"]),
            )
        except jwt.ExpiredSignatureError:
            return False, "Token invalid or expired", None
        except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
            return False, "Token invalid or expired", None
