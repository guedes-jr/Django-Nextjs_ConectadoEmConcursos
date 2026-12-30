from decimal import Decimal
from pathlib import Path
import json
import os
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent.parent


def env_list(name: str, default: str = "") -> list[str]:
    """Return a clean comma-separated environment variable as a list."""
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "")
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.sites",
    "rest_framework",
    "rest_framework.authtoken",
    "corsheaders",
    "channels",
    "django_q",
    "dj_rest_auth",
    "dj_rest_auth.registration",
    "allauth",
    "allauth.account",
    "allauth.socialaccount",
    "allauth.socialaccount.providers.google",
    "apps.core",
    "apps.users",
    "apps.sketches",
    "apps.questions",
    "apps.studies",
    "apps.workspace",
    "apps.chat",
    "apps.billing",
    "apps.concursos",
    "apps.backoffice",
    "apps.notifications",
]

# OpenRouter is the default AI provider; paid routing requires explicit opt-in.
AI_PROVIDER = os.getenv("AI_PROVIDER", "openrouter")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "")
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openrouter/free")
OPENROUTER_ALLOW_PAID = os.getenv("OPENROUTER_ALLOW_PAID", "false").lower() == "true"
# Correção de discursivas: modelo próprio, que pode ser pago. Vazio deixa o recurso desligado.
ESSAY_MODEL = os.getenv("ESSAY_MODEL", "").strip()
# Abaixo deste valor, em dólares, a equipe recebe o aviso de saldo baixo.
AI_BALANCE_ALERT_USD = Decimal(os.getenv("AI_BALANCE_ALERT_USD", "2"))
OPENROUTER_TIMEOUT = int(os.getenv("OPENROUTER_TIMEOUT", "45"))
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-5.4-mini")
OPENAI_API_URL = os.getenv("OPENAI_API_URL", "https://api.openai.com/v1/responses")
OPENAI_TIMEOUT = int(os.getenv("OPENAI_TIMEOUT", "45"))
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "no-reply@conectadoemquestoes.local")
EMAIL_BACKEND = os.getenv("EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend")
EMAIL_HOST = os.getenv("EMAIL_HOST", "localhost")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "25"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "false").lower() == "true"
EMAIL_USE_SSL = os.getenv("EMAIL_USE_SSL", "false").lower() == "true"
EMAIL_TIMEOUT = int(os.getenv("EMAIL_TIMEOUT", "15"))
# Avisos no celular (Web Push). Sem a chave, o recurso não aparece para o aluno.
WEBPUSH_PRIVATE_KEY = os.getenv("WEBPUSH_PRIVATE_KEY", "")
EMAIL_SSL_CERTFILE = os.getenv("EMAIL_SSL_CERTFILE") or None
EMAIL_SSL_KEYFILE = os.getenv("EMAIL_SSL_KEYFILE") or None

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "apps.core.observability.RequestObservabilityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "allauth.account.middleware.AccountMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "config" / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
                "config.context_processors.app_globals",
            ],
        },
    }
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [REDIS_URL]},
    },
}

OFFICIAL_EXAM_DOWNLOAD_LIMIT = int(os.getenv("OFFICIAL_EXAM_DOWNLOAD_LIMIT", "10"))
OFFICIAL_EXAM_DOWNLOAD_WINDOW_SECONDS = int(os.getenv("OFFICIAL_EXAM_DOWNLOAD_WINDOW_SECONDS", "3600"))

Q_CLUSTER = {
    "name": os.getenv("Q_NAME", "conectadoemconcursos"),
    "workers": int(os.getenv("Q_WORKERS", "2")),
    "recycle": 500,
    "timeout": int(os.getenv("Q_TIMEOUT", "90")),
    "retry": int(os.getenv("Q_RETRY", "1200")),
    "compress": True,
    "save_limit": 250,
    "queue_limit": 500,
    "cpu_affinity": 1,
    "redis": {"host": os.getenv("Q_REDIS_HOST", "127.0.0.1"), "port": int(os.getenv("Q_REDIS_PORT", "6379")), "db": int(os.getenv("Q_REDIS_DB", "1"))},
}

if os.getenv("DB_ENGINE") == "django.db.backends.postgresql":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.getenv("DB_NAME", "conectado_concursos"),
            "USER": os.getenv("DB_USER", "conectado_dev"),
            "PASSWORD": os.getenv("DB_PASSWORD", ""),
            "HOST": os.getenv("DB_HOST", "127.0.0.1"),
            "PORT": os.getenv("DB_PORT", "5432"),
            "OPTIONS": {"sslmode": os.environ["DB_SSLMODE"]} if os.getenv("DB_SSLMODE") else {},
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": Path(os.getenv("DB_SQLITE_PATH", BASE_DIR / "db.sqlite3")),
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Sao_Paulo"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
MEDIA_URL = os.getenv("MEDIA_URL", "/media/")
MEDIA_ROOT = Path(os.getenv("MEDIA_ROOT", BASE_DIR / "media"))
OFFICIAL_EXAMS_ROOT = Path(os.getenv("OFFICIAL_EXAMS_ROOT", BASE_DIR / "private" / "official-exams"))

BACKUP_DIR = Path(os.getenv("BACKUP_DIR", BASE_DIR / "backups"))
BACKUP_KEEP = int(os.getenv("BACKUP_KEEP", "20"))
PG_DUMP_BIN = os.getenv("PG_DUMP_BIN", "pg_dump")
PG_RESTORE_BIN = os.getenv("PG_RESTORE_BIN", "pg_restore")
BACKUP_COMMAND_TIMEOUT = int(os.getenv("BACKUP_COMMAND_TIMEOUT", "600"))
BACKUP_MAX_FILES = int(os.getenv("BACKUP_MAX_FILES", "100000"))
BACKUP_MAX_UNPACKED_BYTES = int(os.getenv("BACKUP_MAX_UNPACKED_BYTES", "10737418240"))

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

SITE_ID = 1

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework.authentication.SessionAuthentication",
        "dj_rest_auth.jwt_auth.JWTCookieAuthentication",
    ),
}

# Vincula JWTs ao hash da senha; trocas de senha invalidam credenciais antigas.
SIMPLE_JWT = {"CHECK_REVOKE_TOKEN": True}

REST_USE_JWT = True
JWT_AUTH_COOKIE = "access"
JWT_AUTH_REFRESH_COOKIE = "refresh"
JWT_AUTH_HTTPONLY = True

REST_AUTH = {
    "REGISTER_SERIALIZER": "apps.core.registration.TermsRegisterSerializer",
    "LOGIN_SERIALIZER": "apps.core.auth_serializers.LoginWithBlockStatusSerializer",
}

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000").rstrip("/")
LOGIN_REDIRECT_URL = f"{FRONTEND_URL}/dashboard"
LOGOUT_REDIRECT_URL = FRONTEND_URL

SOCIALACCOUNT_LOGIN_ON_GET = True
ACCOUNT_LOGOUT_ON_GET = True

AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "allauth.account.auth_backends.AuthenticationBackend",
]

CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS")
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS")

CORS_ALLOW_CREDENTIALS = True

ACCOUNT_LOGIN_METHODS = {"email"}
ACCOUNT_SIGNUP_FIELDS = ["email*", "username*", "password1*", "password2*"]
ACCOUNT_EMAIL_VERIFICATION = "none"

SOCIALACCOUNT_PROVIDERS = {
    "google": {
        "SCOPE": ["profile", "email"],
        "AUTH_PARAMS": {"access_type": "online"},
    }
}
SOCIALACCOUNT_ADAPTER = "apps.core.adapters.CustomSocialAccountAdapter"
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
if GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET:
    SOCIALACCOUNT_PROVIDERS["google"]["APPS"] = [
        {"client_id": GOOGLE_CLIENT_ID, "secret": GOOGLE_CLIENT_SECRET, "key": ""}
    ]

# Fontes externas de concursos e notícias (sincronizadas via `sync_sources`).
# Valores para CONCURSOS_SOURCES: pci, google-news, rss, community
CONCURSOS_SOURCES = os.getenv("CONCURSOS_SOURCES", "pci,google-news")

CONCURSOS = {
    "timeout": int(os.getenv("CONCURSOS_HTTP_TIMEOUT", "25")),
    "pci": {
        "url": os.getenv("CONCURSOS_PCI_URL", "https://www.pciconcursos.com.br/concursos/"),
        "timeout": int(os.getenv("CONCURSOS_HTTP_TIMEOUT", "25")),
        "delay": float(os.getenv("CONCURSOS_HTTP_DELAY", "0")),
    },
    "google_news": {
        "query": os.getenv("CONCURSOS_GN_QUERY", "concurso público"),
        "category": os.getenv("CONCURSOS_GN_CATEGORY", "Destaques"),
        "limit": int(os.getenv("CONCURSOS_GN_LIMIT", "25")),
        "timeout": int(os.getenv("CONCURSOS_HTTP_TIMEOUT", "25")),
    },
    "rss_feeds": [],       # [{url, category, filter, timeout}]
    "community": [],       # [{"name", "url", "items_path", "fields", "status_map"}]
}

# Importação de questões (comando `sync_questions` e fila de aprovação).
# "80% do enunciado bater" é a régua de duplicata: entre o limiar de suspeita e o
# de duplicata a questão entra na fila com aviso, e acima dele com o mesmo
# gabarito ela nem entra.
QUESTIONS_DUPLICATE_THRESHOLD = float(os.getenv("QUESTIONS_DUPLICATE_THRESHOLD", "0.80"))
QUESTIONS_SUSPICIOUS_THRESHOLD = float(os.getenv("QUESTIONS_SUSPICIOUS_THRESHOLD", "0.60"))

# Teto padrão de itens por execução, para uma fonte grande não derrubar o worker.
QUESTIONS_IMPORT_LIMIT = int(os.getenv("QUESTIONS_IMPORT_LIMIT", "500"))

# Configuração por fonte, indexada pelo `slug` do `QuestionSource`. Cada entrada é
# lida por um adapter de `apps.questions.ingest.sources`:
#
#   QUESTIONS_SOURCES = {
#       "concursos-publicos": {
#           "url": "https://exemplo.org/api/questoes",  # public_api / official_index
#           "path": "/srv/dados/provas.csv",           # open_dataset
#           "item_url": "https://exemplo.org/prova/{banca}/{exam}",  # official_index
#           "mapping": {"source_id": "codigo"},       # renomeia colunas/keys da fonte
#           "timeout": 25,
#       },
#   }
QUESTIONS_SOURCES = json.loads(os.getenv("QUESTIONS_SOURCES", "{}"))

OFFICIAL_EXAM_EXPORT_MAX_FILES = int(os.getenv("OFFICIAL_EXAM_EXPORT_MAX_FILES", "50"))
OFFICIAL_EXAM_EXPORT_MAX_BYTES = int(os.getenv("OFFICIAL_EXAM_EXPORT_MAX_BYTES", str(500 * 1024 * 1024)))

AUDIT_RETENTION_DAYS = int(os.getenv("AUDIT_RETENTION_DAYS", "365"))
AUDIT_EXPORT_MAX_ROWS = int(os.getenv("AUDIT_EXPORT_MAX_ROWS", "1000"))
REPORT_EXPORT_MAX_ROWS = int(os.getenv("REPORT_EXPORT_MAX_ROWS", "1000"))

DIAGNOSTICS_ENABLED = os.getenv("DIAGNOSTICS_ENABLED", "0") == "1"
# Lista explícita de arquivos que podem aparecer no diagnóstico; não aceita caminhos enviados pelo navegador.
DIAGNOSTICS_LOG_FILES = tuple(path.strip() for path in os.getenv("DIAGNOSTICS_LOG_FILES", "").split(",") if path.strip())

# Diagnostic collectors use fixed budgets and a server-configured health snapshot.
DIAGNOSTICS_LOG_MAX_BYTES = int(os.getenv("DIAGNOSTICS_LOG_MAX_BYTES", "1048576"))
DIAGNOSTICS_LOG_MAX_LINES = int(os.getenv("DIAGNOSTICS_LOG_MAX_LINES", "5000"))
DIAGNOSTICS_LOG_EXPORT_LINES = int(os.getenv("DIAGNOSTICS_LOG_EXPORT_LINES", "500"))
DIAGNOSTICS_LOG_EXPORT_MAX_BYTES = int(os.getenv("DIAGNOSTICS_LOG_EXPORT_MAX_BYTES", "262144"))
DIAGNOSTICS_QUERY_TIMEOUT_MS = int(os.getenv("DIAGNOSTICS_QUERY_TIMEOUT_MS", "3000"))
DIAGNOSTICS_RESULT_MAX_BYTES = int(os.getenv("DIAGNOSTICS_RESULT_MAX_BYTES", "32768"))
DIAGNOSTICS_REQUESTS_PER_MINUTE = int(os.getenv("DIAGNOSTICS_REQUESTS_PER_MINUTE", "60"))
DIAGNOSTICS_ROUTINES_PER_MINUTE = int(os.getenv("DIAGNOSTICS_ROUTINES_PER_MINUTE", "6"))
DIAGNOSTICS_HEALTH_FILE = os.getenv("DIAGNOSTICS_HEALTH_FILE", "")
DIAGNOSTICS_HEALTH_MAX_AGE_SECONDS = int(os.getenv("DIAGNOSTICS_HEALTH_MAX_AGE_SECONDS", "300"))
DIAGNOSTICS_SLOW_QUERY_STATS = os.getenv("DIAGNOSTICS_SLOW_QUERY_STATS", "0") == "1"
DIAGNOSTICS_APP_VERSION = os.getenv("APP_VERSION", "")

# Stripe Checkout: disabled until keys and recurring Price IDs are configured.
STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "")
STRIPE_LIVE_MODE = os.getenv("STRIPE_LIVE_MODE", "0") == "1"
STRIPE_PRICE_IDS = json.loads(os.getenv("STRIPE_PRICE_IDS", "{}"))

# Safe structured failure metadata for the host log collector.
LOGGING = {"version": 1, "disable_existing_loggers": False, "handlers": {"error_console": {"class": "logging.StreamHandler"}},
           "loggers": {"conectado.errors": {"handlers": ["error_console"], "level": "ERROR", "propagate": False}}}
CORS_EXPOSE_HEADERS = ["X-Request-ID"]

# Hosted Efí Cobranças checkout (Bolix/Pix, boleto and credit card).
BILLING_GATEWAY = os.getenv("BILLING_GATEWAY", "stripe")
ASAAS_API_KEY = os.getenv("ASAAS_API_KEY", "")
ASAAS_WEBHOOK_TOKEN = os.getenv("ASAAS_WEBHOOK_TOKEN", "")
ASAAS_SANDBOX = os.getenv("ASAAS_SANDBOX", "1") == "1"
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", REDIS_URL)
CELERY_TASK_IGNORE_RESULT = True
EFI_CLIENT_ID = os.getenv("EFI_CLIENT_ID", "")
EFI_CLIENT_SECRET = os.getenv("EFI_CLIENT_SECRET", "")
EFI_SANDBOX = os.getenv("EFI_SANDBOX", "1") == "1"
EFI_NOTIFICATION_URL = os.getenv("EFI_NOTIFICATION_URL", "")
