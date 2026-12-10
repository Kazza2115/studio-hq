FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev
# La session WhatsApp est conservée dans /app/auth (à monter en volume)
VOLUME /app/auth
CMD ["node", "dist/index.js"]
