"""
EmailService — transactional email for results, promotions, and other
student-facing notifications. Send via the Celery task wrappers below
(`send_result_email_task`, `send_promotion_email_task`) so SMTP failures
are retried and never block the request thread.
"""
from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail

from .base import BaseService


class EmailService(BaseService):
    service_name = "EmailService"

    def send_result_notification(
        self,
        student_email: str,
        student_name: str,
        course_name: str,
        grade: str,
    ) -> None:
        subject = f"Your Result Has Been Published — {settings.SCHOOL['SIGNOFF_NAME']}"
        message = (
            f"Dear {student_name},\n\n"
            f"Your result for {course_name} has been published.\n"
            f"Grade: {grade}\n\n"
            f"Log in to view your full result: {settings.FRONTEND_BASE_URL}\n\n"
            f"{settings.SCHOOL['SIGNOFF_NAME']} Academic Office"
        )
        try:
            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[student_email],
                fail_silently=False,
            )
            self.log_info(f"Result notification sent to {student_email}")
        except Exception as exc:
            self.log_error(
                f"Failed to send result notification to {student_email}: {exc}"
            )
            raise

    def send_promotion_notification(
        self,
        student_email: str,
        student_name: str,
        new_level: int,
    ) -> None:
        subject = f"Academic Promotion — {settings.SCHOOL['SIGNOFF_NAME']}"
        message = (
            f"Dear {student_name},\n\n"
            f"Congratulations. You have been promoted to Level {new_level}.\n\n"
            f"Log in to register for your new semester: "
            f"{settings.FRONTEND_BASE_URL}\n\n"
            f"{settings.SCHOOL['SIGNOFF_NAME']} Academic Office"
        )
        try:
            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[student_email],
                fail_silently=False,
            )
            self.log_info(f"Promotion notification sent to {student_email}")
        except Exception as exc:
            self.log_error(
                f"Failed to send promotion notification to {student_email}: {exc}"
            )
            raise


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def send_result_email_task(
    self,
    student_email: str,
    student_name: str,
    course_name: str,
    grade: str,
) -> None:
    try:
        EmailService().send_result_notification(
            student_email, student_name, course_name, grade
        )
    except Exception as exc:
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def send_promotion_email_task(
    self,
    student_email: str,
    student_name: str,
    new_level: int,
) -> None:
    try:
        EmailService().send_promotion_notification(
            student_email, student_name, new_level
        )
    except Exception as exc:
        raise self.retry(exc=exc)
