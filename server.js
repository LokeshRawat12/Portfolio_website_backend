import express from "express";
import cors from "cors";
import nodemailer from "nodemailer";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// ---------------------------------------------------------
// 1. Validate required environment variables before boot
// ---------------------------------------------------------
const requiredEnvVars = ["EMAIL", "PASSWORD"];
const missingEnvVars = requiredEnvVars.filter((key) => !process.env[key]);

if (missingEnvVars.length > 0) {
  console.error(
    `❌ Missing required environment variable(s): ${missingEnvVars.join(", ")}`
  );
  console.error(
    "   Create a .env file in the project root (see .env.example) and restart the server."
  );
  process.exit(1); // fail fast instead of running in a broken state
}

// ---------------------------------------------------------
// 2. Middleware
// ---------------------------------------------------------
const allowedOrigin = process.env.FRONTEND_URL || "*";

app.use(
  cors({
    origin: allowedOrigin,
  })
);

app.use(express.json());

// ---------------------------------------------------------
// 3. Mail transporter (created once, verified on startup)
// ---------------------------------------------------------
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL,
    pass: process.env.PASSWORD, // must be a Gmail App Password, not your normal password
  },
});

transporter.verify((error) => {
  if (error) {
    console.error("❌ Mail transporter failed to authenticate:", error.message);
    console.error(
      "   Double-check EMAIL/PASSWORD in .env. For Gmail you need an App Password:"
    );
    console.error("   https://myaccount.google.com/apppasswords");
  } else {
    console.log("✅ Mail transporter is ready to send messages");
  }
});

// ---------------------------------------------------------
// 4. Helpers
// ---------------------------------------------------------
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(str = "") {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// very small in-memory rate limiter (per IP) — no extra dependency needed
const requestLog = new Map(); // ip -> [timestamps]
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX = 5; // max requests per window

function isRateLimited(ip) {
  const now = Date.now();
  const timestamps = (requestLog.get(ip) || []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  timestamps.push(now);
  requestLog.set(ip, timestamps);
  return timestamps.length > RATE_LIMIT_MAX;
}

// ---------------------------------------------------------
// 5. Routes
// ---------------------------------------------------------

// Health check
app.get("/", (req, res) => {
  res.send("✅ Portfolio Backend is Running...");
});

app.post("/send-email", async (req, res) => {
  try {
    const ip = req.ip;
    if (isRateLimited(ip)) {
      return res.status(429).json({
        success: false,
        message: "Too many requests. Please try again in a minute.",
      });
    }

    const { name, email, message } = req.body || {};

    // Basic presence validation
    if (!name || !email || !message) {
      return res.status(400).json({
        success: false,
        message: "All fields (name, email, message) are required.",
      });
    }

    // Type validation
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof message !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid field types.",
      });
    }

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    // Length validation
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Name must be between 2 and 100 characters.",
      });
    }

    if (trimmedMessage.length < 5 || trimmedMessage.length > 5000) {
      return res.status(400).json({
        success: false,
        message: "Message must be between 5 and 5000 characters.",
      });
    }

    // Email format validation
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address.",
      });
    }

    await transporter.sendMail({
      from: `"Portfolio Contact Form" <${process.env.EMAIL}>`,
      replyTo: trimmedEmail,
      to: process.env.EMAIL,
      subject: `Portfolio Contact Form - ${trimmedName}`,
      html: `
        <h2>New Portfolio Contact</h2>
        <p><strong>Name:</strong> ${escapeHtml(trimmedName)}</p>
        <p><strong>Email:</strong> ${escapeHtml(trimmedEmail)}</p>
        <p><strong>Message:</strong></p>
        <p>${escapeHtml(trimmedMessage).replace(/\n/g, "<br>")}</p>
      `,
    });

    return res.status(200).json({
      success: true,
      message: "Email sent successfully!",
    });
  } catch (error) {
    console.error("Send-email error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to send email. Please try again later.",
    });
  }
});

// Catch-all 404
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found." });
});

// ---------------------------------------------------------
// 6. Start Server
// ---------------------------------------------------------
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});