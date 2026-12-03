from pathlib import Path

import boto3
from botocore.config import Config
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class S3Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="S3__", extra="ignore", hide_input_in_errors=True, str_min_length=1,
    )

    bucket_name: str
    endpoint_url: str
    region_name: str
    access_key: SecretStr = Field(min_length=1)
    secret_key: SecretStr = Field(min_length=1)


class S3ArtifactStore:
    def __init__(self, settings: S3Settings) -> None:
        self.bucket = settings.bucket_name
        self.client = boto3.client(
            "s3", endpoint_url=settings.endpoint_url, region_name=settings.region_name,
            aws_access_key_id=settings.access_key.get_secret_value(),
            aws_secret_access_key=settings.secret_key.get_secret_value(),
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )

    def download(self, key: str, destination: Path) -> None:
        self.client.download_file(self.bucket, key, str(destination))

    def upload(self, source: Path, key: str) -> None:
        content_type = {".mp4": "video/mp4", ".jpg": "image/jpeg", ".json": "application/json"}[source.suffix]
        self.client.upload_file(str(source), self.bucket, key, ExtraArgs={"ContentType": content_type})

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)
