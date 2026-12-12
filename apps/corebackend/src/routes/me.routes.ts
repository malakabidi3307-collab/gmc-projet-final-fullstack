import { Router } from "express";
import { dashboard, progress, results } from "../controllers/me.controller.js";
import { authenticate, requireRole } from "../middlewares/authenticate.js";

const router = Router();

// Espace Web uniquement (formateurs et apprenants) : l'administration utilise /api/admin.
router.use(authenticate, requireRole("TRAINER", "LEARNER"));

router.get("/dashboard", dashboard);
// Donnees propres a l'apprenant.
router.get("/progress", requireRole("LEARNER"), progress);
router.get("/results", requireRole("LEARNER"), results);

export default router;
