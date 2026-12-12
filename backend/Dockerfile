FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml ./
COPY semiom ./semiom
RUN pip install --no-cache-dir . && useradd --create-home semiom
USER semiom
EXPOSE 8000
CMD ["uvicorn", "semiom.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
