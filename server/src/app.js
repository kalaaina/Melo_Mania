import authRoutes from './routes/auth.routes.js';
import express from "express";

const app = express();

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use('/api/auth', authRoutes);

export default app;
