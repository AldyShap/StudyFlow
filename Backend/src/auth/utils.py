import jwt
from config import settings
from typing import Any
import bcrypt
from datetime import datetime, timedelta, timezone

def encode_jwt(
    payload: dict[str, Any],
    private_key: str | None = None,
    algorithm: str | None = None,
    expire_minutes: int | None = None,
    expire_timedelta: timedelta | None = None,
):
    to_encode = payload.copy()
    now = datetime.now(timezone.utc)

    if expire_timedelta is not None:
        expire = now + expire_timedelta
    else:
        lifetime = (
            settings.auth_jwt.access_token_expire_minutes
            if expire_minutes is None
            else expire_minutes
        )
        expire = now + timedelta(minutes=lifetime)

    to_encode.update(
        exp=expire,
        iat=now,
    )
    signing_key = private_key or settings.auth_jwt.private_key_path.read_text()
    signing_algorithm = algorithm or settings.auth_jwt.algorithm
    return jwt.encode(to_encode, signing_key, algorithm=signing_algorithm)

def decode_jwt(
    encoded_token: str | bytes,
    public_key: str | None = None,
    algorithm: str | None = None,
):
    verification_key = public_key or settings.auth_jwt.public_key_path.read_text()
    verification_algorithm = algorithm or settings.auth_jwt.algorithm
    return jwt.decode(
        encoded_token,
        verification_key,
        algorithms=[verification_algorithm],
        options={"require": ["exp", "sub"]},
    )

def hash_password(password: str) -> bytes:
    salt = bcrypt.gensalt()
    pwd_bytes: bytes = password.encode()
    return bcrypt.hashpw(pwd_bytes, salt)

def validate_password(password: str, hashed_password: bytes) -> bool:
    return bcrypt.checkpw(
        password.encode(), hashed_password
    )
