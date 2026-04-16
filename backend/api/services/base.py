"""
BaseService — shared logging surface for UniFlow service classes.

Service methods that modify the database should use `transaction.atomic()`
directly. When a service method also queues a Celery task, the task must be
queued inside `transaction.on_commit()` so the worker never reads
uncommitted state. See architecture_rules.md (Rule 3).
"""
import logging

logger = logging.getLogger(__name__)


class BaseService:
    service_name: str = "BaseService"

    def log_info(self, message: str) -> None:
        logger.info(f"[{self.service_name}] {message}")

    def log_error(self, message: str) -> None:
        logger.error(f"[{self.service_name}] {message}")

    def log_warning(self, message: str) -> None:
        logger.warning(f"[{self.service_name}] {message}")
