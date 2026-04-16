"""
Hubtel SMS Gateway integration for Ghana.

Configuration via environment variables:
  HUBTEL_CLIENT_ID     — Hubtel API client ID
  HUBTEL_CLIENT_SECRET — Hubtel API client secret
  HUBTEL_SENDER_ID     — Sender name shown to recipients (e.g. "NTC Bolga")

Set SMS_ENABLED=true to activate sending. When disabled, messages are logged but not sent.
"""

import logging
import requests
from django.conf import settings
from .models import SmsLog

logger = logging.getLogger(__name__)

HUBTEL_API_URL = 'https://smsc.hubtel.com/v1/messages/send'


def _is_enabled() -> bool:
    return getattr(settings, 'SMS_ENABLED', False)


def _get_credentials() -> tuple[str, str, str]:
    return (
        getattr(settings, 'HUBTEL_CLIENT_ID', ''),
        getattr(settings, 'HUBTEL_CLIENT_SECRET', ''),
        getattr(settings, 'HUBTEL_SENDER_ID', 'NTC Bolga'),
    )


def send_sms(phone: str, message: str) -> SmsLog:
    """
    Send a single SMS via Hubtel and log it.
    Returns the SmsLog record (SENT or FAILED).
    """
    log = SmsLog.objects.create(recipient=phone, message=message, status='PENDING')

    if not _is_enabled():
        logger.info(f'SMS disabled — would send to {phone}: {message[:50]}...')
        log.status = 'SENT'
        log.provider_ref = 'disabled-mode'
        log.save()
        return log

    client_id, client_secret, sender_id = _get_credentials()
    if not client_id or not client_secret:
        log.status = 'FAILED'
        log.error_message = 'Missing Hubtel credentials'
        log.save()
        return log

    try:
        resp = requests.post(
            HUBTEL_API_URL,
            json={
                'From': sender_id,
                'To': phone,
                'Content': message,
            },
            auth=(client_id, client_secret),
            timeout=15,
        )
        if resp.status_code in (200, 201):
            data = resp.json()
            log.status = 'SENT'
            log.provider_ref = data.get('MessageId', '')
            log.save()
        else:
            log.status = 'FAILED'
            log.error_message = f'HTTP {resp.status_code}: {resp.text[:500]}'
            log.save()
    except Exception as e:
        log.status = 'FAILED'
        log.error_message = str(e)[:500]
        log.save()
        logger.exception(f'SMS send failed for {phone}')

    return log


def send_bulk_sms(recipients: list[dict]) -> list[SmsLog]:
    """
    Send SMS to multiple recipients.
    Each entry: {'phone': '+233...', 'message': '...'}
    Returns list of SmsLog records.
    """
    logs = []
    for r in recipients:
        log = send_sms(r['phone'], r['message'])
        logs.append(log)
    return logs
