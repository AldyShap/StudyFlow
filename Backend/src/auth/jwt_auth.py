from schemas import UserCreate
from models import UserORM
from sqlalchemy import select
from auth import utils as auth_utils
from pydantic import BaseModel

from fastapi import APIRouter, HTTPException, Depends, Form, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials, OAuth2PasswordBearer

from jwt.exceptions import InvalidTokenError

from database import get_db, AsyncSession
from typing import Annotated


SessionDep = Annotated[AsyncSession, Depends(get_db)]

# httpBearer = HTTPBearer()
oauth2_bearer  = OAuth2PasswordBearer(tokenUrl="/jwt-auth/login")

class TokenInfo(BaseModel):
    access_token: str
    token_type: str

router = APIRouter(prefix="/jwt-auth", tags=["JWT Authentication"])

async def validate_auth_user(
    session: SessionDep,
    username: str = Form(),
    password: str = Form(),
):
    stmt = select(UserORM).where(UserORM.username == username)
    res = await session.execute(stmt)
    result = res.scalar_one_or_none()

    unauth_exeption = HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="user not found or username/password is incorrect"
            )
    if not result:
        raise unauth_exeption
    
    if not auth_utils.validate_password(
        password=password,
        hashed_password=result.password
    ):
        raise unauth_exeption

    return result

@router.post("/login", response_model=TokenInfo)
async def register_user(logined_user: UserORM = Depends(validate_auth_user)):
    

    jwt_payload = {
        "sub": logined_user.username,
        "username": logined_user.username,
        "email": logined_user.email
    }

    token = auth_utils.encode_jwt(jwt_payload)

    return TokenInfo(
        access_token=token,
        token_type="Bearer"
    )

@router.post("/register")
async def registration(user: UserCreate, session: SessionDep):
    unauth_exeption = HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="user already exists"
        )
    
    user_exists_stmt = await session.execute(
            select(UserORM).where(UserORM.username == user.username)
        )
    if user_exists_stmt.scalar_one_or_none():
        raise unauth_exeption
    
    new_user = UserORM(
        username=user.username,
        password=auth_utils.hash_password(user.password),
        email=user.email,
    )
    session.add(new_user)
    await session.commit()

    return {
        "user": user.username,
        "message": "has successfully registered!"
    }


def get_current_token_payload(
        # credentials: HTTPAuthorizationCredentials = Depends(http_bearer),
        token: str = Depends(oauth2_bearer),
):
    # access_token = credentials.credentials
    access_token = token
    try:
        payload_decode = auth_utils.decode_jwt(encoded_token=access_token)
    except InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"error token"
        )

    return payload_decode

async def get_current_auth_user(
        session: SessionDep,
        payload: dict = Depends(get_current_token_payload),
        
):
    username: str | None = payload.get("sub")
    is_exists_user = select(UserORM).where(UserORM.username == username)
    result = await session.execute(is_exists_user)
    result = result.scalar_one_or_none()
    unauth_exeption = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="user not found or username/password is incorrect"
    )
    if not result:
        raise unauth_exeption

    return result


@router.get("/users/me")
async def auth_user_check_self_info(
    payload: dict = Depends(get_current_token_payload),
    user: UserORM = Depends(get_current_auth_user)
    
):
    iat = payload.get('iat')
    return {
        "username": user.username,
        "email": user.email,
        "login at": iat
    }