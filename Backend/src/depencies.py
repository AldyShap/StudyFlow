from fastapi import Depends
from database import get_db
from auth.jwt_auth import get_current_auth_user
from sqlalchemy.ext.asyncio import AsyncSession
from models import UserORM
from typing import Annotated

SessionDep = Annotated[AsyncSession, Depends(get_db)]
userDep = Annotated[UserORM, Depends(get_current_auth_user)]