"""JWT Authentication for admin access"""
import jwt
import os
from datetime import datetime, timedelta
from dotenv import load_dotenv

load_dotenv()

ADMIN_USERNAME = os.getenv('ADMIN_USERNAME', 'admin')
ADMIN_PASSWORD = os.getenv('ADMIN_PASSWORD', 'admin123')
JWT_SECRET = os.getenv('JWT_SECRET', 'default-secret-change-me')
JWT_ALGORITHM = 'HS256'
JWT_EXPIRATION_HOURS = 24


def verify_credentials(username: str, password: str) -> bool:
    """Verify admin credentials"""
    return username == ADMIN_USERNAME and password == ADMIN_PASSWORD


def generate_token(username: str) -> str:
    """Generate JWT token for authenticated admin"""
    payload = {
        'username': username,
        'exp': datetime.utcnow() + timedelta(hours=JWT_EXPIRATION_HOURS),
        'iat': datetime.utcnow()
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def verify_token(token: str) -> bool:
    """Verify JWT token validity"""
    try:
        jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return True
    except jwt.ExpiredSignatureError:
        print("⚠️ Token expired")
        return False
    except jwt.InvalidTokenError:
        print("⚠️ Invalid token")
        return False
