# Imagem de uma calculadora RTC da Receita Federal (regime regular ou Simples Nacional).
# Os dois projetos usam o mesmo banco SQLite, gerado pelas migrações Flyway do regime regular.

# Versão do Java de cada etapa: vem do pom.xml de cada versão da Receita (o compose passa os valores).
ARG JAVA=25
ARG JAVA_DB=25

# ---------- 1) Banco de dados (Flyway do regime regular) ----------
FROM maven:3.9-eclipse-temurin-${JAVA_DB} AS db
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
ARG DB_REF=1.7.2
RUN git clone --depth 1 --branch ${DB_REF} https://github.com/ReceitaFederal/calculadora-rtc-regime-regular.git /src/rg
WORKDIR /src/rg
RUN mkdir -p calculadora/db \
 && mvn flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf --batch-mode --errors -q

# ---------- 2) Build da API ----------
FROM maven:3.9-eclipse-temurin-${JAVA} AS build
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
ARG REPO
ARG REF
RUN git clone --depth 1 --branch ${REF} https://github.com/ReceitaFederal/${REPO}.git /src/app
WORKDIR /src/app
RUN mvn clean package -DskipTests --batch-mode -q \
 && cp "$(ls target/*.jar | grep -v original | head -1)" /app.jar

# ---------- 3) Runtime ----------
FROM eclipse-temurin:${JAVA}-jre
# Roda sem root: se algum dia houver falha na calculadora, o processo não tem poder sobre o container.
RUN useradd --system --uid 10001 --home /app calculadora
WORKDIR /app
COPY --from=build /app.jar app.jar
COPY --from=db --chown=calculadora:calculadora /src/rg/calculadora/db/calculadora-pro.db calculadora/db/calculadora-pro.db
RUN chown -R calculadora:calculadora /app
USER calculadora
ENV SPRING_PROFILES_ACTIVE=offline
ENTRYPOINT ["java", "-jar", "app.jar"]
