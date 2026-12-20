FROM node:26-alpine

# Create app directory
WORKDIR /usr/src/app

# Copy package manifests first for layer caching
COPY package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev

# Copy application source
COPY . .

# Run as non-root user for security
USER node

EXPOSE 3000

CMD ["node", "server.js"]
