import asyncio
import secrets
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware


from auth.jwt_auth import router as auth_router
from task_router import router as router_task
from month_router import router as router_month
from projects_router import router as router_project
from analytics_router import router as router_analytics
from notes_router import router as router_notes
from dashboard_router import router as router_dashboard
from calendar_router import router as router_calendar
from notifications_router import router as router_notifications
from graph_router import router as router_graph
from notifications_scheduler import scheduler_loop, run_scheduled_jobs
from database import async_session_maker, engine
from config import settings


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.on_vercel:
        yield
        return
    scheduler_task = asyncio.create_task(
        scheduler_loop(async_session_maker),
        name="studyflow-notification-scheduler",
    )
    app.state.notification_scheduler = scheduler_task
    try:
        yield
    finally:
        scheduler_task.cancel()
        with suppress(asyncio.CancelledError):
            await scheduler_task


app = FastAPI(title="StudyFlow API service", version="1.0.0", lifespan=lifespan)

origins = settings.CORS_ORIGINS or ([] if settings.on_vercel else ["http://localhost:5173", "http://127.0.0.1:5173"])
if "*" in origins:
    raise ValueError("CORS_ORIGINS must contain explicit origins")
app.add_middleware(
    CORSMiddleware, allow_origins=origins, allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Idempotency-Key"],
)

app.include_router(auth_router)
app.include_router(router_task)
app.include_router(router_project)
app.include_router(router_month)
app.include_router(router_analytics)
app.include_router(router_notes)
app.include_router(router_dashboard)
app.include_router(router_calendar)
app.include_router(router_notifications)
app.include_router(router_graph)


@app.get("/internal/scheduled-jobs", include_in_schema=False)
async def scheduled_jobs(authorization: str | None = Header(default=None)):
    secret = settings.CRON_SECRET
    if secret is None or not secret.get_secret_value():
        raise HTTPException(status_code=503, detail="Scheduler is not configured")
    expected = f"Bearer {secret.get_secret_value()}"
    if not authorization or not secrets.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return await run_scheduled_jobs(engine, async_session_maker)

@app.get("/")
def root():
    return {
        "message": "StudyFLow is running successfully!"
    }

@app.get("/health")
def health_check():
    return {
        "status": "Okay"
    }


