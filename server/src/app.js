import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";

const app = express();

// Autorise les requêtes venant du frontend (obligatoire avant les routes)
app.use(cors());

// Permet de lire le JSON envoyé dans req.body (obligatoire avant les routes !)
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);

export default app;
