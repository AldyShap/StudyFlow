from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import String
from sqlalchemy.pool import NullPool
import ssl
from typing import Annotated
from config import settings


connect_args = {"server_settings": {"timezone": "UTC"}}
if settings.database_ssl_enabled:
    connect_args["ssl"] = ssl.create_default_context()

pool_options = {"poolclass": NullPool} if settings.on_vercel else {"pool_size": 5, "max_overflow": 10}
engine = create_async_engine(
    settings.ASYNC_DATABASE_URL, echo=False, connect_args=connect_args, **pool_options,
)

async_session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False) # It's session factory which is intended for getting async_session_maker() as session

u_50 = Annotated[str, 50] # mapped_column(String(50)) the limit of the simbols

class Base(DeclarativeBase):
    type_annotation_map = {
        u_50: String(50)
    }

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session_maker() as session:
        yield session


