"""
Authentication and authorization for the CHRONO-BUZZ buzzer system.

Features:
- JWT-based session management
- Rate limiting for login attempts
- Secure credential validation
- Token refresh capability
"""
import hashlib
import hmac
import secrets
import time
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional
from collections import defaultdict

import jwt
from pydantic import BaseModel

from .config import config

logger = logging.getLogger(__name__)


class TokenPayload(BaseModel):
    """JWT token payload structure."""
    username: str
    exp: float
    iat: float
    jti: str  # JWT ID for token revocation


class AuthResult(BaseModel):
    """Result of authentication attempt."""
    success: bool
    token: Optional[str] = None
    error: Optional[str] = None
    retry_after: Optional[int] = None  # Seconds until next attempt allowed


class RateLimiter:
    """
    Simple in-memory rate limiter.
    
    For production with multiple server instances, 
    replace with Redis-based implementation.
    """
    
    def __init__(self, max_attempts: int, window_seconds: int = 60):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, list[float]] = defaultdict(list)
    
    def is_allowed(self, key: str) -> tuple[bool, int]:
        """
        Check if action is allowed for given key.
        
        Returns:
            (allowed: bool, retry_after: int seconds)
        """
        now = time.time()
        window_start = now - self.window_seconds
        
        # Clean old attempts
        self._attempts[key] = [t for t in self._attempts[key] if t > window_start]
        
        if len(self._attempts[key]) >= self.max_attempts:
            oldest = min(self._attempts[key])
            retry_after = int(oldest + self.window_seconds - now) + 1
            return False, retry_after
        
        return True, 0
    
    def record_attempt(self, key: str) -> None:
        """Record an attempt for the given key."""
        self._attempts[key].append(time.time())
    
    def reset(self, key: str) -> None:
        """Reset attempts for the given key (e.g., after successful login)."""
        self._attempts.pop(key, None)


class AuthManager:
    """
    Manages authentication and authorization.
    
    Thread-safe for use with asyncio.
    """
    
    def __init__(self):
        self._login_limiter = RateLimiter(
            max_attempts=config.security.max_login_attempts_per_minute,
            window_seconds=60
        )
        self._revoked_tokens: set[str] = set()
        self._token_cleanup_threshold = 1000  # Clean up after this many revoked tokens
    
    def _get_secret(self) -> str:
        """Get JWT secret, raising error if not configured."""
        secret = config.security.jwt_secret
        if not secret:
            raise RuntimeError("JWT_SECRET not configured")
        return secret
    
    def _constant_time_compare(self, a: str, b: str) -> bool:
        """Constant-time string comparison to prevent timing attacks."""
        return hmac.compare_digest(a.encode(), b.encode())
    
    def verify_credentials(self, username: str, password: str, client_ip: str = "unknown") -> AuthResult:
        """
        Verify admin credentials with rate limiting.
        
        Args:
            username: Provided username
            password: Provided password
            client_ip: Client IP for rate limiting
            
        Returns:
            AuthResult with token if successful
        """
        # Check rate limit
        allowed, retry_after = self._login_limiter.is_allowed(client_ip)
        if not allowed:
            logger.warning(f"Rate limit exceeded for IP: {client_ip}")
            return AuthResult(
                success=False,
                error="Too many login attempts. Please try again later.",
                retry_after=retry_after
            )
        
        # Record this attempt
        self._login_limiter.record_attempt(client_ip)
        
        # Verify credentials using constant-time comparison
        expected_username = config.security.admin_username
        expected_password = config.security.admin_password
        
        if not expected_username or not expected_password:
            logger.error("Admin credentials not configured")
            return AuthResult(success=False, error="Server configuration error")
        
        username_valid = self._constant_time_compare(username, expected_username)
        password_valid = self._constant_time_compare(password, expected_password)
        
        if not (username_valid and password_valid):
            logger.warning(f"Failed login attempt for user: {username} from IP: {client_ip}")
            return AuthResult(success=False, error="Invalid credentials")
        
        # Generate token on success
        self._login_limiter.reset(client_ip)
        token = self.generate_token(username)
        
        logger.info(f"Successful login for user: {username}")
        return AuthResult(success=True, token=token)
    
    def generate_token(self, username: str) -> str:
        """
        Generate a JWT token for an authenticated admin.
        
        Args:
            username: Authenticated username
            
        Returns:
            JWT token string
        """
        now = datetime.now(timezone.utc)
        expiration = now + timedelta(hours=config.security.jwt_expiration_hours)
        
        payload = {
            "username": username,
            "exp": expiration.timestamp(),
            "iat": now.timestamp(),
            "jti": secrets.token_hex(16)  # Unique token ID
        }
        
        return jwt.encode(
            payload,
            self._get_secret(),
            algorithm=config.security.jwt_algorithm
        )
    
    def verify_token(self, token: str) -> tuple[bool, Optional[str], Optional[TokenPayload]]:
        """
        Verify a JWT token.
        
        Args:
            token: JWT token string
            
        Returns:
            (is_valid, error_message, payload)
        """
        try:
            payload = jwt.decode(
                token,
                self._get_secret(),
                algorithms=[config.security.jwt_algorithm]
            )
            
            # Check if token was revoked
            jti = payload.get("jti")
            if jti and jti in self._revoked_tokens:
                return False, "Token has been revoked", None
            
            return True, None, TokenPayload(**payload)
            
        except jwt.ExpiredSignatureError:
            return False, "Token has expired", None
        except jwt.InvalidTokenError as e:
            logger.warning(f"Invalid token: {e}")
            return False, "Invalid token", None
    
    def revoke_token(self, token: str) -> bool:
        """
        Revoke a token (for logout).
        
        Args:
            token: JWT token to revoke
            
        Returns:
            True if successfully revoked
        """
        try:
            payload = jwt.decode(
                token,
                self._get_secret(),
                algorithms=[config.security.jwt_algorithm],
                options={"verify_exp": False}  # Allow revoking expired tokens
            )
            
            jti = payload.get("jti")
            if jti:
                self._revoked_tokens.add(jti)
                
                # Cleanup old revoked tokens periodically
                if len(self._revoked_tokens) > self._token_cleanup_threshold:
                    self._cleanup_revoked_tokens()
                
                return True
                
        except jwt.InvalidTokenError:
            pass
        
        return False
    
    def _cleanup_revoked_tokens(self) -> None:
        """Remove expired tokens from revocation list."""
        now = time.time()
        valid_revoked = set()
        
        for jti in self._revoked_tokens:
            # Keep tokens that might still be valid
            # In practice, you'd need to store expiration with each jti
            # This is a simplified version
            pass
        
        # For now, just clear if too many (simple approach)
        # Production should use Redis with TTL
        if len(self._revoked_tokens) > self._token_cleanup_threshold:
            logger.info("Clearing revoked token cache")
            self._revoked_tokens.clear()
    
    def refresh_token(self, token: str) -> Optional[str]:
        """
        Refresh a valid token with a new expiration.
        
        Args:
            token: Current valid JWT token
            
        Returns:
            New token or None if current token is invalid
        """
        is_valid, error, payload = self.verify_token(token)
        
        if not is_valid or not payload:
            return None
        
        # Revoke old token
        self.revoke_token(token)
        
        # Generate new token
        return self.generate_token(payload.username)


# Global auth manager instance
auth_manager = AuthManager()
