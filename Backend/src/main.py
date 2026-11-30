import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI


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
from notifications_scheduler import scheduler_loop
from database import async_session_maker


@asynccontextmanager
async def lifespan(app: FastAPI):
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


