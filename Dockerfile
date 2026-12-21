# Imagen única: compila la interfaz y la API, y la API sirve ambas en el mismo puerto.
# Al partir aplica las migraciones y, si la base está vacía, carga el paquete de datos.

FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json frontend/.npmrc ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-alpine AS backend
WORKDIR /app/backend
COPY backend/package*.json backend/.npmrc ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=3000 \
    DATOS_DIR=/app/datos \
    FRONTEND_DIR=/app/frontend/dist
WORKDIR /app/backend
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/dist ./dist
COPY --from=backend /app/backend/package.json ./
COPY backend/db ./db
COPY datos /app/datos
COPY --from=frontend /app/frontend/dist /app/frontend/dist
USER node
EXPOSE 3000
CMD ["sh", "-c", "node dist/db/preparar.js && node dist/main.js"]
