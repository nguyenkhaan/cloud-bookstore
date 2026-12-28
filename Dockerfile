# syntax=docker/dockerfile:1
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Restore dependencies first for better layer caching
COPY backend.sln ./
COPY app/backend/backend.csproj app/backend/
RUN dotnet restore app/backend/backend.csproj

# Copy backend source and publish framework-dependent release build
COPY app/backend/ app/backend/
RUN dotnet publish app/backend/backend.csproj -c Release -o /app/publish --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

ENV PORT=8080 ASPNETCORE_ENVIRONMENT=Production
COPY --from=build /app/publish ./
USER $APP_UID

EXPOSE 8080
ENTRYPOINT ["/bin/sh", "-c", "ASPNETCORE_HTTP_PORTS=\"${PORT:-8080}\" exec dotnet backend.dll \"$@\"", "--"]
