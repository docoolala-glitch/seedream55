# 把老师端（生成课件的后台）部署到公网用的镜像。
# 运行时必须提供 ARK_API_KEY 和 ADMIN_PASSWORD 两个环境变量；
# 生成的课件保存在 /app/lessons，需要挂载持久化存储，否则重启后丢失。
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs ./
COPY lib ./lib
COPY public ./public
ENV HOST=0.0.0.0 PORT=8080
EXPOSE 8080
VOLUME /app/lessons
CMD ["node", "server.mjs"]
