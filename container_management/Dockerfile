# Container Management Service (CMS) -- the job *enqueuer*.
#
# It never touches Docker: it validates a deployment job and RPUSHes it onto
# `deployments:queue`, where container_deploy (CDS) picks it up. So this image
# needs nothing beyond Python and an HTTP client -- no docker CLI, no git, no
# privileged mounts. Contrast container_deploy/Dockerfile, which needs all three.
FROM python:3.12-slim AS runtime

# PYTHONUNBUFFERED so `docker compose logs -f cms` streams instead of sitting in
# a block buffer -- the usual reason a containerised FastAPI "logs nothing".
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PORT=8000

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# CMS uses FLAT imports (`import config`, not `app.config`), so the modules must
# sit directly in WORKDIR and uvicorn must be given `main:app`. Copying them
# individually rather than `COPY . .` keeps tests and the local .env out even if
# .dockerignore is ever lost.
COPY main.py config.py models.py backends.py jobqueue.py security.py ./

# Unprivileged runtime user. Created rather than reused because python:slim,
# unlike node:alpine, ships no non-root account.
RUN useradd --system --create-home --shell /usr/sbin/nologin cms
USER cms

EXPOSE 8000

# /health is a liveness probe only. /ready is the one that round-trips Redis, so
# probing it here would recycle the container during an Upstash hiccup even
# though the process is fine and the control plane's error envelope already
# surfaces the outage as something actionable.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import os,urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/health',timeout=3).status==200 else 1)"

# Reads $PORT so a side-by-side run (`-e PORT=18000`) moves the app and the
# healthcheck together. JSON form wrapping `sh -c` because the variable needs a
# shell to expand, while `exec` keeps uvicorn as PID 1 so it still receives
# SIGTERM on `docker compose down` instead of being killed after the grace.
CMD ["sh", "-c", "exec python -m uvicorn main:app --host 0.0.0.0 --port ${PORT} --workers 1 --log-level info"]
