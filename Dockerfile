FROM node:24-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

COPY client/package*.json ./client/
RUN npm ci --prefix client

COPY . .
RUN npm run build:client

ENV PORT=5000
EXPOSE 5000
CMD ["node", "server/index.js"]
