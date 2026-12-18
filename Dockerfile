FROM node:22-alpine AS web
WORKDIR /build
COPY package*.json ./
RUN npm ci
COPY index.html vite.config.js tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY backend/requirements.txt backend/requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir -r backend/requirements.txt && useradd -u 10001 --create-home crm && mkdir .local && chown crm .local
COPY backend/main.py backend/enterprise.py backend/commercial.py backend/access.py backend/tenancy.py backend/migration_001.py backend/migration_002.py backend/delivery.py backend/saas.py backend/recovery.py backend/mobile.py backend/registers.py backend/operations.py backend/assets.py backend/asset_profiles.py backend/label_printer.py ./backend/
COPY --from=web /build/dist ./dist
USER crm
EXPOSE 8010
CMD ["sh","-c","test -n \"$DATABASE_URL\" && exec python -m uvicorn backend.main:app --no-proxy-headers --host 0.0.0.0 --port 8010"]
