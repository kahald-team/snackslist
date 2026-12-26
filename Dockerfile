FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.mjs ./
COPY src ./src
RUN npm run build

FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=9999

COPY server.js ./
COPY server ./server
COPY --from=build /app/dist ./dist

RUN mkdir -p /app/data

EXPOSE 9999

VOLUME ["/app/data"]

CMD ["node", "server.js"]
