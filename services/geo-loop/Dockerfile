FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY bandit.py cloudflare_ai.py db.py memory.py migrate.py rewards.py schema.sql server.py slow_loop_cron.py worker_db.py mcp_tools.py ./

EXPOSE 8080

CMD ["sh", "-c", "python migrate.py && uvicorn server:app --host 0.0.0.0 --port ${PORT:-8080}"]
