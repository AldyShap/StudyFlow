from pydantic_settings import BaseSettings, SettingsConfigDict
from pathlib import Path
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy import URL
import os

BASE_DIR = Path(__file__).parent.parent

class AuthJWT(BaseModel):
    # Local development uses ignored files. Vercel uses the key values below.
    private_key_path: Path = BASE_DIR / ".secrets" / "jwt-private.pem"
    public_key_path: Path = BASE_DIR / ".secrets" / "jwt-public.pem"
    private_key: SecretStr | None = None
    public_key: str | None = None
    algorithm: str = "RS256"
    access_token_expire_minutes: int = 15

class Settings(BaseSettings):

    DB_HOST: str
    DB_PORT: int
    DB_USER: str
    DB_PASSWORD: str
    DB_NAME: str
    DB_SSL: bool | None = None
    CORS_ORIGINS: list[str] = Field(default_factory=list)
    CRON_SECRET: SecretStr | None = None
    TELEGRAM_BOT_TOKEN: str | None = None
    TELEGRAM_BOT_USERNAME: str | None = None
    TELEGRAM_WEBHOOK_SECRET: str | None = None

    auth_jwt: AuthJWT = AuthJWT()

    @property
    def ASYNC_DATABASE_URL(self) -> str:
        return URL.create(
            "postgresql+asyncpg", username=self.DB_USER, password=self.DB_PASSWORD,
            host=self.DB_HOST, port=self.DB_PORT, database=self.DB_NAME,
        ).render_as_string(hide_password=False)

    @property
    def database_ssl_enabled(self) -> bool:
        return self.DB_HOST.lower().endswith(".neon.tech") or bool(self.DB_SSL)

    @property
    def on_vercel(self) -> bool:
        return bool(os.getenv("VERCEL"))

    model_config = SettingsConfigDict(
        env_file=".env",
        env_nested_delimiter="__",
    )




settings = Settings()
