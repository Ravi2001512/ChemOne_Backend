import User from "../models/User.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import resend from "../config/resend.js";
import ScanSession from "../models/ScanSession.js";
import { isValidObjectId, escapeRegex } from "../middleware/sanitizeInput.js";



// ─── REGISTER ────────────────────────────────────────────────
export const registerUser = async (req, res) => {
  try {
    const { name, email, password, role, batch } = req.body;

    // --- Input validation ---
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !name.trim() ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        message: "All fields are required.",
      });
    }

    // Validate name
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      return res.status(400).json({
        message: "Name must be between 2 and 100 characters.",
      });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        message: "Please provide a valid email address.",
      });
    }

    // Validate password strength
    if (password.length < 6) {
      return res.status(400).json({
        message: "Password must be at least 6 characters long.",
      });
    }

    // Validate role
    const validRoles = ["student", "instructor"];
    const userRole = role && validRoles.includes(role) ? role : "student";

    // Validate batch for students
    if (userRole === "student" && (typeof batch !== "string" || batch.trim() === "")) {
      return res.status(400).json({
        message: "Please select your batch.",
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }



    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create user
    const userPayload = {
      name: trimmedName,
      email: email.toLowerCase(),
      password: hashedPassword,
      role: userRole,
    };

    if (userRole === "student" && batch) {
      userPayload.batch = batch.trim();
    }

    const user = await User.create(userPayload);



    // Generate JWT token for auto-login
    const token = jwt.sign(
      { id: user._id, role: user.role, batch: user.batch },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.status(201).json({
      message: "Account created successfully!",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        batch: user.batch,
        indexNumber: user.indexNumber,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    // Handle MongoDB duplicate key error
    if (error.code === 11000) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }
    console.error("Register error:", error);
    res.status(500).json({
      message: "Server error. Please try again later.",
    });
  }
};

// ─── LOGIN ───────────────────────────────────────────────────
export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Input validation
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({
        message: "Email and password are required.",
      });
    }

    // Find user by email (case-insensitive)
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    // Compare passwords
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    // Check if account is blocked
    if (user.isBlocked) {
      return res.status(403).json({
        message: "Your account has been temporarily blocked. Please contact the administrator.",
      });
    }

    // Generate token
    const token = jwt.sign(
      { id: user._id, role: user.role, batch: user.batch },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      message: "Login successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        batch: user.batch,
        indexNumber: user.indexNumber,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({
      message: "Server error. Please try again later.",
    });
  }
};

// ─── FORGOT PASSWORD (SEND OTP) ────────────────────────────────
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({ message: "Email is required." });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      // Return same message to not leak emails
      return res.json({ message: "If that email is registered, we have sent an OTP." });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString(); // 6 digit OTP
    // Valid for 10 minutes
    user.resetPasswordOTP = otp;
    user.resetPasswordOTPExpires = Date.now() + 10 * 60 * 1000;

    await user.save();

    // Send email with OTP
    try {
      if (!resend) {
        throw new Error("Resend API key is not configured in the .env file.");
      }
      await resend.emails.send({
        from: "ChemBridge <noreply@chembridge.lk>",
        to: user.email,
        subject: "Password Reset OTP - ChemBridge",
        html: `
           <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
             <h2 style="color: #333; text-align: center;">ChemBridge Password Reset</h2>
             <p>Hello <strong>${user.name}</strong>,</p>
             <p>You requested to reset your password. Use the OTP below to proceed. This OTP is valid for <strong>10 minutes</strong>.</p>
             <div style="background-color: #f4f4f4; padding: 15px; border-radius: 5px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 5px; color: #000; border: 1px dashed #ccc; margin: 20px 0;">
               ${otp}
             </div>
             <p>If you did not request this, please ignore this email or contact support if you have concerns.</p>
             <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
             <p style="font-size: 12px; color: #888; text-align: center;">
               This is an automated email. Please do not reply.
             </p>
           </div>
         `,
      });
      console.log(`✅ Reset OTP sent to: ${user.email}`);

      res.json({ message: "If that email is registered, we have sent an OTP." });
    } catch (emailError) {
      console.error("Failed to send reset email:", emailError);
      res.json({ message: "If that email is registered, we have sent an OTP." });
    }
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

// ─── RESET PASSWORD (VERIFY OTP & RESET) ──────────────────────
export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (
      typeof email !== "string" ||
      typeof otp !== "string" ||
      typeof newPassword !== "string" ||
      !email.trim() ||
      !otp.trim() ||
      !newPassword
    ) {
      return res.status(400).json({
        message: "Email, OTP and new password are required.",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        message: "Password must be at least 6 characters long.",
      });
    }

    const user = await User.findOne({
      email: email.toLowerCase(),
      resetPasswordOTP: otp,
      resetPasswordOTPExpires: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({
        message: "Invalid or expired OTP.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    user.password = hashedPassword;
    user.resetPasswordOTP = undefined;
    user.resetPasswordOTPExpires = undefined;
    await user.save();

    res.json({
      message: "Password has been reset successfully. You can now login.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({
      message: "Server error. Please try again later.",
    });
  }
};

// ─── GET CURRENT USER PROFILE ───────────────────────────────
export const getUserProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json(user);
  } catch (error) {
    console.error("Profile error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── UPDATE USER PROFILE ───────────────────────────────
export const updateUserProfile = async (req, res) => {
  try {
    const { name, email } = req.body;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (typeof name === "string" && name.trim()) user.name = name.trim();
    if (typeof email === "string" && email.trim()) user.email = email.toLowerCase().trim();

    const updatedUser = await user.save();

    res.json({
      message: "Profile updated successfully",
      user: {
        id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        role: updatedUser.role,
        batch: updatedUser.batch,
        indexNumber: updatedUser.indexNumber,
        createdAt: updatedUser.createdAt,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "Email already in use" });
    }
    console.error("Update profile error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── GET ALL STUDENTS (ADMIN ONLY) ───────────────────────────────
export const getAllStudents = async (req, res) => {
  try {
    const students = await User.find({ role: "student" })
      .select("name indexNumber batch email createdAt isBlocked blockedAt paidMonths")
      .sort({ createdAt: -1 });
    res.json(students);
  } catch (error) {
    console.error("Get all students error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── DELETE STUDENT (ADMIN ONLY) ─────────────────────────────────
export const deleteStudent = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid student ID." });
    }

    const student = await User.findById(id);
    if (!student) {
      return res.status(404).json({ message: "Student not found." });
    }

    if (student.role !== "student") {
      return res.status(400).json({ message: "Can only delete student accounts." });
    }

    await User.findByIdAndDelete(id);

    res.json({ message: "Student account deleted successfully." });
  } catch (error) {
    console.error("Delete student error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

// ─── TOGGLE BLOCK STUDENT (ADMIN ONLY) ───────────────────────────
export const toggleBlockStudent = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid student ID." });
    }

    const student = await User.findById(id);
    if (!student) {
      return res.status(404).json({ message: "Student not found." });
    }

    if (student.role !== "student") {
      return res.status(400).json({ message: "Can only block student accounts." });
    }

    student.isBlocked = !student.isBlocked;
    student.blockedAt = student.isBlocked ? new Date() : null;
    await student.save();

    res.json({
      message: student.isBlocked
        ? "Student account has been blocked."
        : "Student account has been unblocked.",
      student: {
        id: student._id,
        name: student.name,
        isBlocked: student.isBlocked,
        blockedAt: student.blockedAt,
      },
    });
  } catch (error) {
    console.error("Toggle block student error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

// ─── GET STUDENT BY INDEX NUMBER (ADMIN ONLY) ───────────────────
export const getStudentByIndexNumber = async (req, res) => {
  try {
    const { indexNumber } = req.params;
    if (typeof indexNumber !== "string" || !indexNumber.trim()) {
      return res.status(400).json({ message: "Index number is required." });
    }

    // Find student by case-insensitive indexNumber
    const student = await User.findOne({
      role: "student",
      indexNumber: { $regex: new RegExp(`^${escapeRegex(indexNumber.trim())}$`, "i") }
    }).select("-password");

    if (!student) {
      return res.status(404).json({ message: "Student not found with this index number." });
    }

    res.json(student);
  } catch (error) {
    console.error("Get student by index number error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

// ─── UPDATE STUDENT PAYMENT (ADMIN ONLY) ─────────────────────────
export const updateStudentPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { month, isPaid } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid student ID." });
    }

    if (typeof month !== "string" || !month.trim()) {
      return res.status(400).json({ message: "Month name is required." });
    }

    const student = await User.findById(id);
    if (!student) {
      return res.status(404).json({ message: "Student not found." });
    }

    if (student.role !== "student") {
      return res.status(400).json({ message: "Can only manage payments for students." });
    }

    // Initialize paidMonths if not exists
    if (!student.paidMonths) {
      student.paidMonths = [];
    }

    const monthStr = month.trim();

    if (isPaid) {
      // Add month if it's not already in the array
      if (!student.paidMonths.includes(monthStr)) {
        student.paidMonths.push(monthStr);
      }
    } else {
      // Remove month from the array
      student.paidMonths = student.paidMonths.filter(m => m !== monthStr);
    }

    await student.save();

    res.json({
      message: `Payment status updated for ${monthStr}.`,
      paidMonths: student.paidMonths,
      student: {
        id: student._id,
        name: student.name,
        indexNumber: student.indexNumber,
        paidMonths: student.paidMonths
      }
    });
  } catch (error) {
    console.error("Update student payment error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

// ─── SCAN SESSION FUNCTIONS (ADMIN ONLY) ────────────────────────
export const getScanSession = async (req, res) => {
  try {
    let session = await ScanSession.findOne().populate("activeStudent");
    if (!session) {
      session = await ScanSession.create({ activeStudent: null, history: [] });
    }
    res.json(session);
  } catch (error) {
    console.error("Get scan session error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

export const updateScanSession = async (req, res) => {
  try {
    const { indexNumber } = req.body;
    if (typeof indexNumber !== "string" || !indexNumber.trim()) {
      return res.status(400).json({ message: "Index number is required." });
    }

    const student = await User.findOne({
      role: "student",
      indexNumber: { $regex: new RegExp(`^${escapeRegex(indexNumber.trim())}$`, "i") }
    }).select("-password");

    if (!student) {
      return res.status(404).json({ message: "Student not found with this index number." });
    }

    let session = await ScanSession.findOne();
    if (!session) {
      session = new ScanSession();
    }

    session.activeStudent = student._id;

    // Prepend to history, filter out duplicates (no limit)
    const cleanIndex = student.indexNumber;
    const newHistory = [cleanIndex, ...session.history.filter((item) => item !== cleanIndex)];
    session.history = newHistory;

    await session.save();

    const populatedSession = await ScanSession.findById(session._id).populate("activeStudent");
    res.json(populatedSession);
  } catch (error) {
    console.error("Update scan session error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

export const clearActiveStudent = async (req, res) => {
  try {
    let session = await ScanSession.findOne();
    if (session) {
      session.activeStudent = null;
      await session.save();
    }
    res.json({ message: "Active scanned student cleared." });
  } catch (error) {
    console.error("Clear active student error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};

export const clearScanHistory = async (req, res) => {
  try {
    let session = await ScanSession.findOne();
    if (session) {
      session.history = [];
      await session.save();
    }
    res.json({ message: "Scan history cleared." });
  } catch (error) {
    console.error("Clear scan history error:", error);
    res.status(500).json({ message: "Server error. Please try again later." });
  }
};