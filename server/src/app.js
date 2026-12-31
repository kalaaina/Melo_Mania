import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";
import statsRoutes from "./routes/stats.routes.js";
import matchesRoutes from "./routes/matches.routes.js";

const app = express();

// Autorise les requêtes venant du frontend (obligatoire avant les routes)
// TODO: restrict origin with process.env.CLIENT_URL before production
app.use(cors());

// Permet de lire le JSON envoyé dans req.body (obligatoire avant les routes !)
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/matches", matchesRoutes);

export default app;
