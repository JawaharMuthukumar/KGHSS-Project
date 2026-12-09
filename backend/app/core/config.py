from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "GHSS Kangayampalayam API"
    api_v1_prefix: str = "/api/v1"
    database_url: str = "postgresql+psycopg2://postgres:password@localhost:5432/ghss_portal"
    jwt_secret_key: str = "development-only-change-this-secret"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    cors_origins: str = "http://localhost:5173"
    # Web push (phone notifications); push is off while the keys are blank
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "https://kghss-project.vercel.app"
    cron_secret: str = ""  # guards /push/reminders, called by an external cron
    # Supabase Storage for public website images (Render's disk is wiped on deploy); blank = local uploads/ folder
    supabase_url: str = ""
    supabase_service_key: str = ""
    # Gmail API (OAuth refresh token of the school Gmail) for password-reset OTP mails; blank = email off
    gmail_client_id: str = ""
    gmail_client_secret: str = ""
    gmail_refresh_token: str = ""
    gmail_sender: str = ""
    # Cloudflare Turnstile secret key (login / forgot-password / contact bot check); blank = check off
    turnstile_secret_key: str = ""
    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
