import { Resend } from 'resend';
import jwt from 'jsonwebtoken';
import { sanitizeDownloadUrl } from '../utils/url';
import { maskEmail, sanitizeErrorForLog, sanitizeSubjectForLog } from '../utils/logSanitizer';

let resendClient: Resend | null = null;
function getResendClient(): Resend {
  if (!resendClient) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      console.warn("[EmailService] Warning: RESEND_API_KEY is not set in environment.");
    }
    resendClient = new Resend(apiKey || "re_missing_key_fallback");
  }
  return resendClient;
}

const RAW_APP_URL = (
  process.env.PUBLIC_APP_URL ||
  (process.env.FRONTEND_URL && !process.env.FRONTEND_URL.includes("localhost")
    ? process.env.FRONTEND_URL
    : "https://www.attendx.tech")
)
  .trim()
  .replace(/\/+$/, "");
const APP_URL = RAW_APP_URL.replace(/^https?:\/\/attendx\.tech$/i, "https://www.attendx.tech");
const PRIVACY_URL = `${APP_URL}/privacy`;
const TERMS_URL = `${APP_URL}/terms`;
const APP_DOWNLOAD_URL = sanitizeDownloadUrl(process.env.APP_DOWNLOAD_LINK);
const LOGO_URL = "https://www.attendx.tech/attendx_app_icon.png";
const PADLOCK_URL = "https://www.attendx.tech/attendx_app_icon.png"; // Fallback to logo for padlock if not provided, or we can use the original
const DEV_PHOTO_URL = "https://www.attendx.tech/developer-photo.jpg";

// SEC FIX: HTML escape helper to prevent XSS in email templates
function escapeHtml(str: any): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export class EmailService {
  /**
   * Robust email dispatcher with automatic error detection, FailureLog recording,
   * and fallback to verified Resend test domain (onboarding@resend.dev) if custom domain is unverified.
   */
  static async sendEmailSafe(payload: {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
    context?: string;
  }): Promise<{ success: boolean; data?: any; error?: any }> {
    const maskedRecipient = maskEmail(payload.to);
    const safeTag = payload.context || sanitizeSubjectForLog(payload.subject, payload.context);
    console.info(`[EmailService:Attempt] Dispatching (${safeTag}) to ${maskedRecipient}`);

    try {
      const client = getResendClient();
      let result = await client.emails.send(payload);
      // Retry once briefly on transient network/DNS fetch failures before failing
      if (
        result.error &&
        (result.error.statusCode === null ||
          result.error.name === "application_error")
      ) {
        await new Promise((r) => setTimeout(r, 500));
        result = await client.emails.send(payload);
      }
      if (result.error) {
        const safeErr = sanitizeErrorForLog(result.error);
        console.warn(`[EmailService:PrimaryFailed] Primary dispatch failed (${safeTag}):`, safeErr);
        
        // Check if error is due to unverified custom domain
        const isDomainError = result.error.statusCode === 400 || 
                              result.error.statusCode === 403 || 
                              String(result.error.message || "").toLowerCase().includes("verified");
        
        if (isDomainError && !payload.from.includes("onboarding@resend.dev")) {
          console.info(`[EmailService:FallbackAttempt] Attempting fallback sender (${safeTag}) to ${maskedRecipient}...`);
          const fallbackResult = await client.emails.send({
            ...payload,
            from: "AttendX <onboarding@resend.dev>"
          });
          
          if (fallbackResult.error) {
            const safeFallbackErr = sanitizeErrorForLog(fallbackResult.error);
            console.error(`[EmailService:FallbackFailed] Fallback dispatch failed (${safeTag}) for ${maskedRecipient}:`, safeFallbackErr);

            if (String(fallbackResult.error.message || '').includes("testing emails to your own email address")) {
              console.warn(
                `[EmailService:SandboxRestriction] Delivery to ${maskedRecipient} rejected by Resend sandbox (verify custom domain to mail all users).`
              );
            }

            try {
              const { FailureLogRecorder } = require("../utils/failureLogRecorder");
              FailureLogRecorder.recordError(fallbackResult.error, undefined, { context: safeTag, recipient: maskedRecipient });
            } catch (e) {}
            return { success: false, error: safeFallbackErr };
          }
          
          console.info(`[EmailService:Success] Delivered via fallback sender (${safeTag}) to ${maskedRecipient} (ID: ${fallbackResult.data?.id})`);
          return { success: true, data: fallbackResult.data };
        }

        try {
          const { FailureLogRecorder } = require("../utils/failureLogRecorder");
          FailureLogRecorder.recordError(result.error, undefined, { context: safeTag, recipient: maskedRecipient });
        } catch (e) {}
        return { success: false, error: safeErr };
      }

      console.info(`[EmailService:Success] Email delivered (${safeTag}) to ${maskedRecipient} (ID: ${result.data?.id})`);
      return { success: true, data: result.data };
    } catch (err: any) {
      const safeErr = sanitizeErrorForLog(err);
      console.error(`[EmailService:Exception] Error delivering email (${safeTag}) to ${maskedRecipient}:`, safeErr.message);
      try {
        const { FailureLogRecorder } = require("../utils/failureLogRecorder");
        FailureLogRecorder.recordError(err, undefined, { context: safeTag, recipient: maskedRecipient });
      } catch (e) {}
      return { success: false, error: safeErr };
    }
  }
  static async sendWelcomeEmail(email: string, name: string) {
    const safeName = escapeHtml(name);
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #6366f1; padding: 40px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: left; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 24px; }
          .button-container { text-align: center; margin: 40px 0; }
          .button { background: #8b5cf6; color: #ffffff !important; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; display: inline-block; box-shadow: 0 4px 14px 0 rgba(139,92,246,0.39); }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
          .links a { color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <!-- Icon placeholder -->
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>Welcome to AttendX!</h1>
          </div>
          <div class="content">
            <p>Hey ${safeName},</p>
            <p>I'm thrilled you've joined AttendX! We built this platform to help you track your attendance effortlessly, stay above your target percentage, and never worry about missing a class again.</p>
            <p>You can start adding your subjects, importing your timetable, and syncing with your peers today.</p>
            <div class="button-container">
              <a href="${APP_URL}" class="button">Get Started Now</a>
            </div>
            <p>If you have any questions, just reply to this email. We're always here to help.</p>
            
            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                      <tr>
                        <td style="color: #6b7280; font-size: 13px;">Email:</td>
                        <td><a href="mailto:support@attendx.tech" style="color: #6366f1; text-decoration: none; font-weight: 500;">support@attendx.tech</a></td>
                      </tr>
                    </table>

                    <div style="margin-top: 20px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div class="links">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_FROM_EMAIL || 'AttendX <welcome@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Welcome to AttendX! 👋',
      html,
      text: `Welcome to AttendX, ${name}!\n\nWe're thrilled to have you join us. AttendX is designed to make your academic life easier and more organized.\n\nReady to get started? Log in to your dashboard: ${APP_URL}\n\nNeed help? Check out our guides or reply to this email.\n\nBest,\nNaman Rai & The AttendX Team`
    });
  }

  static async sendPasswordResetEmail(email: string, otp: string) {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #111827; padding: 40px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: center; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 24px; text-align: left; }
          .otp-container { background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 12px; padding: 32px; margin: 32px auto; display: inline-block; }
          .otp-code { font-size: 42px; font-weight: 900; letter-spacing: 8px; color: #111827; margin: 0; }
          .warning { font-size: 14px; color: #6b7280; text-align: left; background: #f9fafb; padding: 16px; border-radius: 8px; margin-top: 32px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>Reset Your Password</h1>
          </div>
          <div class="content">
            <p>Hello,</p>
            <p>We received a request to reset the password for your AttendX account associated with this email address. Please enter the following 6-digit confirmation code in the app to reset your password:</p>
            
            <div style="text-align: center; margin: 28px 0; padding: 20px 8px; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; overflow-x: auto;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" align="center" style="margin: 0 auto; border-collapse: separate; white-space: nowrap;">
                <tr>
                  ${String(otp).replace(/[^0-9]/g, '').split('').map(digit => `
                    <td style="padding: 0 3px;">
                      <div style="width: 38px; height: 52px; line-height: 52px; font-size: 26px; font-weight: 700; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #4f46e5; border: 1.5px solid #cbd5e1; border-radius: 8px; text-align: center; background-color: #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.06); -webkit-text-size-adjust: none;">${digit}</div>
                    </td>
                  `).join('')}
                </tr>
              </table>
            </div>
            
            <p>This code will expire in 15 minutes for your security.</p>
            
            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                    </table>

                    <div style="margin-top: 16px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <span style="display: inline-block; border-left: 1px solid #d1d5db; height: 20px; vertical-align: middle; margin-right: 12px;"></span>
                      <img src="${LOGO_URL}" alt="AttendX" style="height: 22px; vertical-align: middle; object-fit: contain;" />
                    </div>
                  </td>
                </tr>
              </table>
            </div>

            <div class="warning">
              If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
            </div>
          </div>
        </div>
        <div style="text-align: center; margin-top: 24px; color: #9ca3af; font-size: 12px;">
          <p style="margin: 0 0 8px 0;">&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
          <div>
            <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
            <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
            <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_SECURITY_EMAIL || process.env.RESEND_FROM_EMAIL || 'AttendX Security <security@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Reset your AttendX password',
      html,
      text: `Reset your AttendX password\n\nHello,\n\nWe received a request to reset your password. Please enter the following 6-digit confirmation code in the app:\n\n${otp}\n\nIf you didn't request this, you can safely ignore this email.\n\nThis code will expire in 15 minutes.`
    });
  }

  static async sendPasswordResetSuccessEmail(email: string, name: string) {
    const safeName = escapeHtml(name);
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #10b981; padding: 40px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: left; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 24px; }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>Password Changed Successfully</h1>
          </div>
          <div class="content">
            <p>Hi ${escapeHtml(name)},</p>
            <p>Your AttendX account password has been successfully updated.</p>
            <p>If you made this change, you can safely ignore this email.</p>
            <p><strong>If you did not make this change</strong>, please contact our support team immediately and secure your account.</p>

            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                      <tr>
                        <td style="color: #6b7280; font-size: 13px;">Email:</td>
                        <td><a href="mailto:support@attendx.tech" style="color: #6366f1; text-decoration: none; font-weight: 500;">support@attendx.tech</a></td>
                      </tr>
                    </table>

                    <div style="margin-top: 20px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div style="margin-top: 10px;">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_SECURITY_EMAIL || process.env.RESEND_FROM_EMAIL || 'AttendX Security <security@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Your password was successfully updated',
      html,
      text: `Password updated\n\nHi ${escapeHtml(name)},\n\nYour AttendX password was successfully updated. If you did not make this change, please contact us immediately.`
    });
  }

  /**
   * Sent when an existing user updates or resets their password through Edit Profile.
   */
  static async sendPasswordChangedEmail(email: string, name: string, timeStr?: string) {
    const safeName = escapeHtml(name || "Student");
    const formattedTime = timeStr || new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    });

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #0f172a; padding: 40px 20px; text-align: center; color: white; border-bottom: 4px solid #10b981; }
          .header h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: left; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 20px; }
          .info-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin: 24px 0; }
          .alert-box { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 8px; padding: 16px 20px; margin: 28px 0; color: #991b1b; }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>Password Changed Successfully</h1>
          </div>
          <div class="content">
            <p>Hi ${safeName},</p>
            <p>Your AttendX account password has been successfully updated through your <strong>Edit Profile</strong> settings.</p>
            
            <div class="info-box">
              <table cellpadding="0" cellspacing="0" style="width: 100%; font-size: 14px; color: #475569; line-height: 1.8;">
                <tr>
                  <td style="width: 120px; font-weight: 600; color: #1e293b;">Action:</td>
                  <td>Password Updated</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #1e293b;">Timestamp:</td>
                  <td>${escapeHtml(formattedTime)} (IST)</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #1e293b;">Location:</td>
                  <td>Account Settings &rsaquo; Edit Profile</td>
                </tr>
              </table>
            </div>

            <p>If you made this change, your new password is active immediately and you can use it to sign in across all your devices.</p>

            <div class="alert-box">
              <p style="margin: 0 0 6px 0; font-weight: 700; font-size: 15px;">Didn't make this change?</p>
              <p style="margin: 0; font-size: 14px; line-height: 1.5;">
                If you did not authorize this update, your account may be compromised. Please <a href="${APP_URL}/forgot-password?email=${encodeURIComponent(email)}" style="color: #dc2626; font-weight: 700; text-decoration: underline;">reset your password immediately</a> or reach out to our security desk at <a href="mailto:support@attendx.tech" style="color: #dc2626; font-weight: 700; text-decoration: underline;">support@attendx.tech</a>.
              </p>
            </div>

            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                      <tr>
                        <td style="color: #6b7280; font-size: 13px;">Email:</td>
                        <td><a href="mailto:support@attendx.tech" style="color: #6366f1; text-decoration: none; font-weight: 500;">support@attendx.tech</a></td>
                      </tr>
                    </table>

                    <div style="margin-top: 20px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div style="margin-top: 10px;">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_SECURITY_EMAIL || process.env.RESEND_FROM_EMAIL || 'AttendX Security <security@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Security Alert: Your AttendX Password Was Changed',
      html,
      text: `Password Updated\n\nHi ${safeName},\n\nYour AttendX account password has been updated through Edit Profile on ${formattedTime} (IST).\n\nIf you made this change, no further action is required. If you did not make this change, please reset your password immediately or contact support@attendx.tech.`
    });
  }

  /**
   * Sent when a user (e.g. Google Sign-In account) creates an account password for the first time.
   */
  static async sendPasswordCreatedEmail(email: string, name: string, timeStr?: string) {
    const safeName = escapeHtml(name || "Student");
    const safeEmail = escapeHtml(email);
    const formattedTime = timeStr || new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    });

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #4f46e5; padding: 40px 20px; text-align: center; color: white; border-bottom: 4px solid #818cf8; }
          .header h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: left; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 20px; }
          .feature-box { background: #eef2ff; border: 1px solid #c7d2fe; border-left: 4px solid #6366f1; border-radius: 12px; padding: 20px; margin: 24px 0; }
          .info-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin: 24px 0; }
          .alert-box { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 8px; padding: 16px 20px; margin: 28px 0; color: #991b1b; }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>Password Created Successfully</h1>
          </div>
          <div class="content">
            <p>Hi ${safeName},</p>
            <p>You have successfully created a password for your AttendX account via your <strong>Edit Profile</strong> settings.</p>
            
            <div class="feature-box">
              <p style="margin: 0 0 10px 0; font-weight: 700; color: #312e81; font-size: 15px;">Two Ways to Sign In to Your Account</p>
              <p style="margin: 0 0 12px 0; font-size: 14px; color: #4338ca;">
                Because you originally signed up with Google, you now have complete flexibility to log in whenever and wherever you need:
              </p>
              <table cellpadding="0" cellspacing="0" style="width: 100%; font-size: 14px; color: #3730a3; line-height: 1.8;">
                <tr>
                  <td style="width: 28px; vertical-align: top; font-weight: 700; color: #4f46e5;">&#10004;</td>
                  <td><strong>Continue with Google:</strong> Instant one-tap sign-in with your Google account.</td>
                </tr>
                <tr>
                  <td style="width: 28px; vertical-align: top; font-weight: 700; color: #4f46e5;">&#10004;</td>
                  <td><strong>Email & Password:</strong> Enter your registered email (<code>${safeEmail}</code>) and your newly created password.</td>
                </tr>
              </table>
            </div>

            <p>This allows you to access AttendX seamlessly across any device, browser, or app environment without requiring active Google authentication.</p>

            <div class="info-box">
              <table cellpadding="0" cellspacing="0" style="width: 100%; font-size: 14px; color: #475569; line-height: 1.8;">
                <tr>
                  <td style="width: 120px; font-weight: 600; color: #1e293b;">Account Email:</td>
                  <td>${safeEmail}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #1e293b;">Action:</td>
                  <td>Account Password Created</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #1e293b;">Created At:</td>
                  <td>${escapeHtml(formattedTime)} (IST)</td>
                </tr>
              </table>
            </div>

            <div class="alert-box">
              <p style="margin: 0 0 6px 0; font-weight: 700; font-size: 15px;">Didn't set this password?</p>
              <p style="margin: 0; font-size: 14px; line-height: 1.5;">
                If you did not authorize setting a password for your account, an unauthorized party may have accessed your session. Please <a href="${APP_URL}/forgot-password?email=${encodeURIComponent(email)}" style="color: #dc2626; font-weight: 700; text-decoration: underline;">reset your password</a> or reach out to our team immediately at <a href="mailto:support@attendx.tech" style="color: #dc2626; font-weight: 700; text-decoration: underline;">support@attendx.tech</a>.
              </p>
            </div>

            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                      <tr>
                        <td style="color: #6b7280; font-size: 13px;">Email:</td>
                        <td><a href="mailto:support@attendx.tech" style="color: #6366f1; text-decoration: none; font-weight: 500;">support@attendx.tech</a></td>
                      </tr>
                    </table>

                    <div style="margin-top: 20px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div style="margin-top: 10px;">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_SECURITY_EMAIL || process.env.RESEND_FROM_EMAIL || 'AttendX Security <security@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Password Created: You Can Now Sign In With Your Password | AttendX',
      html,
      text: `Password Created Successfully\n\nHi ${safeName},\n\nYou have successfully created a password for your AttendX account (${email}) on ${formattedTime} (IST).\n\nYou can now sign in using either 'Continue with Google' or your Email & Password.\n\nIf you did not create this password, please contact support@attendx.tech immediately.`
    });
  }

  static async sendNewDeviceLoginEmail(email: string, name: string, userAgent: string, time: string) {
    const safeName = escapeHtml(name);
    const safeUserAgent = escapeHtml(userAgent);
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #f59e0b; padding: 40px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: left; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 24px; }
          .device-box { background: #fffbeb; border: 1px solid #fde68a; padding: 20px; border-radius: 8px; margin-bottom: 24px; }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>New Login Alert</h1>
          </div>
          <div class="content">
            <p>Hi ${safeName},</p>
            <p>We noticed a new login to your AttendX account from a device or location we don't recognize.</p>
            <div class="device-box">
              <p style="margin:0;"><strong>Time:</strong> ${escapeHtml(time)}</p>
              <p style="margin:8px 0 0 0;"><strong>Device/Browser:</strong> ${safeUserAgent}</p>
            </div>
            <p>If this was you, you can safely ignore this email.</p>
            <p><strong>If this wasn't you</strong>, please <a href="${APP_URL}/forgot-password?email=${encodeURIComponent(email)}" style="color: #dc2626; font-weight: 700; text-decoration: underline;">reset your password immediately</a> to secure your account.</p>

            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                      <tr>
                        <td style="color: #6b7280; font-size: 13px;">Email:</td>
                        <td><a href="mailto:support@attendx.tech" style="color: #6366f1; text-decoration: none; font-weight: 500;">support@attendx.tech</a></td>
                      </tr>
                    </table>

                    <div style="margin-top: 20px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div style="margin-top: 10px;">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_SECURITY_EMAIL || process.env.RESEND_FROM_EMAIL || 'AttendX Security <security@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Security Alert: New login to your AttendX account',
      html,
      text: `Security Alert: New login to your AttendX account\n\nHi ${escapeHtml(name)},\n\nWe detected a new login to your AttendX account from the following device:\n\nDevice: ${userAgent}\nTime: ${time}\n\nIf this was you, you can ignore this email. If you don't recognize this activity, please reset your password immediately.`
    });
  }


  static async sendAccountDeletionEmail(email: string, name: string) {
    const safeName = escapeHtml(name);
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #ef4444; padding: 40px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: left; color: #374151; line-height: 1.6; }
          .content p { font-size: 16px; margin-bottom: 24px; }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="${LOGO_URL}" alt="AttendX Logo" style="height: 64px; margin-bottom: 16px; object-fit: contain;" />
            <h1>Account Deleted</h1>
          </div>
          <div class="content">
            <p>Hi ${escapeHtml(name)},</p>
            <p>We're confirming that your AttendX account has been permanently deleted as requested.</p>
            <p>All of your personal data, timetable records, and active sessions have been erased from our servers.</p>
            <p>We're sorry to see you go! If you ever change your mind, you're always welcome back.</p>

            <!-- Signature Block -->
            <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 24px; text-align: left;">
              <table cellpadding="0" cellspacing="0" style="width: 100%;">
                <tr>
                  <td style="width: 90px; vertical-align: top; padding-right: 20px;">
                    <img src="${DEV_PHOTO_URL}" alt="Naman Rai" style="width: 90px; height: 90px; border-radius: 50%; object-fit: cover;" />
                  </td>
                  <td style="vertical-align: top; border-left: 3px solid #6366f1; padding-left: 20px;">
                    <h3 style="margin: 0 0 4px 0; font-size: 18px; color: #111827; font-family: sans-serif;">Naman Rai</h3>
                    <p style="margin: 0 0 12px 0; font-size: 14px; color: #6366f1; font-weight: 600; font-family: sans-serif;">Creator & Developer, AttendX</p>
                    
                    <table cellpadding="0" cellspacing="0" style="font-size: 13px; color: #4b5563; line-height: 1.6; font-family: sans-serif;">
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>W:</strong></td>
                        <td><a href="https://attendx.tech" style="color: #4b5563; text-decoration: none;">attendx.tech</a></td>
                      </tr>
                      <tr>
                        <td style="padding-right: 8px; color: #6366f1;"><strong>P:</strong></td>
                        <td><span style="color: #4b5563; text-decoration: none;">+91 80764 08958</span></td>
                      </tr>
                      <tr>
                        <td style="color: #6b7280; font-size: 13px;">Email:</td>
                        <td><a href="mailto:support@attendx.tech" style="color: #6366f1; text-decoration: none; font-weight: 500;">support@attendx.tech</a></td>
                      </tr>
                    </table>

                    <div style="margin-top: 20px;">
                      <a href="https://www.linkedin.com/in/naman-rai-7b139b324/" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" alt="LinkedIn" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                      <a href="https://github.com/nrai18" style="text-decoration: none; margin-right: 12px; display: inline-block;">
                        <img src="https://cdn-icons-png.flaticon.com/512/25/25231.png" alt="GitHub" style="width: 22px; height: 22px; vertical-align: middle;" />
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div style="margin-top: 10px;">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_SECURITY_EMAIL || process.env.RESEND_FROM_EMAIL || 'AttendX Security <security@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Account Permanently Deleted',
      html,
      text: `Account Deleted\n\nHi ${escapeHtml(name)},\n\nYour AttendX account and all associated data have been permanently deleted from our servers.\n\nWe're sorry to see you go!`
    });
  }

  static async sendCustomReport(email: string, name: string, stats: any, title: string) {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #6366f1; padding: 30px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 24px; font-weight: 800; }
          .content { padding: 30px; text-align: left; color: #374151; line-height: 1.6; }
          .stat-box { background: #f3f4f6; border-radius: 8px; padding: 20px; text-align: center; margin: 20px 0; }
          .stat-value { font-size: 32px; font-weight: 800; color: #4f46e5; margin: 10px 0 0 0; }
          .stat-label { font-size: 14px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; margin: 0; }
          .grid { display: table; width: 100%; margin-top: 20px; }
          .grid-col { display: table-cell; width: 50%; padding: 10px; }
          .footer { background: #f9fafb; padding: 20px; text-align: center; color: #6b7280; font-size: 13px; border-top: 1px solid #e5e7eb; }
          .signature { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; display: flex; align-items: center; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>${escapeHtml(title)}</h1>
          </div>
          <div class="content">
            <p>Hi ${escapeHtml(name)},</p>
            <p>Here is your AttendX ${escapeHtml(title.toLowerCase())} for <strong>${stats.dateRange || 'the period'}</strong>.</p>
            
            <div class="stat-box">
              <p class="stat-label">Overall Attendance</p>
              <p class="stat-value">${(stats.overallPercentage ?? 0).toFixed(2)}%</p>
            </div>

            <div class="grid">
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Attended</p>
                  <p class="stat-value" style="color: #10b981;">${stats.attended ?? 0}</p>
                </div>
              </div>
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Missed</p>
                  <p class="stat-value" style="color: #ef4444;">${stats.missed ?? 0}</p>
                </div>
              </div>
            </div>

            <div class="grid">
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Off / Cancelled</p>
                  <p class="stat-value" style="color: #6b7280;">${stats.off ?? 0}</p>
                </div>
              </div>
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Total Classes</p>
                  <p class="stat-value" style="color: #3b82f6;">${stats.total ?? 0}</p>
                </div>
              </div>
            </div>

            <h3 style="margin-top: 30px; font-size: 16px; color: #374151; border-bottom: 2px solid #e5e7eb; padding-bottom: 8px;">Daily Breakdown</h3>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 10px; font-size: 14px; color: #4b5563;">
              ${stats.dailySummaries && stats.dailySummaries.length > 0 
                ? stats.dailySummaries.map((day: any) => `
                  <tr>
                    <td width="110" valign="top" style="padding: 12px 0; border-bottom: 1px solid #f3f4f6;">
                      <strong style="color: #1f2937; font-size: 14px; display: block;">${day.date}</strong>
                    </td>
                    <td valign="top" style="padding: 12px 0; border-bottom: 1px solid #f3f4f6;">
                      <div style="color: #4b5563; font-size: 14px; line-height: 1.5; margin-bottom: 4px;">${escapeHtml(day.summary)}</div>
                      ${((day.eventObjects && day.eventObjects.length > 0) || (day.remarks && day.remarks.length > 0)) ? `
                        <div style="margin-top: 6px;">
                          ${day.eventObjects && day.eventObjects.length > 0 ? day.eventObjects.map((e: any) => {
                            const type = e.eventType || 'other';
                            // Match colours to app's calendar colour system
                            const style: Record<string, string> = {
                              holiday:            'background:#d1fae5;color:#065f46;border:1px solid #6ee7b7;',
                              restricted_holiday: 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;',
                              vacation:           'background:#dbeafe;color:#1e40af;border:1px solid #93c5fd;',
                              fest:               'background:#fdf4ff;color:#7e22ce;border:1px solid #d8b4fe;',
                              institute:          'background:#e0f2fe;color:#0c4a6e;border:1px solid #7dd3fc;',
                              exam:               'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              midsem:             'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              endsem:             'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              ct:                 'background:#fff7ed;color:#9a3412;border:1px solid #fdba74;',
                              lab_exam:           'background:#fff7ed;color:#9a3412;border:1px solid #fdba74;',
                              other:              'background:#f3f4f6;color:#374151;border:1px solid #d1d5db;',
                            };
                            const s = style[type] || style['other'];
                            return `<span style="${s}padding:5px 12px;border-radius:9999px;font-size:12px;font-weight:600;display:block;margin:4px 0;width:fit-content;">${escapeHtml(e.title || e.name || e.eventName || 'Unnamed Event')}</span>`;
                          }).join('') : ''}
                          ${day.remarks && day.remarks.length > 0 ? day.remarks.map((r: string) => `<span style="background:#fef3c7;color:#d97706;border:1px solid #fde68a;padding:5px 12px;border-radius:9999px;font-size:12px;font-weight:600;display:block;margin:4px 0;width:fit-content;">Remark: ${escapeHtml(r)}</span>`).join('') : ''}
                        </div>
                      ` : ''}
                    </td>
                  </tr>
                `).join('') 
                : '<tr><td style="padding: 10px 0;">No classes recorded in this period.</td></tr>'}
            </table>
            
            <div class="signature">
              <p style="margin: 0;"><strong>AttendX AI</strong><br/>Automated Reporting System</p>
            </div>
          </div>
          <div class="footer">
            <p style="margin: 0 0 8px 0;">&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div>
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;
    const from = process.env.RESEND_REPORTS_EMAIL || 'AttendX Reports <reports@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: title,
      html,
      text: `Hi ${name},\n\nHere is your AttendX ${title.toLowerCase()} for ${stats.dateRange || 'the period'}.\n\nOverall Attendance: ${(stats.overallPercentage ?? 0).toFixed(2)}%\nAttended: ${stats.attended ?? 0}\nMissed: ${stats.missed ?? 0}`
    });
  }

  static async sendWeeklyReport(email: string, name: string, stats: any) {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #6366f1; padding: 30px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 24px; font-weight: 800; }
          .content { padding: 30px; text-align: left; color: #374151; line-height: 1.6; }
          .stat-box { background: #f3f4f6; border-radius: 8px; padding: 20px; text-align: center; margin: 20px 0; }
          .stat-value { font-size: 32px; font-weight: 800; color: #4f46e5; margin: 10px 0 0 0; }
          .stat-label { font-size: 14px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; margin: 0; }
          .grid { display: table; width: 100%; margin-top: 20px; }
          .grid-col { display: table-cell; width: 50%; padding: 10px; }
          .footer { background: #f9fafb; padding: 20px; text-align: center; color: #6b7280; font-size: 13px; border-top: 1px solid #e5e7eb; }
          .signature { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; display: flex; align-items: center; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Weekly Attendance Report</h1>
          </div>
          <div class="content">
            <p>Hi ${escapeHtml(name)},</p>
            <p>Here is your AttendX weekly summary for <strong>${stats.dateRange || 'the past 7 days'}</strong>.</p>
            
            <div class="stat-box">
              <p class="stat-label">Overall Attendance</p>
              <p class="stat-value">${(stats.overallPercentage ?? 0).toFixed(2)}%</p>
            </div>

            <div class="grid">
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Attended</p>
                  <p class="stat-value" style="color: #10b981;">${stats.attended ?? 0}</p>
                </div>
              </div>
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Missed</p>
                  <p class="stat-value" style="color: #ef4444;">${stats.missed ?? 0}</p>
                </div>
              </div>
            </div>

            <div class="grid">
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Off / Cancelled</p>
                  <p class="stat-value" style="color: #6b7280;">${stats.off ?? 0}</p>
                </div>
              </div>
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Total Classes</p>
                  <p class="stat-value" style="color: #3b82f6;">${stats.total ?? 0}</p>
                </div>
              </div>
            </div>

            <h3 style="margin-top: 30px; font-size: 16px; color: #374151; border-bottom: 2px solid #e5e7eb; padding-bottom: 8px;">Daily Breakdown</h3>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 10px; font-size: 14px; color: #4b5563;">
              ${stats.dailySummaries && stats.dailySummaries.length > 0 
                ? stats.dailySummaries.map((day: any) => `
                  <tr>
                    <td width="110" valign="top" style="padding: 12px 0; border-bottom: 1px solid #f3f4f6;">
                      <strong style="color: #1f2937; font-size: 14px; display: block;">${day.date}</strong>
                    </td>
                    <td valign="top" style="padding: 12px 0; border-bottom: 1px solid #f3f4f6;">
                      <div style="color: #4b5563; font-size: 14px; line-height: 1.5; margin-bottom: 4px;">${escapeHtml(day.summary)}</div>
                      ${((day.eventObjects && day.eventObjects.length > 0) || (day.remarks && day.remarks.length > 0)) ? `
                        <div style="margin-top: 6px;">
                          ${day.eventObjects && day.eventObjects.length > 0 ? day.eventObjects.map((e: any) => {
                            const type = e.eventType || 'other';
                            // Match colours to app's calendar colour system
                            const style: Record<string, string> = {
                              holiday:            'background:#d1fae5;color:#065f46;border:1px solid #6ee7b7;',
                              restricted_holiday: 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;',
                              vacation:           'background:#dbeafe;color:#1e40af;border:1px solid #93c5fd;',
                              fest:               'background:#fdf4ff;color:#7e22ce;border:1px solid #d8b4fe;',
                              institute:          'background:#e0f2fe;color:#0c4a6e;border:1px solid #7dd3fc;',
                              exam:               'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              midsem:             'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              endsem:             'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              ct:                 'background:#fff7ed;color:#9a3412;border:1px solid #fdba74;',
                              lab_exam:           'background:#fff7ed;color:#9a3412;border:1px solid #fdba74;',
                              other:              'background:#f3f4f6;color:#374151;border:1px solid #d1d5db;',
                            };
                            const s = style[type] || style['other'];
                            return `<span style="${s}padding:5px 12px;border-radius:9999px;font-size:12px;font-weight:600;display:block;margin:4px 0;width:fit-content;">${escapeHtml(e.title || e.name || e.eventName || 'Unnamed Event')}</span>`;
                          }).join('') : ''}
                          ${day.remarks && day.remarks.length > 0 ? day.remarks.map((r: string) => `<span style="background:#fef3c7;color:#d97706;border:1px solid #fde68a;padding:5px 12px;border-radius:9999px;font-size:12px;font-weight:600;display:block;margin:4px 0;width:fit-content;">Remark: ${escapeHtml(r)}</span>`).join('') : ''}
                        </div>
                      ` : ''}
                    </td>
                  </tr>
                `).join('') 
                : '<tr><td style="padding: 10px 0;">No classes recorded in this period.</td></tr>'}
            </table>
            
            <div class="signature">
              <p style="margin: 0;"><strong>AttendX AI</strong><br/>Automated Reporting System</p>
            </div>
          </div>
          <div class="footer">
            <p style="margin: 0 0 8px 0;">&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div>
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;
    const from = process.env.RESEND_REPORTS_EMAIL || 'AttendX Reports <reports@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Your Weekly Attendance Report',
      html,
      text: `Hi ${name},\n\nYour weekly attendance report is ready. Please view the full summary in the AttendX app.`
    });
  }

  static async sendMonthlyReport(email: string, name: string, stats: any) {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #6366f1; padding: 30px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 24px; font-weight: 800; }
          .content { padding: 30px; text-align: left; color: #374151; line-height: 1.6; }
          .stat-box { background: #f3f4f6; border-radius: 8px; padding: 20px; text-align: center; margin: 20px 0; }
          .stat-value { font-size: 32px; font-weight: 800; color: #4f46e5; margin: 10px 0 0 0; }
          .stat-label { font-size: 14px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; margin: 0; }
          .grid { display: table; width: 100%; margin-top: 20px; }
          .grid-col { display: table-cell; width: 50%; padding: 10px; }
          .footer { background: #f9fafb; padding: 20px; text-align: center; color: #6b7280; font-size: 13px; border-top: 1px solid #e5e7eb; }
          .signature { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; display: flex; align-items: center; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Monthly Attendance Report</h1>
          </div>
          <div class="content">
            <p>Hi ${escapeHtml(name)},</p>
            <p>Here is your AttendX monthly summary for <strong>${stats.dateRange || 'the past 30 days'}</strong>.</p>
            
            <div class="stat-box">
              <p class="stat-label">Overall Attendance</p>
              <p class="stat-value">${(stats.overallPercentage ?? 0).toFixed(2)}%</p>
            </div>

            <div class="grid">
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Attended</p>
                  <p class="stat-value" style="color: #10b981;">${stats.attended ?? 0}</p>
                </div>
              </div>
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Missed</p>
                  <p class="stat-value" style="color: #ef4444;">${stats.missed ?? 0}</p>
                </div>
              </div>
            </div>

            <div class="grid">
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Off / Cancelled</p>
                  <p class="stat-value" style="color: #6b7280;">${stats.off ?? 0}</p>
                </div>
              </div>
              <div class="grid-col">
                <div class="stat-box" style="margin: 0;">
                  <p class="stat-label">Total Classes</p>
                  <p class="stat-value" style="color: #3b82f6;">${stats.total ?? 0}</p>
                </div>
              </div>
            </div>

            <h3 style="margin-top: 30px; font-size: 16px; color: #374151; border-bottom: 2px solid #e5e7eb; padding-bottom: 8px;">Daily Breakdown</h3>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 10px; font-size: 14px; color: #4b5563;">
              ${stats.dailySummaries && stats.dailySummaries.length > 0 
                ? stats.dailySummaries.map((day: any) => `
                  <tr>
                    <td width="110" valign="top" style="padding: 12px 0; border-bottom: 1px solid #f3f4f6;">
                      <strong style="color: #1f2937; font-size: 14px; display: block;">${day.date}</strong>
                    </td>
                    <td valign="top" style="padding: 12px 0; border-bottom: 1px solid #f3f4f6;">
                      <div style="color: #4b5563; font-size: 14px; line-height: 1.5; margin-bottom: 4px;">${escapeHtml(day.summary)}</div>
                      ${((day.eventObjects && day.eventObjects.length > 0) || (day.remarks && day.remarks.length > 0)) ? `
                        <div style="margin-top: 6px;">
                          ${day.eventObjects && day.eventObjects.length > 0 ? day.eventObjects.map((e: any) => {
                            const type = e.eventType || 'other';
                            const style: Record<string, string> = {
                              holiday:            'background:#d1fae5;color:#065f46;border:1px solid #6ee7b7;',
                              restricted_holiday: 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;',
                              vacation:           'background:#dbeafe;color:#1e40af;border:1px solid #93c5fd;',
                              fest:               'background:#fdf4ff;color:#7e22ce;border:1px solid #d8b4fe;',
                              institute:          'background:#e0f2fe;color:#0c4a6e;border:1px solid #7dd3fc;',
                              exam:               'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              midsem:             'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              endsem:             'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;',
                              ct:                 'background:#fff7ed;color:#9a3412;border:1px solid #fdba74;',
                              lab_exam:           'background:#fff7ed;color:#9a3412;border:1px solid #fdba74;',
                              other:              'background:#f3f4f6;color:#374151;border:1px solid #d1d5db;',
                            };
                            const s = style[type] || style['other'];
                            return `<span style="${s}padding:5px 12px;border-radius:9999px;font-size:12px;font-weight:600;display:block;margin:4px 0;width:fit-content;">${escapeHtml(e.title || e.name || e.eventName || 'Unnamed Event')}</span>`;
                          }).join('') : ''}
                          ${day.remarks && day.remarks.length > 0 ? day.remarks.map((r: string) => `<span style="background:#fef3c7;color:#d97706;border:1px solid #fde68a;padding:5px 12px;border-radius:9999px;font-size:12px;font-weight:600;display:block;margin:4px 0;width:fit-content;">Remark: ${escapeHtml(r)}</span>`).join('') : ''}
                        </div>
                      ` : ''}
                    </td>
                  </tr>
                `).join('') 
                : '<tr><td style="padding: 10px 0;">No classes recorded in this period.</td></tr>'}
            </table>
            
            <div class="signature">
              <p style="margin: 0;"><strong>AttendX AI</strong><br/>Automated Reporting System</p>
            </div>
          </div>
          <div class="footer">
            <p style="margin: 0 0 8px 0;">&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div>
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;
    const from = process.env.RESEND_REPORTS_EMAIL || 'AttendX Reports <reports@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: 'Your Monthly Attendance Report',
      html,
      text: `Hi ${name},\n\nYour monthly attendance report is ready. Please view the full summary in the AttendX app.`
    });
  }

  static async sendFeedbackReceipt(
    email: string,
    name: string,
    feedback: {
      type: string;
      description: string;
      issue?: string;
      mobileName?: string | null;
      location?: string | null;
      appVersion?: string | null;
    }
  ): Promise<{ success: boolean; data?: any; error?: any }> {
    const safeName = escapeHtml(name);
    const safeType = escapeHtml(feedback.type || "AttendX");
    const safeDesc = escapeHtml(feedback.description);
    const safeIssue = escapeHtml(feedback.issue || feedback.type || 'Submission');
    const safeMobile = feedback.mobileName ? escapeHtml(feedback.mobileName) : "";
    const safeLocation = feedback.location ? escapeHtml(feedback.location) : "";
    const safeVersion = feedback.appVersion ? escapeHtml(feedback.appVersion) : "";
    const hasMeta = Boolean(safeMobile || safeLocation || safeVersion);
    const metaRowsHtml = hasMeta
      ? `
            <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 16px; margin: 16px 0; font-size: 13px; color: #4b5563;">
              <div style="font-weight: 700; color: #111827; margin-bottom: 6px; text-transform: uppercase; font-size: 11px; letter-spacing: 0.05em;">Attached Device Context</div>
              ${safeMobile ? `<div style="margin: 2px 0;"><strong>Device:</strong> ${safeMobile}</div>` : ""}
              ${safeLocation ? `<div style="margin: 2px 0;"><strong>Location:</strong> ${safeLocation}</div>` : ""}
              ${safeVersion ? `<div style="margin: 2px 0;"><strong>App Version:</strong> ${safeVersion}</div>` : ""}
            </div>`
      : "";
    const metaText = hasMeta
      ? `\n\nAttached Device Context:\n${safeMobile ? `- Device: ${safeMobile}\n` : ""}${safeLocation ? `- Location: ${safeLocation}\n` : ""}${safeVersion ? `- App Version: ${safeVersion}\n` : ""}`
      : "";

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: #6366f1; padding: 30px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 24px; font-weight: 800; }
          .content { padding: 30px; text-align: left; color: #374151; line-height: 1.6; }
          .quote { background: #f3f4f6; border-left: 4px solid #6366f1; padding: 12px 16px; margin: 16px 0; border-radius: 4px; }
          .footer { background: #f9fafb; padding: 20px; text-align: center; color: #6b7280; font-size: 13px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Feedback Received</h1>
          </div>
          <div class="content">
            <p>Hi ${safeName},</p>
            <p>Thank you for submitting your feedback regarding <strong>${safeType}</strong>.</p>
            <div class="quote">
              <p style="margin: 0; font-style: italic;">"${safeDesc}"</p>
            </div>${metaRowsHtml}
            <p>Our engineering team has received your submission and is actively reviewing it. Your input helps us make AttendX better for everyone.</p>
            <p>Best regards,<br/>Naman Rai & The AttendX Team</p>
          </div>
          <div class="footer">
            <p style="margin: 0 0 8px 0;">&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <div>
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_FROM_EMAIL || 'AttendX Support <support@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: `AttendX Feedback Received: ${safeIssue}`,
      html,
      text: `Feedback Received\n\nHi ${safeName},\n\nWe received your ${safeType}:\n"${safeDesc}"${metaText}\n\nOur team is reviewing it. Thank you!`
    });
  }

  static async sendBirthdayGreeting(email: string, name: string): Promise<{ success: boolean; data?: any; error?: any }> {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Inter', -apple-system, sans-serif; background-color: #f3f4f6; margin: 0; padding: 40px 0; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
          .header { background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 40px 20px; text-align: center; color: white; }
          .header h1 { margin: 0; font-size: 32px; font-weight: 800; letter-spacing: -0.5px; }
          .content { padding: 40px; text-align: center; color: #374151; line-height: 1.6; }
          .content p { font-size: 18px; margin-bottom: 24px; }
          .cake { font-size: 64px; margin-bottom: 20px; }
          .footer { background: #f9fafb; padding: 30px; text-align: center; color: #6b7280; font-size: 14px; border-top: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Happy Birthday, ${name}! 🎉</h1>
          </div>
          <div class="content">
            <div class="cake">🎂</div>
            <p>On behalf of the entire AttendX team (and your AI Copilot), we want to wish you a very happy birthday!</p>
            <p>We hope you have an amazing day filled with joy, celebration, and hopefully a day off from classes! 🎈</p>
            <p>Thank you for being an amazing part of our community.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} AttendX. All rights reserved.</p>
            <p>Naman Rai & The AttendX Team</p>
            <div style="margin-top: 10px;">
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Privacy Policy</a>
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Terms of Service</a>
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color: #6366f1; text-decoration: none; margin: 0 10px; font-weight: 500;">Download App</a>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const from = process.env.RESEND_FROM_EMAIL || 'AttendX Team <team@mail.attendx.tech>';
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: `Happy Birthday from AttendX, ${name}! 🎂`,
      html,
      text: `Happy Birthday, ${name}! On behalf of the entire AttendX team, we want to wish you a very happy birthday! Have an amazing day!`
    });
  }

  /**
   * High-security one-time code required to elevate the root admin account into Admin Mode.
   */
  static async sendAdminSecurityOtpEmail(
    email: string,
    name: string,
    otp: string,
    meta: { ip: string; device: string; requestedAt: string },
  ): Promise<{ success: boolean; data?: any; error?: any }> {
    const safeName = escapeHtml(name || "Admin");
    const safeEmail = escapeHtml(email);
    const safeOtp = escapeHtml(otp);
    const safeIp = escapeHtml(meta.ip);
    const safeDevice = escapeHtml(meta.device);
    const safeTime = escapeHtml(meta.requestedAt);

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace, sans-serif; background-color: #090b0a; margin: 0; padding: 32px 12px; color: #e5e7eb; }
          .wrap { max-width: 560px; margin: 0 auto; background: #111513; border: 1px solid #26312b; border-radius: 16px; overflow: hidden; }
          .top { background: #141a16; border-bottom: 1px solid #26312b; padding: 24px 28px; }
          .pill { display: inline-block; padding: 4px 10px; border-radius: 999px; background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.4); color: #fca5a5; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; }
          .title { margin: 12px 0 4px; font-size: 20px; font-weight: 800; color: #ffffff; }
          .sub { margin: 0; font-size: 13px; color: #9ca3af; }
          .body { padding: 28px; }
          .otp-box { margin: 20px 0; padding: 20px; text-align: center; background: #0a0d0b; border: 1px solid rgba(110,231,85,0.45); border-radius: 12px; }
          .otp-label { font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #86efac; margin-bottom: 8px; font-weight: 700; }
          .otp { font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 36px; font-weight: 800; letter-spacing: 10px; color: #ffffff; margin: 0; }
          .meta { margin: 20px 0; background: #0d110f; border: 1px solid #202823; border-radius: 12px; padding: 14px 16px; font-size: 12px; color: #cbd5e1; }
          .meta-row { margin: 6px 0; line-height: 1.5; }
          .meta-key { color: #94a3b8; font-weight: 600; }
          .warn { background: rgba(245,158,11,0.1); border-left: 3px solid #f59e0b; padding: 12px 14px; font-size: 12px; color: #fde68a; border-radius: 4px; line-height: 1.5; }
          .footer { padding: 18px 28px; border-top: 1px solid #202823; font-size: 11px; color: #64748b; text-align: center; }
        </style>
      </head>
      <body>
        <div class="wrap">
          <div class="top">
            <span class="pill">High Security • Root Admin Elevation</span>
            <h1 class="title">Admin Mode Verification Code</h1>
            <p class="sub">Requested for ${safeName} (${safeEmail})</p>
          </div>
          <div class="body">
            <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#d1d5db;">
              A privilege elevation into <strong>AttendX Admin Console</strong> was requested from Settings. Enter this single-use code within <strong>5 minutes</strong>:
            </p>
            <div class="otp-box">
              <div class="otp-label">6-Digit Admin Verification Code</div>
              <p class="otp">${safeOtp}</p>
            </div>
            <div class="meta">
              <div class="meta-row"><span class="meta-key">IP Address:</span> ${safeIp}</div>
              <div class="meta-row"><span class="meta-key">Device / Client:</span> ${safeDevice}</div>
              <div class="meta-row"><span class="meta-key">Timestamp:</span> ${safeTime}</div>
              <div class="meta-row"><span class="meta-key">Validity:</span> 5 minutes (max 5 failed attempts)</div>
            </div>
            <div class="warn">
              <strong>Security Notice:</strong> Never share or forward this code. If you did not initiate Admin Mode verification, change your password and revoke active sessions immediately inside Linked Devices.
            </div>
          </div>
          <div class="footer">
            AttendX Security Infrastructure &bull; Automated Zero-Trust Verification
          </div>
        </div>
      </body>
      </html>
    `;

    const from =
      process.env.RESEND_SECURITY_EMAIL ||
      "AttendX Security <security@mail.attendx.tech>";
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: `[AttendX Root Security] Admin Mode Verification Code`,
      html,
      text: `AttendX Root Admin Mode Verification Code: ${otp}\n\nValid for 5 minutes (max 5 attempts).\nIP: ${meta.ip}\nDevice: ${meta.device}\nTime: ${meta.requestedAt}\n\nNever share this code. If you did not request this, revoke active sessions immediately.`,
      context: "admin_otp",
    });
  }

  /**
   * High-security audit log email dispatched to the root admin on privilege switch,
   * banner publication/modification, or FCM broadcast execution.
   */
  static async sendAdminAuditAlertEmail(
    email: string,
    name: string,
    audit: {
      action: string;
      summary: string;
      details: Record<string, string | number | boolean | null | undefined>;
      meta: { ip: string; device: string; requestedAt: string };
    },
  ): Promise<{ success: boolean; data?: any; error?: any }> {
    const safeAction = escapeHtml(audit.action);
    const safeSummary = escapeHtml(audit.summary);
    const safeName = escapeHtml(name || "Admin");
    const safeIp = escapeHtml(audit.meta.ip);
    const safeDevice = escapeHtml(audit.meta.device);
    const safeTime = escapeHtml(audit.meta.requestedAt);

    const detailRows = Object.entries(audit.details || {})
      .filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== "")
      .map(
        ([k, v]) =>
          `<tr><td style="padding:7px 10px;border-bottom:1px solid #1f2924;color:#94a3b8;font-size:12px;font-weight:600;width:36%;">${escapeHtml(k)}</td><td style="padding:7px 10px;border-bottom:1px solid #1f2924;color:#f1f5f9;font-size:12px;word-break:break-word;">${escapeHtml(String(v))}</td></tr>`,
      )
      .join("");

    const detailText = Object.entries(audit.details || {})
      .filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== "")
      .map(([k, v]) => `- ${k}: ${String(v)}`)
      .join("\n");

    const html = `
      <!DOCTYPE html>
      <html>
      <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
      <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#090b0a;margin:0;padding:30px 12px;color:#e5e7eb;">
        <div style="max-width:580px;margin:0 auto;background:#111513;border:1px solid #26312b;border-radius:16px;overflow:hidden;">
          <div style="background:#141a16;border-bottom:1px solid #26312b;padding:22px 26px;">
            <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(110,231,85,0.14);border:1px solid rgba(110,231,85,0.4);color:#86efac;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Admin Security Audit</span>
            <h2 style="margin:10px 0 4px;font-size:18px;color:#ffffff;">${safeAction}</h2>
            <p style="margin:0;font-size:13px;color:#9ca3af;">Actor: ${safeName} (${escapeHtml(email)})</p>
          </div>
          <div style="padding:24px 26px;">
            <p style="margin:0 0 16px;font-size:14px;color:#d1d5db;line-height:1.55;">${safeSummary}</p>
            <table style="width:100%;border-collapse:collapse;background:#0b0f0d;border:1px solid #1f2924;border-radius:10px;overflow:hidden;">
              ${detailRows}
              <tr><td style="padding:7px 10px;border-bottom:1px solid #1f2924;color:#94a3b8;font-size:12px;font-weight:600;">IP Address</td><td style="padding:7px 10px;border-bottom:1px solid #1f2924;color:#f1f5f9;font-size:12px;">${safeIp}</td></tr>
              <tr><td style="padding:7px 10px;border-bottom:1px solid #1f2924;color:#94a3b8;font-size:12px;font-weight:600;">Device</td><td style="padding:7px 10px;border-bottom:1px solid #1f2924;color:#f1f5f9;font-size:12px;">${safeDevice}</td></tr>
              <tr><td style="padding:7px 10px;color:#94a3b8;font-size:12px;font-weight:600;">Time</td><td style="padding:7px 10px;color:#f1f5f9;font-size:12px;">${safeTime}</td></tr>
            </table>
          </div>
          <div style="padding:16px 26px;border-top:1px solid #1f2924;font-size:11px;color:#64748b;text-align:center;">
            High-Security Audit Trail &bull; AttendX Root Admin Monitor
          </div>
        </div>
      </body>
      </html>
    `;

    const from =
      process.env.RESEND_SECURITY_EMAIL ||
      "AttendX Security <security@mail.attendx.tech>";
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: `[AttendX Admin Audit] ${audit.action}`,
      html,
      text: `${audit.action}\n\n${audit.summary}\n\n${detailText}\n- IP: ${audit.meta.ip}\n- Device: ${audit.meta.device}\n- Time: ${audit.meta.requestedAt}`,
      context: "admin_audit",
    });
  }

  static formatInactivityMonthsLabel(months?: number | null): string {
    if (!months || months <= 0) return "Never";
    if (months === 1) return "1 month";
    if (months === 12) return "1 year";
    return `${months} months`;
  }

  static async sendSessionTerminatedInactivityEmail(
    email: string,
    params: {
      name?: string | null;
      deviceName: string;
      location?: string | null;
      lastActiveAt: Date | string;
      inactivityMonths: number;
      terminatedAt?: Date | string;
      isDemo?: boolean;
    }
  ) {
    const safeName = escapeHtml((params.name || "there").trim());
    const safeEmail = escapeHtml(email);
    const safeDevice = escapeHtml(params.deviceName || "Unknown Device");
    const safeLocation = escapeHtml(params.location || "Unknown location");
    const policyLabel = this.formatInactivityMonthsLabel(params.inactivityMonths);
    const safePolicy = escapeHtml(policyLabel);
    const formatDt = (d: Date | string) => {
      const dt = d instanceof Date ? d : new Date(d);
      if (Number.isNaN(dt.getTime())) return "N/A";
      return (
        dt.toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }) + " IST"
      );
    };
    const lastActiveStr = escapeHtml(formatDt(params.lastActiveAt));
    const terminatedStr = escapeHtml(formatDt(params.terminatedAt || new Date()));
    const demoBanner = params.isDemo
      ? `<div style="margin:0 0 18px 0;padding:10px 14px;border-radius:10px;background-color:#fffbeb;border:1px solid #f59e0b;color:#92400e;font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">Demo Preview • Session Inactivity Termination Mail</div>`
      : "";

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Session Terminated Due to Inactivity</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:20px;border:1px solid #e4e4e7;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px 32px;border-bottom:1px solid #f4f4f5;background-color:#18181b;color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <img src="${LOGO_URL}" alt="AttendX" width="36" height="36" style="border-radius:10px;vertical-align:middle;" />
                    <span style="margin-left:10px;font-size:18px;font-weight:800;letter-spacing:-0.02em;vertical-align:middle;">AttendX Security</span>
                  </td>
                  <td align="right" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#f59e0b;">
                    Session Closed
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              ${demoBanner}
              <h1 style="margin:0 0 12px 0;font-size:21px;line-height:1.3;font-weight:800;color:#18181b;">
                Logged-in session terminated due to inactivity
              </h1>
              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.65;color:#3f3f46;">
                Hi ${safeName}, one of your signed-in AttendX sessions exceeded your configured inactivity window of <strong>${safePolicy}</strong> and has been automatically signed out to protect your account.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0;background-color:#fafafa;border:1px solid #e4e4e7;border-radius:14px;">
                <tr>
                  <td style="padding:16px 18px;font-size:13px;line-height:1.7;color:#27272a;">
                    <div><strong>Account:</strong> ${safeEmail}</div>
                    <div><strong>Terminated Session:</strong> ${safeDevice}</div>
                    <div><strong>Location:</strong> ${safeLocation}</div>
                    <div><strong>Last Active:</strong> ${lastActiveStr}</div>
                    <div><strong>Auto-Terminate Rule:</strong> ${safePolicy} of inactivity</div>
                    <div><strong>Signed Out At:</strong> ${terminatedStr}</div>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 20px 0;font-size:13px;line-height:1.65;color:#52525b;">
                Your classes, attendance logs, and account remain completely safe. Sign in again anytime on this device, or adjust your inactivity deadline under <strong>Settings &rarr; Edit Profile</strong> or <strong>Linked Devices</strong>.
              </p>

              <a href="${APP_URL}/login" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#16a34a;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;border-radius:12px;">
                Sign In to AttendX
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#fafafa;border-top:1px solid #f4f4f5;font-size:12px;color:#71717a;">
              AttendX • Automated Session Hygiene •
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color:#52525b;text-decoration:underline;">Privacy</a> •
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color:#52525b;text-decoration:underline;">Terms</a> •
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color:#52525b;text-decoration:underline;">Download App</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const from =
      process.env.RESEND_SECURITY_EMAIL ||
      "AttendX Security <security@mail.attendx.tech>";
    return await this.sendEmailSafe({
      from,
      to: email,
      subject: `${params.isDemo ? "[Demo] " : ""}[AttendX] Session terminated due to ${policyLabel} of inactivity`,
      html,
      text: `Hi ${params.name || "there"},\n\nYour logged-in AttendX session on "${params.deviceName}" (${params.location || "Unknown location"}) was terminated due to inactivity matching your ${policyLabel} setting.\n\nLast Active: ${formatDt(params.lastActiveAt)}\nSigned Out At: ${formatDt(params.terminatedAt || new Date())}\n\nYour account and attendance records remain intact. You can sign back in anytime or update your inactivity timeout inside Edit Profile or Linked Devices.\n\nSign in: ${APP_URL}/login`,
      context: "session_terminated_inactivity",
    });
  }

  static async sendAccountTerminatedEmail(
    email: string,
    params: {
      name?: string | null;
      reason: "inactivity" | "admin";
      inactivityMonths?: number | null;
      lastActiveAt?: Date | string | null;
      terminatedAt?: Date | string;
      adminEmail?: string | null;
      note?: string | null;
      isDemo?: boolean;
    }
  ) {
    const safeName = escapeHtml((params.name || "there").trim());
    const safeEmail = escapeHtml(email);
    const monthsVal =
      params.inactivityMonths && params.inactivityMonths > 0
        ? params.inactivityMonths
        : 1;
    const policyLabel = this.formatInactivityMonthsLabel(monthsVal);
    const safePolicy = escapeHtml(policyLabel);
    const formatDt = (d: Date | string) => {
      const dt = d instanceof Date ? d : new Date(d);
      if (Number.isNaN(dt.getTime())) return "N/A";
      return (
        dt.toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }) + " IST"
      );
    };
    const terminatedStr = escapeHtml(formatDt(params.terminatedAt || new Date()));
    const lastActiveStr = params.lastActiveAt
      ? escapeHtml(formatDt(params.lastActiveAt))
      : "No recorded activity";
    const isInactivity = params.reason === "inactivity";
    const badgeColor = isInactivity ? "#f59e0b" : "#ef4444";
    const badgeText = isInactivity
      ? "Inactivity Termination"
      : "Terminated by Admin";
    const headline = isInactivity
      ? `Your AttendX account was terminated due to ${safePolicy} of inactivity`
      : "Your AttendX account was terminated by an administrator";

    const demoBanner = params.isDemo
      ? `<div style="margin:0 0 18px 0;padding:10px 14px;border-radius:10px;background-color:#fffbeb;border:1px solid #f59e0b;color:#92400e;font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">Demo Preview • ${badgeText} Mail</div>`
      : "";

    const bodyParagraph = isInactivity
      ? `<p style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#3f3f46;">
           Hi ${safeName}, your AttendX account (<strong>${safeEmail}</strong>) and its stored records have been permanently terminated because the account remained inactive past your selected inactivity deadline of <strong>${safePolicy}</strong>.
         </p>
         <div style="margin:0 0 20px 0;padding:14px 16px;border-radius:12px;background-color:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:13px;line-height:1.6;">
           <strong>Want a longer window next time?</strong><br />
           Since deleted accounts cannot be restored, please create a new AttendX account and immediately update your <strong>Inactivity Auto-Terminate</strong> deadline (e.g. 3 months, 6 months, 1 year, or Never) in the <strong>Personalize AttendX</strong> banner or <strong>Edit Profile</strong>.
         </div>`
      : `<p style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#3f3f46;">
           Hi ${safeName}, your AttendX account (<strong>${safeEmail}</strong>) and all associated records (subjects, semesters, attendance logs, linked devices, and classrooms) have been permanently terminated by an AttendX administrator.
         </p>
         ${
           params.note
             ? `<div style="margin:0 0 20px 0;padding:14px 16px;border-radius:12px;background-color:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px;line-height:1.6;"><strong>Administrator Note:</strong> ${escapeHtml(params.note)}</div>`
             : ""
         }`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AttendX Account Terminated</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:20px;border:1px solid #e4e4e7;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px 32px;border-bottom:1px solid #f4f4f5;background-color:#18181b;color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <img src="${LOGO_URL}" alt="AttendX" width="36" height="36" style="border-radius:10px;vertical-align:middle;" />
                    <span style="margin-left:10px;font-size:18px;font-weight:800;letter-spacing:-0.02em;vertical-align:middle;">AttendX Security</span>
                  </td>
                  <td align="right" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${badgeColor};">
                    ${badgeText}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              ${demoBanner}
              <h1 style="margin:0 0 12px 0;font-size:21px;line-height:1.3;font-weight:800;color:#18181b;">
                ${headline}
              </h1>
              ${bodyParagraph}
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px 0;background-color:#fafafa;border:1px solid #e4e4e7;border-radius:14px;">
                <tr>
                  <td style="padding:16px 18px;font-size:13px;line-height:1.7;color:#27272a;">
                    <div><strong>Account Email:</strong> ${safeEmail}</div>
                    <div><strong>Termination Reason:</strong> ${isInactivity ? `Inactivity (${safePolicy} threshold)` : "Administrator action"}</div>
                    <div><strong>Last Recorded Activity:</strong> ${lastActiveStr}</div>
                    <div><strong>Terminated At:</strong> ${terminatedStr}</div>
                    ${!isInactivity && params.adminEmail ? `<div><strong>Reviewed By:</strong> ${escapeHtml(params.adminEmail)}</div>` : ""}
                  </td>
                </tr>
              </table>

              <a href="${APP_URL}/signup" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#18181b;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;border-radius:12px;">
                Create New AttendX Account
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#fafafa;border-top:1px solid #f4f4f5;font-size:12px;color:#71717a;">
              AttendX • Account Lifecycle Notice •
              <a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color:#52525b;text-decoration:underline;">Privacy</a> •
              <a href="${TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color:#52525b;text-decoration:underline;">Terms</a> •
              <a href="${APP_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" style="color:#52525b;text-decoration:underline;">Download App</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const from =
      process.env.RESEND_SECURITY_EMAIL ||
      "AttendX Security <security@mail.attendx.tech>";
    const subject = isInactivity
      ? `${params.isDemo ? "[Demo] " : ""}[AttendX] Account terminated after ${policyLabel} of inactivity`
      : `${params.isDemo ? "[Demo] " : ""}[AttendX] Account terminated by administrator`;
    const text = isInactivity
      ? `Hi ${params.name || "there"},\n\nYour AttendX account (${email}) was permanently terminated due to inactivity matching your configured choice of ${policyLabel}.\n\nTo keep using AttendX with a different inactivity period, please create another account (${APP_URL}/signup) and change your Inactivity Auto-Terminate setting inside your Profile setup banner or Edit Profile.\n\nLast Active: ${params.lastActiveAt ? formatDt(params.lastActiveAt) : "No recorded activity"}\nTerminated At: ${formatDt(params.terminatedAt || new Date())}`
      : `Hi ${params.name || "there"},\n\nYour AttendX account (${email}) and all linked data have been permanently terminated by an AttendX administrator.${params.note ? `\n\nNote: ${params.note}` : ""}\n\nTerminated At: ${formatDt(params.terminatedAt || new Date())}\nYou may register a fresh account anytime at ${APP_URL}/signup.`;

    return await this.sendEmailSafe({
      from,
      to: email,
      subject,
      html,
      text,
      context: isInactivity ? "account_terminated_inactivity" : "account_terminated_admin",
    });
  }
}
