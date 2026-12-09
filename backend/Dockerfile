FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml ./
COPY semion ./semion
RUN pip install --no-cache-dir . && useradd --create-home semion
USER semion
EXPOSE 8000
CMD ["uvicorn", "semion.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
