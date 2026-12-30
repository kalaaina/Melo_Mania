import express from "express";
import { register, login, guest, getMe } from "../controllers/auth.controller.js";
import { requireAuth } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/guest", guest);

// Protected route: requireAuth runs first, then getMe
router.get("/me", requireAuth, getMe);

export default router;
