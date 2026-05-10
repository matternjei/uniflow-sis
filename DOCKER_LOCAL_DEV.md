# Docker Local Development

This project can run without WSL using Docker Desktop.

## One-time setup

1. Install Docker Desktop for Windows.
2. Start Docker Desktop and wait until it says the engine is running.
3. From PowerShell:

```powershell
cd C:\Users\matte\Desktop\uniflow-sis
copy .env.example .env.local
```

Fill `.env.local` with the real Firebase and Paystack values used by the app. The Docker compose file reads `.env.local` through Vite and uses safe local defaults for Postgres/Django unless overridden.

## Start the app

```powershell
cd C:\Users\matte\Desktop\uniflow-sis
docker compose -f docker-compose.dev.yml --env-file .env.local up --build
```

Frontend: http://localhost:3000
Backend: http://localhost:8000/api/v1/health/
Postgres: localhost:5432
Redis: localhost:6379

## Stop the app

```powershell
docker compose -f docker-compose.dev.yml down
```

## Reset local Docker database

This deletes only the Docker Postgres volume for this local dev stack.

```powershell
docker compose -f docker-compose.dev.yml down -v
```

## Useful checks

```powershell
docker compose -f docker-compose.dev.yml ps
docker compose -f docker-compose.dev.yml logs -f backend
docker compose -f docker-compose.dev.yml logs -f frontend
docker compose -f docker-compose.dev.yml exec backend python manage.py check
```
