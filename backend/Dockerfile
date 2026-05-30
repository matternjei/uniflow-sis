FROM python:3.12-slim

# Install system dependencies needed by psycopg2
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

COPY credentials/ /app/credentials/

EXPOSE 8080

# Collect static files for admin panel
RUN python manage.py collectstatic --noinput 2>/dev/null || true

# Production: migrate then start gunicorn
CMD ["sh", "-c", "python manage.py migrate --noinput && gunicorn uniflow.wsgi:application --bind 0.0.0.0:8080 --workers 2 --timeout 120"]
