import asyncio
from dataclasses import dataclass

from app.settings import Settings
from database.manager import DBManager
from service.llm import ChatClient
from service.storage import ArtifactStore


@dataclass
class AppContext:
    settings: Settings
    db_manager: DBManager
    storage: ArtifactStore
    llm: ChatClient
    # Native inference is memory hungry: every stage task takes a slot before it claims work.
    stage_slots: asyncio.Semaphore
