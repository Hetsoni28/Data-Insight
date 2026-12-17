"""Email service — SMTP integration with HTML templates.

Set SMTP_USER and SMTP_PASSWORD in .env to enable.
In development, OTPs are logged to console if credentials are empty.
"""

import asyncio
import email.utils
from datetime import datetime, timezone
from html import escape
import smtplib
from email.header import Header
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from urllib.parse import quote

import resend
from loguru import logger

from app.core.config import settings


# ── Brand Logo URL ──────────────────────────────────────────────────────────
# Mail apps block data: URIs and most of them (Gmail, Outlook) don't show SVG,
# so emails load a PNG from the website: frontend/public/email-logo.png.
# It shows in inboxes once FRONTEND_URL is your public website address.
def _logo_url() -> str:
    """Absolute URL of the email logo (dark text, for the light email background)."""
    return f"{settings.FRONTEND_URL.rstrip('/')}/email-logo.png"


# ── HTML Email Templates ──────────────────────────────────────────────────────
# Plain tables and inline styles, so the emails look the same in Gmail, Outlook
# and Apple Mail. No CSS animation on purpose: a mail app that half-supports it
# could leave the code or the button invisible.

_GREEN = "#059669"
_INK = "#0F172A"
_TEXT = "#475569"
_MUTED = "#94A3B8"
_LINE = "#E2E8F0"

_ROLE_NAMES = {
    "org_admin": "Admin",
    "tenant_admin": "Admin",
    "manager": "Manager",
    "analyst": "Analyst",
    "viewer": "Viewer",
}


def _role_name(role: str | None) -> str | None:
    if not role:
        return None
    return _ROLE_NAMES.get(role, role.replace("_", " ").title())


def _button(url: str, label: str) -> str:
    """A green button that also works in Outlook (table cell with a background)."""
    return f"""
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
        <tr>
          <td bgcolor="{_GREEN}" style="border-radius:8px;">
            <a href="{escape(url, quote=True)}" class="di-btn"
               style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;
                      color:#FFFFFF;text-decoration:none;border-radius:8px;background:{_GREEN};">
              {escape(label)}
            </a>
          </td>
        </tr>
      </table>"""


def _heading(text: str) -> str:
    return (
        f'<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:700;'
        f'color:{_INK};letter-spacing:-0.3px;">{text}</h1>'
    )


def _paragraph(text: str, margin: str = "0 0 24px") -> str:
    return f'<p style="margin:{margin};font-size:15px;line-height:1.65;color:{_TEXT};">{text}</p>'


def _base_html(content: str, preheader: str = "") -> str:
    """Wrap content in the Data Insight email frame: wordmark, white card, quiet footer."""
    year = datetime.now(timezone.utc).year
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="color-scheme" content="light only" />
  <title>Data Insight</title>
  <style>
    body, table, td, a {{ -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }}
    table, td {{ mso-table-lspace:0pt; mso-table-rspace:0pt; }}
    a.di-btn:hover {{ background:#047857 !important; }}
    @media (max-width:600px) {{
      .di-pad {{ padding:28px 24px !important; }}
      .di-code-text {{ font-size:30px !important; letter-spacing:8px !important; }}
    }}
  </style>
</head>
<body style="margin:0;padding:0;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{escape(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F8FAFC;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
          <tr>
            <td style="padding:0 4px 20px;">
              <img src="{escape(_logo_url(), quote=True)}" width="150" height="56" alt="Data Insight"
                   style="display:block;width:150px;height:56px;border:0;outline:none;text-decoration:none;
                          font-size:16px;font-weight:800;letter-spacing:0.5px;color:{_INK};" />
            </td>
          </tr>
          <tr>
            <td class="di-card di-pad" style="background:#FFFFFF;border:1px solid {_LINE};border-radius:12px;padding:36px 40px;">
              {content}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0;font-size:12px;line-height:1.6;color:{_MUTED};">
              You're getting this email because of an action on your Data Insight account.
              If it wasn't you, you can ignore it, nothing will change.<br />
              © {year} Data Insight
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def _otp_template(
    greeting: str,
    purpose: str,
    otp: str,
    expiry: str,
    button_url: str | None = None,
    button_label: str | None = None,
) -> str:
    """A 6-digit code email. The code is the main thing; the button is a shortcut."""
    button = ""
    if button_url and button_label:
        button = _button(button_url, button_label)
    return _base_html(
        f"""
      {_heading(escape(greeting))}
      {_paragraph(escape(purpose))}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
        <tr>
          <td class="di-code" align="center" style="background:#F8FAFC;border:1px solid {_LINE};border-radius:10px;padding:22px 12px;">
            <div style="font-size:11px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:{_MUTED};padding-bottom:8px;">Your code</div>
            <div class="di-code-text" style="font-family:'SF Mono',ui-monospace,Menlo,Consolas,monospace;font-size:36px;font-weight:700;letter-spacing:12px;padding-left:12px;color:{_INK};">{escape(otp)}</div>
          </td>
        </tr>
      </table>
      {button}
      {_paragraph(f"The code works for <strong style='color:{_INK};'>{escape(expiry)}</strong>. "
                  "Never share it with anyone, Data Insight staff will never ask for it.",
                  margin="0")}
    """,
        preheader=f"Your code is {otp}. It works for {expiry}.",
    )


# ── Public send functions ─────────────────────────────────────────────────────


async def send_email_verification(
    to_email: str, full_name: str | None, otp: str,
) -> None:
    """Send the 5-minute email verification OTP."""
    name = full_name.split()[0] if full_name else "there"
    html = _otp_template(
        greeting=f"Confirm your email, {name}",
        purpose="Enter this code to confirm your email address and open your Data Insight account.",
        otp=otp,
        expiry="5 minutes",
        button_url=f"{settings.FRONTEND_URL}/verify-email?email={quote(to_email)}",
        button_label="Enter code",
    )
    await _send(
        to=to_email,
        subject=f"Your Data Insight verification code: {otp}",
        html=html,
    )


async def send_password_reset(to_email: str, otp: str) -> None:
    """Send the 10-minute password reset OTP."""
    html = _otp_template(
        greeting="Reset your password",
        purpose=(
            "Someone asked to reset the password for this Data Insight account. "
            "Enter this code to choose a new one."
        ),
        otp=otp,
        expiry="10 minutes",
        button_url=f"{settings.FRONTEND_URL}/reset-password?email={quote(to_email)}",
        button_label="Enter code and new password",
    )
    await _send(
        to=to_email,
        subject=f"Reset your Data Insight password: {otp}",
        html=html,
    )


async def send_welcome_email(to_email: str, full_name: str | None) -> None:
    """Send a welcome email after successful email verification."""
    name = full_name.split()[0] if full_name else "there"
    html = _base_html(
        f"""
      {_heading(f"You're in, {escape(name)}")}
      {_paragraph("Your Data Insight account is ready. Upload your first spreadsheet "
                  "and ask it a question in plain English.")}
      {_button(f"{settings.FRONTEND_URL}/dashboard", "Go to your dashboard")}
      {_paragraph("Questions? Just reply to this email.", margin="0")}
    """,
        preheader="Your Data Insight account is ready.",
    )
    await _send(to=to_email, subject=f"Welcome to Data Insight, {name}!", html=html)


async def send_team_invite(
    to_email: str,
    invited_by: str,
    org_name: str,
    invite_url: str,
    role: str | None = None,
) -> None:
    """Send a team invitation email with an accept link."""
    org = escape(org_name or "your team")
    inviter = escape(invited_by or "Your admin")
    role_name = _role_name(role)

    rows = [("Workspace", org), ("Sign-in email", escape(to_email))]
    if role_name:
        rows.insert(1, ("Your role", escape(role_name)))
    details = "".join(
        f"""
          <tr>
            <td style="padding:11px 16px;font-size:13px;color:{_MUTED};width:110px;border-top:1px solid {_LINE if i else '#FFFFFF'};">{k}</td>
            <td style="padding:11px 16px;font-size:13px;font-weight:600;color:{_INK};border-top:1px solid {_LINE if i else '#FFFFFF'};">{v}</td>
          </tr>"""
        for i, (k, v) in enumerate(rows)
    )

    html = _base_html(
        f"""
      {_heading(f"Join {org} on Data Insight")}
      {_paragraph(f"<strong style='color:{_INK};'>{inviter}</strong> invited you to the "
                  f"<strong style='color:{_INK};'>{org}</strong> workspace. Accept to set your "
                  "name and password, and you'll go straight to your team's dashboards.")}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
             style="margin:0 0 24px;border:1px solid {_LINE};border-radius:10px;border-collapse:separate;">
        {details}
      </table>
      {_button(invite_url, "Accept invitation")}
      <p style="margin:0 0 6px;font-size:13px;line-height:1.6;color:{_TEXT};">Button not working? Paste this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:13px;line-height:1.6;word-break:break-all;">
        <a href="{escape(invite_url, quote=True)}" style="color:{_GREEN};text-decoration:underline;">{escape(invite_url)}</a>
      </p>
      {_paragraph("This invitation expires in <strong style='color:" + _INK + ";'>7 days</strong>. "
                  "If you weren't expecting it, you can ignore this email.", margin="0")}
    """,
        preheader=f"{invited_by} invited you to {org_name} on Data Insight.",
    )
    await _send(
        to=to_email, subject=f"You're invited to {org_name} on Data Insight", html=html,
    )


async def send_report_ready(
    to_email: str, full_name: str | None, report_name: str, report_url: str,
) -> None:
    """Send a notification when an AI report has finished generating."""
    name = full_name.split()[0] if full_name else "there"
    html = _base_html(
        f"""
      <h2 style="margin:0 0 10px;font-size:22px;font-weight:700;color:#0F172A;letter-spacing:-0.4px;">
        Your report is ready, {name}! 📊
      </h2>
      <p style="margin:0 0 28px;font-size:15px;color:#475569;line-height:1.6;">
        The AI has finished analysing your data and your executive report
        <strong style="color:#0F172A;">"{report_name}"</strong> is now ready to view.
      </p>
      <div style="text-align:center;margin-bottom:28px;">
        <a href="{report_url}"
           style="display:inline-block;background:#10B981;color:#ffffff;font-weight:600;
                  font-size:15px;padding:14px 36px;border-radius:10px;text-decoration:none;
                  box-shadow:0 4px 12px rgba(16,185,129,0.25);">
          View Report →
        </a>
      </div>
    """,
    )
    await _send(to=to_email, subject=f'Your report "{report_name}" is ready', html=html)


async def send_new_lead_notification(
    owner_email: str,
    lead_id: str,
    company_name: str,
    contact_person: str,
    business_email: str,
    company_size: str | None,
    industry: str | None,
    message: str | None,
    dashboard_url: str,
) -> None:
    """Notify the platform owner that a new demo/inquiry lead has arrived."""
    html = _base_html(
        f"""
      <h2 style="margin:0 0 10px;font-size:22px;font-weight:700;color:#0F172A;letter-spacing:-0.4px;">
        🔔 New Demo Request — {company_name}
      </h2>
      <p style="margin:0 0 20px;font-size:15px;color:#475569;line-height:1.6;">
        A new company has submitted a request to access Data Insight.
        Review their details and move them through the pipeline.
      </p>

      <div style="background:#F0FDF4;border:1.5px solid #86EFAC;border-radius:12px;padding:20px 24px;margin-bottom:24px;">
        <p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#059669;text-transform:uppercase;letter-spacing:1.5px;">Lead ID</p>
        <p style="margin:0;font-size:20px;font-weight:800;color:#0F172A;font-family:monospace;">{lead_id}</p>
      </div>

      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
        <tr><td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#64748B;font-weight:600;width:40%;">Company</td>
            <td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#0F172A;font-weight:700;">{company_name}</td></tr>
        <tr><td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#64748B;font-weight:600;">Contact</td>
            <td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#0F172A;font-weight:700;">{contact_person}</td></tr>
        <tr><td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#64748B;font-weight:600;">Email</td>
            <td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#10B981;font-weight:700;">{business_email}</td></tr>
        <tr><td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#64748B;font-weight:600;">Company Size</td>
            <td style="padding:8px 0;border-bottom:1px solid #F1F5F9;font-size:13px;color:#0F172A;font-weight:700;">{company_size or "—"}</td></tr>
        <tr><td style="padding:8px 0;font-size:13px;color:#64748B;font-weight:600;">Industry</td>
            <td style="padding:8px 0;font-size:13px;color:#0F172A;font-weight:700;">{industry or "—"}</td></tr>
      </table>

      {"<div style='background:#FFF7ED;border:1px solid #FED7AA;border-radius:10px;padding:16px;margin-bottom:24px;'><p style='margin:0 0 6px;font-size:11px;font-weight:700;color:#C2410C;text-transform:uppercase;letter-spacing:1px;'>Message</p><p style='margin:0;font-size:14px;color:#431407;line-height:1.6;'>" + (message or "No message provided") + "</p></div>" if True else ""}

      <div style="text-align:center;margin-bottom:24px;">
        <a href="{dashboard_url}"
           style="display:inline-block;background:#10B981;color:#ffffff;font-weight:700;
                  font-size:15px;padding:14px 36px;border-radius:10px;text-decoration:none;
                  box-shadow:0 4px 12px rgba(16,185,129,0.25);">
          Review in Dashboard →
        </a>
      </div>
      <p style="margin:0;font-size:12px;color:#94A3B8;text-align:center;line-height:1.5;">
        Go to Leads Pipeline in the Owner Dashboard to update the status and contact them.
      </p>
    """,
    )
    await _send(
        to=owner_email,
        subject=f"🔔 New Demo Request: {company_name} [{lead_id}]",
        html=html,
    )


async def send_lead_inquiry_confirmation(
    to_email: str,
    contact_person: str,
    company_name: str,
    lead_id: str,
) -> None:
    """Send a professional acknowledgement to the person who submitted the inquiry."""
    name = contact_person.split(maxsplit=1)[0] if contact_person else "there"
    html = _base_html(
        f"""
      <h2 style="margin:0 0 10px;font-size:22px;font-weight:700;color:#0F172A;letter-spacing:-0.4px;">
        Thank you, {name}! 🎉
      </h2>
      <p style="margin:0 0 24px;font-size:15px;color:#475569;line-height:1.6;">
        We've received your demo request for <strong style="color:#0F172A;">{company_name}</strong>.
        Our team will review your requirements and reach out within <strong style="color:#0F172A;">1 business day</strong>
        to schedule your personalised demo.
      </p>

      <div style="background:#F0FDF4;border:1.5px solid #86EFAC;border-radius:12px;padding:24px;text-align:center;margin-bottom:24px;">
        <p style="margin:0 0 6px;font-size:11px;font-weight:700;color:#059669;text-transform:uppercase;letter-spacing:1.5px;">Your Reference ID</p>
        <p style="margin:0;font-size:28px;font-weight:800;color:#0F172A;font-family:monospace;letter-spacing:4px;">{lead_id}</p>
        <p style="margin:8px 0 0;font-size:12px;color:#64748B;">Keep this ID for tracking your inquiry status.</p>
      </div>

      <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:18px;margin-bottom:24px;">
        <p style="margin:0 0 10px;font-size:13px;font-weight:700;color:#0F172A;">What happens next?</p>
        <ol style="margin:0;padding-left:18px;font-size:13px;color:#475569;line-height:2;">
          <li>Our team reviews your requirements (within 24 hours)</li>
          <li>We contact you to schedule a personalised demo</li>
          <li>You review the platform with a dedicated Solutions Architect</li>
          <li>We prepare a tailored rental contract for your approval</li>
          <li>Your dedicated infrastructure is provisioned and handed over</li>
        </ol>
      </div>

      <p style="margin:0;font-size:13px;color:#64748B;text-align:center;line-height:1.5;">
        Questions? Reply to this email or contact us at
        <a href="mailto:sales@datainsight.ai" style="color:#10B981;font-weight:600;">sales@datainsight.ai</a>
      </p>
    """,
    )
    await _send(
        to=to_email,
        subject=f"✅ Demo Request Received — {company_name} [{lead_id}]",
        html=html,
    )


def smtp_is_configured() -> bool:
    return bool(settings.SMTP_USER and settings.SMTP_PASSWORD)


async def send_test_email(to_email: str) -> None:
    """Send a test message. Unlike the other functions, this one reports failures."""
    html = _base_html(
        "<h2>Test notification</h2>"
        "<p>If you received this, email notifications from Data Insight are working.</p>",
    )
    await asyncio.to_thread(
        _sync_send, to_email, "[Data Insight] Test notification", html,
    )


async def send_report_email(
    to_email: str,
    subject: str,
    body_html: str,
    attachments: list[tuple[str, bytes, str]],
) -> bool:
    """Send a report with its files (filename, content, content type).

    Uses SMTP, or Resend when only RESEND_API_KEY is set. Returns True when sent.
    """
    html = _base_html(body_html)
    try:
        if smtp_is_configured():
            await asyncio.to_thread(_sync_send, to_email, subject, html, attachments)
        elif settings.RESEND_API_KEY:
            resend.api_key = settings.RESEND_API_KEY
            await asyncio.to_thread(
                resend.Emails.send,
                {
                    "from": "Data Insight <reports@resend.dev>",
                    "to": to_email,
                    "subject": subject,
                    "html": html,
                    "attachments": [
                        {"filename": name, "content": list(content)}
                        for name, content, _ in attachments
                    ],
                },
            )
        else:
            logger.warning(f"[Email] Not sent, no email service is set up: {subject!r}")
            return False
        return True
    except Exception as exc:
        logger.error(f"[Email] Report email failed | subject={subject!r} | {exc}")
        return False


# ── Internal send ─────────────────────────────────────────────────────────────


def _sync_send(
    to: str,
    subject: str,
    html: str,
    attachments: list[tuple[str, bytes, str]] | None = None,
) -> None:
    """Synchronous function to send multi-part (plain text + HTML) email via smtplib with RFC 5322 compliance."""
    import re

    plain_text = re.sub(r"<[^>]+>", "", html).strip()

    text = MIMEMultipart("alternative")
    msg = MIMEMultipart("mixed") if attachments else text
    msg["Subject"] = str(Header(subject, "utf-8"))
    msg["From"] = email.utils.formataddr(("Data Insight", settings.EMAIL_FROM))
    msg["To"] = to
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = email.utils.make_msgid(domain="gmail.com")

    # Attach both plain text and HTML versions for spam filter compliance
    text.attach(MIMEText(plain_text, "plain", "utf-8"))
    text.attach(MIMEText(html, "html", "utf-8"))
    if attachments:
        msg.attach(text)
    for filename, content, content_type in attachments or []:
        part = MIMEApplication(content, _subtype=content_type.split("/", 1)[-1])
        part.add_header("Content-Disposition", "attachment", filename=filename)
        msg.attach(part)

    server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
    server.starttls()
    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
    server.sendmail(settings.EMAIL_FROM, [to], msg.as_string())
    server.quit()


async def _send(to: str, subject: str, html: str) -> None:
    """Send via SMTP in a thread pool to avoid blocking the event loop.
    Falls back to console log if SMTP_USER is not set.
    """
    if not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        # Dev mode — print OTP or URLs to console so developers can see it
        import re

        urls = re.findall(r'href=[\'"]?([^\'" >]+)', html)
        urls_str = "\n".join([f"Link:    {url}" for url in urls])

        logger.warning(
            f"\n{'='*60}\n"
            f"DEV EMAIL (no SMTP credentials set)\n"
            f"To:      {to}\n"
            f"Subject: {subject}\n"
            f"{urls_str}\n"
            f"[HTML content omitted]\n"
            f"{'='*60}",
        )
        return

    try:
        await asyncio.to_thread(_sync_send, to, subject, html)
        logger.info(f"[Email] Sent to {to} via SMTP | subject='{subject}'")
    except Exception as exc:
        logger.error(
            f"[Email] Failed to send to {to} | subject='{subject}' | error: {exc}",
        )
        # Don't re-raise — email failure should not crash the auth flow.
