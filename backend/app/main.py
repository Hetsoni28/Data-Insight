# app/main.py
import sys
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from loguru import logger
from prometheus_fastapi_instrumentator import Instrumentator
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.exceptions import (
    AIServiceException,
    ConflictException,
    ForbiddenException,
    ResourceNotFoundException,
    StorageQuotaExceededException,
    TenantMovingException,
    TenantQuotaExceededException,
    UnauthorizedException,
    ValidationException,
    ai_service_handler,
    conflict_handler,
    forbidden_handler,
    quota_exceeded_handler,
    resource_not_found_handler,
    storage_quota_handler,
    tenant_moving_handler,
    unauthorized_handler,
    validation_handler,
)
from app.core.rate_limit import limiter
from app.core.request_metrics import record_request
from app.core.websockets import manager as ws_manager
from app.db.session import engine

# ─── Loguru Configuration ─────────────────────────────────────────────────────
logger.remove()
logger.add(
    sys.stdout,
    format="<green>{time:YYYY-MM-DD HH:mm:ss}</green> | <level>{level: <8}</level> | <cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - <level>{message}</level>",
    level="DEBUG" if settings.APP_ENV == "development" else "INFO",
    colorize=True,
    diagnose=False,  # would print the values of variables, including passwords
)
logger.add(
    "logs/data_insight_{time:YYYY-MM-DD}.log",
    rotation="1 day",
    retention="30 days",
    compression="zip",
    level="INFO",
    diagnose=False,
)


from app.db.redis import close_redis_pool
from app.db.router import db_router
from app.middleware.tenant_middleware import TenantMiddleware


# ─── Application Lifespan ─────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown lifecycle.
    - Startup: Initialize connections, warm caches
    - Shutdown: Close DB + Redis connections cleanly
    """
    logger.info(
        f"Starting {settings.APP_NAME} v{settings.APP_VERSION} [{settings.APP_ENV}]",
    )
    await ws_manager.start_listener()
    yield
    logger.info(f"Shutting down {settings.APP_NAME}...")
    await ws_manager.stop_listener()
    await engine.dispose()
    await db_router.dispose_all()
    await close_redis_pool()
    logger.info("All connections closed.")


# ─── Application Factory ──────────────────────────────────────────────────────
def create_app() -> FastAPI:
    app = FastAPI(
        title=f"{settings.APP_NAME} API",
        description="Enterprise AI Business Intelligence Platform — API Documentation",
        version=settings.APP_VERSION,
        lifespan=lifespan,
        # Hide Swagger docs in production
        docs_url="/docs" if settings.APP_ENV == "development" else None,
        redoc_url="/redoc" if settings.APP_ENV == "development" else None,
        openapi_url="/openapi.json" if settings.APP_ENV == "development" else None,
    )

    # ─── Rate Limiter ─────────────────────────────────────────────────────
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)  # type: ignore

    # ─── Tenant Isolation Middleware ──────────────────────────────────────────
    app.add_middleware(TenantMiddleware)

    # ─── Global Unhandled Exception Handler ──────────────────────────────────
    def unhandled_error_response(request: Request, exc: Exception) -> JSONResponse:
        request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        logger.exception(f"Unhandled exception | request_id={request_id} | {exc}")
        return JSONResponse(
            status_code=500,
            content={
                "error": "INTERNAL_SERVER_ERROR",
                "message": "An unexpected error occurred. Our engineering team has been notified.",
                "code": "DI-BE-GLOBAL-001",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "request_id": request_id,
            },
        )

    # ─── Request ID Middleware ────────────────────────────────────────────────
    @app.middleware("http")
    async def add_request_id(request: Request, call_next):
        request_id = str(uuid.uuid4())
        request.state.request_id = request_id
        started = time.perf_counter()
        status_code = 500
        try:
            try:
                response = await call_next(request)
            except Exception as exc:
                # Answered here and not in an exception handler: those run outside
                # the CORS middleware, and browsers would hide the answer.
                response = unhandled_error_response(request, exc)
            status_code = response.status_code
        finally:
            record_request((time.perf_counter() - started) * 1000, status_code)
        response.headers["X-Request-ID"] = request_id
        return response

    # Added last, so it is the outermost one: browsers only show an answer with CORS
    # headers, also when it comes from a middleware above.
    # ─── CORS Middleware ──────────────────────────────────────────────────────
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    # ─── Register Custom Exception Handlers ──────────────────────────────────
    app.add_exception_handler(ResourceNotFoundException, resource_not_found_handler)  # type: ignore
    app.add_exception_handler(UnauthorizedException, unauthorized_handler)  # type: ignore
    app.add_exception_handler(ForbiddenException, forbidden_handler)  # type: ignore
    app.add_exception_handler(ConflictException, conflict_handler)  # type: ignore
    app.add_exception_handler(ValidationException, validation_handler)  # type: ignore
    app.add_exception_handler(TenantQuotaExceededException, quota_exceeded_handler)  # type: ignore
    app.add_exception_handler(StorageQuotaExceededException, storage_quota_handler)  # type: ignore
    app.add_exception_handler(AIServiceException, ai_service_handler)  # type: ignore
    app.add_exception_handler(TenantMovingException, tenant_moving_handler)  # type: ignore

    # ─── Pydantic Validation Error Handler ───────────────────────────────────
    @app.exception_handler(RequestValidationError)
    async def pydantic_validation_handler(
        request: Request, exc: RequestValidationError,
    ):
        errors = []
        for error in exc.errors():
            field = " -> ".join(str(loc) for loc in error["loc"])
            errors.append({"field": field, "message": error["msg"]})

        import logging
        logging.getLogger("app.validation").debug("Validation errors: %s", errors)

        return JSONResponse(
            status_code=422,
            content={
                "error": "VALIDATION_ERROR",
                "message": "Input validation failed. Please check the fields below.",
                "code": "DI-BE-GLOBAL-005",
                "errors": errors,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "request_id": getattr(request.state, "request_id", str(uuid.uuid4())),
            },
        )

    # ─── Register API Routes ──────────────────────────────────────────────
    app.include_router(api_router, prefix="/api/v1")

    from app.api.v1.websockets import router as ws_router

    app.include_router(ws_router, prefix="/api/v1", tags=["WebSockets"])

    # ─── Static Assets Mount ──────────────────────────────────────────────
    # Uploaded files are never mounted publicly: api/v1/local_storage.py serves
    # them through signed links.
    import os

    from fastapi.staticfiles import StaticFiles

    static_dir = os.path.join(os.path.dirname(__file__), "static")
    os.makedirs(static_dir, exist_ok=True)
    app.mount(
        "/static",
        StaticFiles(directory=static_dir),
        name="static",
    )

    # ─── Prometheus Metrics ───────────────────────────────────────────────
    Instrumentator(
        should_group_status_codes=True,
        should_ignore_untemplated=True,
        should_respect_env_var=True,
        env_var_name="ENABLE_METRICS",
        excluded_handlers=["/health", "/metrics"],
    ).instrument(app).expose(app, endpoint="/metrics", tags=["System"])

    # ─── Health Check Endpoint ────────────────────────────────────────────────
    @app.get("/health", tags=["System"], summary="Health Check")
    async def health_check():
        """Platform health check endpoint.
        Used by Docker, load balancers, and monitoring systems.
        Returns 200 if the API is running correctly.
        """
        return {
            "status": "ok",
            "app": settings.APP_NAME,
            "version": settings.APP_VERSION,
            "environment": settings.APP_ENV,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    return app


# ─── Application Instance ─────────────────────────────────────────────────────
app = create_app()
