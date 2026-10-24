# Imagem do backend (Java 25). O JAR e gerado ANTES, fora do Docker (mvn package): assim a construcao para ARM64 (a t4g da AWS) so copia o arquivo
# e nao compila nada sob emulacao. Contexto: a pasta backend/. Uso: docker build -t temandei-api backend
FROM eclipse-temurin:25-jre

# curl so para o healthcheck; usuario sem privilegio; /data/files e onde ficam os arquivos dos clientes (um volume)
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home-dir /app temandei \
    && mkdir -p /app /data/files && chown -R temandei /app /data

WORKDIR /app
COPY target/temandei-backend-*.jar /app/app.jar

USER temandei
ENV SPRING_PROFILES_ACTIVE=prod \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=65 -XX:+ExitOnOutOfMemoryError -Dfile.encoding=UTF-8"
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=5 \
    CMD curl -fsS http://localhost:8080/actuator/health || exit 1
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
