# Production TLS proposal

This proposal documents two options. The deployment owner selects and verifies the topology before production deployment.

## Production-style Compose inputs

Keep the Firebase service-account file in an access-controlled directory outside both build contexts, the repository and its backend directory. The backend, Celery worker and Celery beat mount it read-only at `/run/secrets/firebase-service-account.json`. A missing host source fails the bind. At the deploy stop, the owner handles any key rotation and image/cache cleanup from the loop's deploy-time notes. [Loop deploy-time notes](../../../../outputs/loop/DEPLOY-NOTES.md)

From the repository root, prepare `.env.prod` using `.env.prod.example`. Set `FIREBASE_CREDENTIALS_HOST_PATH` either as an exported host variable or as the first non-comment, nonblank assignment in `.env.prod`. Use a literal absolute path, with forward slashes and a drive prefix on Windows, for example `C:/private/firebase.json`. For spaces in the file, use single quotes around the entire path. Use no interpolation, backslashes, embedded quotes, inline comments or separate assignments of the key. An empty shell override or two differing definitions fails preflight. If using an export, leave the sample assignment commented out. Use the same project root, shell environment and env file for both steps, with a local Docker engine.

The owner runs `sh scripts/deploy-preflight.sh .env.prod` first using a POSIX shell with Python 3 on the Docker host (Git Bash and native Python on Windows). The script checks the resolved target and reports only the result and failure class. Then use `docker compose --env-file .env.prod up --build` with the same shell environment. Backend and worker runtime values come from the service env file except for the explicit Compose overrides. The database inputs, allowed-host base list and six public Firebase build settings must be populated. Supply the public feature-specific Vite settings for enabled payment, authentication or notification features.

## Option A with a trusted upstream TLS terminator

The default deployment serves HTTP from frontend port 80 and forwards requests to Django with an HTTPS scheme assertion. Place a trusted TLS terminator in front of it, and allow only that terminator to reach the frontend's HTTP listener. Use a private network or listener binding plus an access control/firewall rule enforced on the host. Verify that direct, insecure production access is unavailable. The terminator owns the public redirect to HTTPS.

## Option B with standalone nginx TLS

A future Compose override can mount a deployment-local `nginx.conf.production` rendered from `nginx.conf.production.template` using only `envsubst '${UNIFLOW_DOMAIN}'`, expose 443 and HTTP redirect/challenge handling, and keep certificate and ACME challenge volumes persistent. The restricted substitution preserves nginx's `$host` and `$request_uri` variables. Use a temporary HTTP challenge-only configuration to obtain the first certificate before starting the TLS configuration, which references certificate paths. Renew certificates on a schedule, validate the resulting configuration and reload nginx only after success. A failed renewal must alert the owner while preserving the last working certificate and listener. Adjust health checks to follow the expected redirect or directly verify HTTPS with the intended hostname and certificate. This proposal leaves the override and certificate automation unexecuted.

## Public HSTS policy and deployment checks

The selected public HTTPS entry must emit exactly one consistent `Strict-Transport-Security` policy on the app document, representative static assets, API responses and HTTPS redirect responses. Configure the terminator or standalone nginx to apply the policy consistently and avoid sending duplicate upstream headers. Make the entry's policy agree with Django's three HSTS settings. The existing Django production max-age default is 31536000 seconds and both includeSubDomains and preload default off. For a fresh rollout, explicitly start with `SECURE_HSTS_SECONDS=300` and ramp after verifying representative traffic. Enable includeSubDomains only after confirming HTTPS for all affected names. Preload is a separate deliberate opt-in with domain eligibility and submission requirements. Follow the Modern Web Guidance **Web Security** guide (§1.1 and HSTS).

At the deploy stop, verify public HTTPS and the HTTP-to-HTTPS redirect, the header on each HTTPS response class above including redirects, and the inaccessible direct production port-80 entry under Option A. Verify both image builds, both nginx configurations, a real 10 MiB multipart CSV upload, and readable/missing credential-mount outcomes in a disposable setting.
