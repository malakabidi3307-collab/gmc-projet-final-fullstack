import { Router } from "express";
import { get } from "../controllers/dashboard.controller.js";
import { attendance } from "../controllers/reports.controller.js";
import { get as getSettings, update as updateSettings } from "../controllers/settings.controller.js";
import { authenticate, requireRole } from "../middlewares/authenticate.js";

const router = Router();

// Tout le routeur est reserve aux administrateurs.
router.use(authenticate, requireRole("ADMIN"));
router.get("/dashboard", get);
router.get("/reports/attendance", attendance);
router.get("/settings", getSettings);
router.patch("/settings", updateSettings);

export default router;
