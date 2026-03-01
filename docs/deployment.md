
# Deployment & Operations Checklist

## 1. Infrastructure (Docker & Kubernetes)

- [ ] **Dockerfile**: Multi-stage build for React (Builder -> Nginx) and Django (Python Slim).
- [ ] **Docker Compose**: For local dev (App + DB + Redis).
- [ ] **K8s Manifests**: Deployment, Service, and Ingress resources.

## 2. Security Hardening

- [ ] **Secrets Management**: Move all API keys/DB creds to Environment Variables (AWS Secrets Manager / Vault).
- [ ] **SSL/TLS**: Enforce HTTPS via Let's Encrypt or Cloud Provider LB.
- [ ] **CSP**: Configure Content Security Policy headers to prevent XSS.
- [ ] **Rate Limiting**: Configure Nginx or Django Throttling (e.g., 100 req/min for API).

## 3. CI/CD Pipeline (GitHub Actions)

- [ ] **Test Stage**: Run `pytest` and `npm test` on PR.
- [ ] **Lint Stage**: Check code style (Black/Flake8, ESLint).
- [ ] **Build Stage**: Build Docker images and push to Registry (ECR/DockerHub).
- [ ] **Deploy Stage**: Apply K8s manifests to Staging/Prod cluster.

## 4. Database

- [ ] **Backups**: Automated daily backups to S3 (pg_dump).
- [ ] **Migrations**: Run `python manage.py migrate` as a pre-deploy hook.
- [ ] **Pooling**: Use `pgbouncer` for connection pooling.

## 5. Monitoring

- [ ] **Logs**: Aggregate logs (ELK Stack or CloudWatch).
- [ ] **Errors**: Sentry integration for frontend/backend crash reporting.
- [ ] **Metrics**: Prometheus/Grafana for API latency and DB load.
