import express from "express";
import authRoutes from "./routes/auth.routes.js";

const app = express();

// Permet de lire le JSON envoyé dans req.body (obligatoire avant les routes !)
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);

export default app;
