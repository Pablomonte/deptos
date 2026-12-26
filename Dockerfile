# Imagen única para app y worker (deploy local/LAN; MVP chico, sin multi-stage).
# La app corre `npm start`; el worker, `npm run worker` (mismo build, otro command).
FROM node:22-alpine

WORKDIR /app
ENV TZ=America/Argentina/Buenos_Aires

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# El build de Next no toca la DB (todas las páginas son dinámicas), pero
# necesita un secret presente para inicializar los módulos de auth.
RUN npx prisma generate \
  && AUTH_SECRET=build-placeholder DATABASE_URL=postgresql://build:build@localhost/build npm run build

EXPOSE 3000
CMD ["npm", "start"]
