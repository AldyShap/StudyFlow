from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import String
from typing import Annotated
from config import settings


engine = create_async_engine(
    url=settings.ASYNC_DATABASE_URL, # the url itself
    echo=True, # log all the SQL statements
    pool_size=5, # the number of connections
    max_overflow=10, # the number extra connections that can be created after the pool is full
    # The database stores application timestamps without a timezone. Pin the
    # session timezone so server-generated timestamps use a stable UTC value.
    connect_args={"server_settings": {"timezone": "UTC"}},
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


