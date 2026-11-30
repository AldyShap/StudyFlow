from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi import HTTPException

from auth import utils as auth_utils
from auth.jwt_auth import get_current_token_payload
from config import Settings


def signed_payload(payload):
    jwt_settings = auth_utils.settings.auth_jwt
    return jwt.encode(
        payload,
        jwt_settings.private_key_path.read_text(),
        algorithm=jwt_settings.algorithm,
    )


def assert_token_returns_401(token):
    with pytest.raises(HTTPException) as error:
        get_current_token_payload(token)
    assert error.value.status_code == 401


def test_valid_signed_token_is_accepted():
    token = auth_utils.encode_jwt({"sub": "test-user"})

    assert get_current_token_payload(token)["sub"] == "test-user"


def test_expired_signed_token_returns_401():
    token = auth_utils.encode_jwt(
        {"sub": "test-user"},
        expire_timedelta=timedelta(seconds=-1),
    )

    assert_token_returns_401(token)


def test_token_missing_exp_returns_401():
    token = signed_payload({"sub": "test-user"})

    assert_token_returns_401(token)


def test_token_missing_sub_returns_401():
    token = signed_payload({"exp": datetime.now(timezone.utc) + timedelta(minutes=1)})

    assert_token_returns_401(token)


def test_malformed_token_returns_401():
    assert_token_returns_401("not-a-jwt")


def test_invalid_rsa_signature_returns_401():
    token = auth_utils.encode_jwt({"sub": "test-user"})
    header, payload, signature = token.split(".")
    replacement = "A" if signature[0] != "A" else "B"

    assert_token_returns_401(f"{header}.{payload}.{replacement}{signature[1:]}")


def test_jwt_lifetime_can_be_set_through_nested_environment(monkeypatch):
    monkeypatch.setenv("AUTH_JWT__ACCESS_TOKEN_EXPIRE_MINUTES", "3")
    test_settings = Settings(
        DB_HOST="localhost",
        DB_PORT=5432,
        DB_USER="test-user",
        DB_PASSWORD="test-password",
        DB_NAME="test-db",
        _env_file=None,
    )

    assert test_settings.auth_jwt.access_token_expire_minutes == 3


def test_encode_jwt_reads_lifetime_from_current_settings(monkeypatch):
    monkeypatch.setattr(auth_utils.settings.auth_jwt, "access_token_expire_minutes", 2)

    token = auth_utils.encode_jwt({"sub": "test-user"})
    claims = auth_utils.decode_jwt(token)

    assert claims["exp"] - claims["iat"] == 120
