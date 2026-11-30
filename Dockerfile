FROM node:24.22.1
RUN npm install -g corepack@latest && corepack enable

WORKDIR /wallet
COPY . ./

RUN pnpm clean
RUN pnpm install --frozen-lockfile
