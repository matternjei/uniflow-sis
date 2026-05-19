FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_API_BASE_URL=/api/v1
ARG VITE_USE_DJANGO_BACKEND=true
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_USE_DJANGO_BACKEND=$VITE_USE_DJANGO_BACKEND

RUN npm run build

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
