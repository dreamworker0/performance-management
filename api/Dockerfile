FROM node:22-slim

WORKDIR /app

# Prisma가 필요로 하는 OpenSSL 설치
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci --omit=dev
RUN npx prisma generate

COPY dist ./dist

ENV NODE_ENV=production
ENV PORT=8080

# 비루트 실행 (컨테이너 하드닝) — node:22-slim 기본 제공 사용자.
# 빌드 산출물은 read-only로만 필요하므로 소유권 변경 없이 그대로 실행 가능.
USER node

EXPOSE 8080

CMD ["node", "dist/index.js"]
