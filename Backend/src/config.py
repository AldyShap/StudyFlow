from pydantic_settings import BaseSettings, SettingsConfigDict
from pathlib import Path
from pydantic import BaseModel

BASE_DIR = Path(__file__).parent.parent

class AuthJWT(BaseModel):
    # Keep signing material out of the source tree. These defaults point to
    # ignored local keys; deployments should set AUTH_JWT__*_KEY_PATH explicitly.
    private_key_path: Path = BASE_DIR / ".secrets" / "jwt-private.pem"
    public_key_path: Path = BASE_DIR / ".secrets" / "jwt-public.pem"
    algorithm: str = "RS256"
    access_token_expire_minutes: int = 15

class Settings(BaseSettings):

    DB_HOST: str
    DB_PORT: int
    DB_USER: str
    DB_PASSWORD: str
    DB_NAME: str
    TELEGRAM_BOT_TOKEN: str | None = None
    TELEGRAM_BOT_USERNAME: str | None = None
    TELEGRAM_WEBHOOK_SECRET: str | None = None

    auth_jwt: AuthJWT = AuthJWT()

    @property
    def ASYNC_DATABASE_URL(self) -> str:
        return f"postgresql+asyncpg://{self.DB_USER}:{self.DB_PASSWORD}@{self.DB_HOST}:{self.DB_PORT}/{self.DB_NAME}"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_nested_delimiter="__",
    )




settings = Settings()

