from .base import BaseService
from .email_service import EmailService
from .grade_service import GradeService
from .gpa_service import GPAService
from .mounting_service import MountingService
from .promotion_service import PromotionService
from .registration_service import RegistrationService
from .result_service import ResultService

__all__ = [
    "BaseService",
    "EmailService",
    "GradeService",
    "GPAService",
    "ResultService",
    "MountingService",
    "PromotionService",
    "RegistrationService",
]
