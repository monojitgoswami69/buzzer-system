"""Admin authentication helpers for backend-new."""

import hmac
import secrets


class AdminAuthManager:
    def __init__(self, username: str, password: str, token_bytes: int) -> None:
        self._username = username
        self._password = password
        self._token_bytes = token_bytes

    def verify_credentials(self, username: str, password: str) -> bool:
        if not self._username or not self._password:
            return False

        username_valid = hmac.compare_digest(username.encode(), self._username.encode())
        password_valid = hmac.compare_digest(password.encode(), self._password.encode())
        return username_valid and password_valid

    def issue_token(self) -> str:
        return secrets.token_urlsafe(self._token_bytes)
